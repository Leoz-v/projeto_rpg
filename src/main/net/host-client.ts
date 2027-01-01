import { randomUUID } from 'node:crypto';
import { proveIdentity } from '../identity';
import { type RawData, WebSocket } from 'ws';
import { AssetError, ChunkAssembler, toChunks } from '../assets';
import {
  applyPatch,
  ASSET_TIMEOUT_MS,
  type AssetMime,
  HANDSHAKE_TIMEOUT_MS,
  type HandshakeRejectReason,
  type HostMessage,
  HostMessageSchema,
  type Intent,
  type MapPing,
  type VoiceCommand,
  type VoiceRoster,
  MAX_FRAME_BYTES,
  PatchError,
  type Role,
  type SessionState,
  STATE_TRANSFER_TIMEOUT_MS,
} from '../../shared/protocol';
import { PROTOCOL_VERSION } from '../../shared/versions';
import type { IntentResultPayload } from '../session';
import type { VoiceEvent } from './voice-room';
import { decode, encode, type OutgoingClientMessage } from './codec';
import { voiceFits } from './download-socket';
import { STATE_CLOSE, stateCloseMessage, StateReceiver, StateTransferError } from './state-transfer';

/**
 * Conexão de um jogador com o Host (processo main do cliente): faz o
 * handshake, mantém a cópia local do estado aplicando os patches em ordem e
 * pede ressincronização quando há lacuna. Nunca altera o estado por conta própria.
 */

const INTENT_TIMEOUT_MS = 30_000;

export interface ConnectOptions {
  url: string;
  playerId: string;
  identityPrivateKey: string;
  displayName: string;
  appVersion: string;
  password?: string;
  signal?: AbortSignal;
  /** Prazo para o handshake e o primeiro snapshot. */
  timeoutMs?: number;
  /** Prazo para a resposta de cada Intent. */
  intentTimeoutMs?: number;
  /** Só os testes mudam a versão anunciada. */
  protocolVersion?: number;
  onMapPing?: (ping: MapPing) => void;
  onVoice?: (event: VoiceEvent) => void;
  /** O Host aceitou a entrada; falta o primeiro snapshot. */
  onAccepted?: () => void;
  /** A cada pedaço recebido de um asset. */
  onAssetProgress?: AssetProgress;
}

type AssetProgress = (sha256: string, received: number, total: number) => void;

export interface Welcome {
  campaignId: string;
  campaignName: string;
  hostAppVersion: string;
  role: Role;
}

/** Falha ao entrar na mesa; `message` já está em pt-BR para a tela. */
export class ConnectError extends Error {
  constructor(
    readonly reason: HandshakeRejectReason | 'timeout' | 'connection_failed' | 'cancelled',
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'ConnectError';
  }
}

type Listener = (state: SessionState, rev: number) => void;

/** Entradas antigas do chat (`ChatHistory`), com a posição da primeira no log. */
export interface ChatHistoryPage {
  from: number;
  entries: SessionState['chat'];
}

interface PendingIntent {
  resolve: (result: IntentResultPayload) => void;
  timer: NodeJS.Timeout;
}

/** Pedidos ao Host ao mesmo tempo: bem menos que a fila dele (32), que recusa o excesso. */
const MAX_ACTIVE_DOWNLOADS = 8;

interface AssetDownload {
  sha256: string;
  assembler: ChunkAssembler;
  timer: NodeJS.Timeout;
  resolve: (asset: { bytes: Buffer; mime: AssetMime }) => void;
  reject: (error: AssetError) => void;
}

interface AssetUpload {
  chunkIds: readonly string[];
  timer: NodeJS.Timeout;
  resolve: () => void;
  reject: (error: AssetError) => void;
}

export class HostClient {
  private current: SessionState;
  private revision: number;
  private readonly pending = new Map<string, PendingIntent>();
  private readonly listeners = new Set<Listener>();
  private readonly closeListeners = new Set<(message?: string) => void>();
  private readonly stateReceiver = new StateReceiver(() => { this.abortState(STATE_CLOSE.timeout); });
  private resyncing = false;
  private resyncTimer: NodeJS.Timeout | undefined;
  private stateError: string | undefined;
  /** Posição de `current.chat[0]` no log do Host (janela do chat, nota 0047). */
  private chatStart: number;
  private chatViewEpoch = 0;
  /** Pedidos de histórico do chat em andamento, pelo `id` do `ChatHistoryRequest`. */
  private readonly histories = new Map<string, { resolve: (page: ChatHistoryPage) => void; reject: (error: Error) => void; timer: NodeJS.Timeout }>();
  /** Downloads que ainda não foram pedidos ao Host. */
  private readonly waitingDownloads: Pick<AssetDownload, 'sha256' | 'resolve' | 'reject'>[] = [];
  /** Downloads em andamento, pelo `id` do `AssetRequest`. */
  private readonly downloads = new Map<string, AssetDownload>();
  /** O mesmo hash pedido de novo antes de terminar reaproveita o download. */
  private readonly downloadsBySha = new Map<string, Promise<{ bytes: Buffer; mime: AssetMime }>>();
  /** Envios de imagens em andamento, indexados por cada `id` de `AssetUploadChunk`. */
  private readonly uploads = new Map<string, AssetUpload>();
  private roster: VoiceRoster = { members: [], privateWith: null };
  /** Prazo sem pedaço novo (só os testes mudam). */
  assetTimeoutMs = ASSET_TIMEOUT_MS;

  private constructor(
    private readonly socket: WebSocket,
    readonly welcome: Welcome,
    snapshot: { rev: number; state: SessionState; chatFrom: number },
    private readonly intentTimeoutMs = INTENT_TIMEOUT_MS,
    private readonly onMapPing?: (ping: MapPing) => void,
    private readonly onAssetProgress?: AssetProgress,
    private readonly onVoice?: (event: VoiceEvent) => void,
  ) {
    this.current = snapshot.state;
    this.revision = snapshot.rev;
    this.chatStart = snapshot.chatFrom;
    socket.on('message', (raw: RawData, isBinary: boolean) => { this.receive(raw, isBinary); });
    socket.on('close', (code) => {
      this.stateReceiver.clear();
      clearTimeout(this.resyncTimer);
      for (const id of this.pending.keys()) {
        this.finishIntent(id, { status: 'rejected', code: 'internal_error', message: 'Conexão com o Host perdida' });
      }
      for (const waiting of this.waitingDownloads.splice(0)) waiting.reject(new AssetError('Conexão com o Host perdida'));
      for (const [id, download] of this.downloads) this.failDownload(id, download, new AssetError('Conexão com o Host perdida'));
      for (const upload of new Set(this.uploads.values())) this.failUpload(upload, new AssetError('Conexão com o Host perdida'));
      for (const history of this.histories.values()) {
        clearTimeout(history.timer);
        history.reject(new Error('Conexão com o Host perdida'));
      }
      this.histories.clear();
      for (const listener of this.closeListeners) listener(this.stateError ?? stateCloseMessage(code));
    });
  }

  /** Conecta, faz o handshake e espera o primeiro `StateSnapshot`. */
  static connect(options: ConnectOptions): Promise<HostClient> {
    const cancelled = (): ConnectError => new ConnectError('cancelled', 'A entrada na mesa foi cancelada');
    if (options.signal?.aborted) return Promise.reject(cancelled());
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(options.url, { maxPayload: MAX_FRAME_BYTES });
      let welcome: Welcome | undefined;
      const helloId = randomUUID();
      let challengedCampaign: string | undefined;
      let settled = false;
      const stateReceiver = new StateReceiver(() => {
        fail(new ConnectError('timeout', 'O estado da mesa não chegou a tempo'));
      });
      const fail = (error: ConnectError): void => {
        if (settled) return;
        settled = true;
        options.signal?.removeEventListener('abort', abort);
        clearTimeout(timer);
        stateReceiver.clear();
        socket.removeAllListeners('message');
        if (socket.readyState === WebSocket.CLOSED) {
          reject(error);
          return;
        }
        socket.once('close', () => { reject(error); });
        socket.terminate();
      };
      const abort = (): void => { fail(cancelled()); };
      let timer = setTimeout(() => { fail(new ConnectError('timeout', 'O Host não respondeu')); }, options.timeoutMs ?? HANDSHAKE_TIMEOUT_MS);

      socket.on('error', (cause) => { fail(new ConnectError('connection_failed', 'Não foi possível conectar ao Host', { cause })); });
      socket.on('close', (code) => { fail(new ConnectError('connection_failed', stateCloseMessage(code) ?? 'O Host encerrou a conexão')); });
      socket.once('open', () => {
        const hello: OutgoingClientMessage = {
          type: 'Handshake',
          id: helloId,
          payload: {
            protocolVersion: options.protocolVersion ?? PROTOCOL_VERSION,
            appVersion: options.appVersion,
            playerId: options.playerId,
            displayName: options.displayName,
            ...(options.password !== undefined ? { sessionPassword: options.password } : {}),
          },
        };
        socket.send(encode(hello));
      });
      socket.on('message', (raw: RawData, isBinary: boolean) => {
        const decoded = decode(HostMessageSchema, raw, isBinary);
        if (settled) return;
        if (!decoded.ok) {
          if (stateReceiver.active) fail(new ConnectError('connection_failed', 'O Host enviou um estado inválido'));
          return;
        }
        const message = decoded.value;
        if (message.type === 'HandshakeReject' && message.replyTo === helloId) {
          fail(new ConnectError(message.payload.reason, message.payload.message));
        } else if (message.type === 'HandshakeChallenge' && message.replyTo === helloId && challengedCampaign === undefined) {
          const { campaignId, nonce } = message.payload;
          try {
            challengedCampaign = campaignId;
            socket.send(encode({ type: 'HandshakeProof', replyTo: message.id, payload: proveIdentity(options.identityPrivateKey, campaignId, options.playerId, nonce) }));
          } catch {
            fail(new ConnectError('identity_invalid', 'Chave de identidade local inválida'));
          }
        } else if (message.type === 'HandshakeAccept' && message.replyTo === helloId && challengedCampaign === message.payload.campaignId && !welcome) {
          const { campaignId, campaignName, hostAppVersion, role } = message.payload;
          welcome = { campaignId, campaignName, hostAppVersion, role };
          options.onAccepted?.();
          if (options.timeoutMs === undefined) {
            clearTimeout(timer);
            timer = setTimeout(() => { fail(new ConnectError('timeout', 'O estado da mesa não chegou a tempo')); }, STATE_TRANSFER_TIMEOUT_MS);
          }
        } else if (welcome) {
          try {
            const state = stateReceiver.receive(message);
            if (state?.type !== 'StateSnapshot') return;
            settled = true;
            options.signal?.removeEventListener('abort', abort);
            clearTimeout(timer);
            stateReceiver.clear();
            socket.removeAllListeners('message');
            socket.removeAllListeners('close');
            resolve(new HostClient(socket, welcome, state.payload, options.intentTimeoutMs, options.onMapPing, options.onAssetProgress, options.onVoice));
          } catch (err: unknown) {
            if (!(err instanceof StateTransferError)) throw err;
            fail(new ConnectError('connection_failed', 'O Host enviou um estado inválido'));
          }
        }
      });
      options.signal?.addEventListener('abort', abort, { once: true });
    });
  }

  /** A sala de voz como o Host a mandou por último (nota 0398). */
  get voiceRoster(): VoiceRoster {
    return this.roster;
  }

  get state(): SessionState {
    return this.current;
  }

  get rev(): number {
    return this.revision;
  }

  /** Posição de `state.chat[0]` no log completo do Host. */
  get chatEpoch(): number {
    return this.chatViewEpoch;
  }

  get chatFrom(): number {
    return this.chatStart;
  }

  /** Pede ao Host as entradas do chat antes da posição `before` (`ChatHistoryRequest`). */
  requestChatHistory(before: number, limit: number): Promise<ChatHistoryPage> {
    return new Promise((resolve, reject) => {
      if (this.socket.readyState !== WebSocket.OPEN) {
        reject(new Error('Sem conexão com o Host'));
        return;
      }
      const id = randomUUID();
      const timer = setTimeout(() => {
        this.histories.delete(id);
        reject(new Error('O Host não respondeu ao pedido do histórico'));
      }, this.assetTimeoutMs);
      this.histories.set(id, { resolve, reject, timer });
      this.write({ type: 'ChatHistoryRequest', id, payload: { before, limit } });
    });
  }

  /** Avisado a cada estado novo (patch aplicado ou snapshot). Devolve a função que cancela. */
  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  onClose(listener: (message?: string) => void): () => void {
    this.closeListeners.add(listener);
    return () => this.closeListeners.delete(listener);
  }

  /** Envia um `Intent` e espera o `IntentResult` final. */
  send(intent: Intent): Promise<IntentResultPayload> {
    if (this.socket.readyState !== WebSocket.OPEN) {
      return Promise.resolve({ status: 'rejected', code: 'internal_error', message: 'Sem conexão com o Host' });
    }
    const id = randomUUID();
    return new Promise((resolve) => {
      this.pending.set(id, { resolve, timer: this.intentTimer(id) });
      try {
        this.write({ type: 'Intent', id, payload: intent });
      } catch {
        this.finishIntent(id, { status: 'rejected', code: 'internal_error', message: 'Não foi possível enviar a ação ao Host' });
      }
    });
  }

  private intentTimer(id: string): NodeJS.Timeout {
    return setTimeout(() => {
      this.finishIntent(id, {
        status: 'rejected',
        code: 'internal_error',
        message: 'O Host não confirmou a ação a tempo. Confira o estado da mesa antes de repetir a ação.',
      });
    }, this.intentTimeoutMs);
  }

  private finishIntent(id: string, result: IntentResultPayload): void {
    const pending = this.pending.get(id);
    if (!pending) return;
    clearTimeout(pending.timer);
    this.pending.delete(id);
    pending.resolve(result);
  }

  /** Espera o fechamento real antes de liberar o controlador para outra mesa. */
  closeAndWait(): Promise<void> {
    if (this.socket.readyState === WebSocket.CLOSED) return Promise.resolve();
    return new Promise<void>((resolve) => {
      this.socket.once('close', () => { resolve(); });
      this.close();
    });
  }

  close(): void {
    this.socket.close(1000);
  }

  /**
   * Baixa um asset do Host. O resultado já foi conferido (ordem, tamanho e
   * SHA-256); quem chama decide se guarda no cache.
   */
  requestAsset(sha256: string): Promise<{ bytes: Buffer; mime: AssetMime }> {
    const running = this.downloadsBySha.get(sha256);
    if (running) return running;
    const promise = new Promise<{ bytes: Buffer; mime: AssetMime }>((resolve, reject) => {
      if (this.socket.readyState !== WebSocket.OPEN) {
        reject(new AssetError('Sem conexão com o Host'));
        return;
      }
      this.waitingDownloads.push({ sha256, resolve, reject });
      this.startDownloads();
    });
    this.downloadsBySha.set(sha256, promise);
    const forget = (): void => {
      this.downloadsBySha.delete(sha256);
    };
    promise.then(forget, forget);
    return promise;
  }

  /** Pede ao Host o que couber; o resto espera aqui, sem prazo correndo. */
  private startDownloads(): void {
    while (this.downloads.size < MAX_ACTIVE_DOWNLOADS) {
      const next = this.waitingDownloads.shift();
      if (!next) return;
      const id = randomUUID();
      this.downloads.set(id, { ...next, assembler: new ChunkAssembler(next.sha256), timer: this.assetTimer(id) });
      this.write({ type: 'AssetRequest', id, payload: { sha256: next.sha256 } });
    }
  }

  /** Envia uma imagem ou vídeo local ao Host em pedaços e aguarda a confirmação (`AssetUploadAck`). */
  uploadAsset(sha256: string, mime: Extract<AssetMime, `image/${string}` | `video/${string}`>, bytes: Buffer): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      if (this.socket.readyState !== WebSocket.OPEN) {
        reject(new AssetError('Sem conexão com o Host'));
        return;
      }
      const uploadId = randomUUID();
      const chunks = toChunks(sha256, mime, bytes);
      const chunkIds = chunks.map(() => randomUUID());
      const upload: AssetUpload = {
        chunkIds,
        timer: setTimeout(() => {
          this.failUpload(upload, new AssetError('O Host não confirmou o envio da imagem'));
        }, this.assetTimeoutMs),
        resolve,
        reject,
      };
      for (const id of chunkIds) this.uploads.set(id, upload);
      chunks.forEach((chunk, i) => {
        const id = chunkIds[i];
        if (id !== undefined) {
          this.write({ type: 'AssetUploadChunk', id, payload: { uploadId, ...chunk, mime } });
        }
      });
    });
  }

  private finishUpload(upload: AssetUpload): void {
    clearTimeout(upload.timer);
    for (const id of upload.chunkIds) this.uploads.delete(id);
    upload.resolve();
  }

  private failUpload(upload: AssetUpload, error: AssetError): void {
    clearTimeout(upload.timer);
    for (const id of upload.chunkIds) this.uploads.delete(id);
    upload.reject(error);
  }

  private assetTimer(id: string): NodeJS.Timeout {
    return setTimeout(() => {
      const download = this.downloads.get(id);
      if (download) this.failDownload(id, download, new AssetError('O Host parou de enviar a imagem'));
    }, this.assetTimeoutMs);
  }

  /** O Host entrega um arquivo por vez: a resposta a qualquer um renova o prazo dos que esperam a vez. */
  private renewDownloads(): void {
    for (const [id, download] of this.downloads) {
      clearTimeout(download.timer);
      download.timer = this.assetTimer(id);
    }
  }

  private failDownload(id: string, download: AssetDownload, error: AssetError): void {
    clearTimeout(download.timer);
    this.downloads.delete(id);
    download.reject(error);
    this.startDownloads();
  }

  private receiveChunk(replyTo: string, chunk: Parameters<ChunkAssembler['add']>[0]): void {
    const download = this.downloads.get(replyTo);
    if (!download) return;
    this.renewDownloads();
    try {
      const asset = download.assembler.add(chunk);
      this.onAssetProgress?.(chunk.sha256, chunk.index + 1, chunk.count);
      if (!asset) return;
      clearTimeout(download.timer);
      this.downloads.delete(replyTo);
      download.resolve(asset);
      this.startDownloads();
    } catch (err: unknown) {
      this.failDownload(replyTo, download, err instanceof AssetError ? err : new AssetError('Imagem inválida'));
    }
  }

  sendVoice(command: VoiceCommand): void {
    if (command.action === 'audio' && !voiceFits(this.socket)) return;
    this.write({ type: 'VoiceCommand', payload: command });
  }

  private write(message: OutgoingClientMessage): void {
    if (this.socket.readyState === WebSocket.OPEN) this.socket.send(encode(message));
  }

  private receive(raw: RawData, isBinary: boolean): void {
    if (this.socket.readyState !== WebSocket.OPEN) return;
    const decoded = decode(HostMessageSchema, raw, isBinary);
    if (!decoded.ok) {
      if (this.stateReceiver.active) {
        this.abortState(STATE_CLOSE.invalid);
        return;
      }
      this.write({ type: 'Error', ...(decoded.replyTo !== undefined ? { replyTo: decoded.replyTo } : {}), payload: { code: 'invalid_message', message: decoded.message } });
      return;
    }
    try {
      const message = this.stateReceiver.receive(decoded.value);
      if (message) this.route(message);
    } catch (err: unknown) {
      if (!(err instanceof StateTransferError)) throw err;
      this.abortState(STATE_CLOSE.invalid);
    }
  }

  private route(message: Exclude<HostMessage, { type: 'StateTransferChunk' }>): void {
    switch (message.type) {
      case 'VoiceRoster':
        this.roster = message.payload;
        this.onVoice?.({ kind: 'roster', roster: message.payload });
        return;
      case 'VoiceSignal':
        this.onVoice?.({ kind: 'signal', signal: message.payload });
        return;
      case 'VoiceAudio':
        this.onVoice?.({ kind: 'audio', audio: message.payload });
        return;
      case 'MapPing':
        if (!this.resyncing) this.onMapPing?.(message.payload);
        return;
      case 'IntentResult': {
        const pending = this.pending.get(message.replyTo);
        if (!pending) return;
        this.finishIntent(message.replyTo, message.payload);
        return;
      }
      case 'StateSnapshot':
        if (message.payload.rev < this.revision) return;
        this.resyncing = false;
        clearTimeout(this.resyncTimer);
        this.chatStart = message.payload.chatFrom;
        this.chatViewEpoch++;
        this.update(message.payload.state, message.payload.rev);
        return;
      case 'ChatHistory': {
        const history = this.histories.get(message.replyTo);
        if (!history) return;
        this.histories.delete(message.replyTo);
        clearTimeout(history.timer);
        history.resolve(message.payload);
        return;
      }
      case 'StatePatch':
        this.patch(message.payload.rev, message.payload.baseRev, message.payload.ops, message.payload.chatViewChanged === true);
        return;
      case 'Ping':
        this.write({ type: 'Pong', replyTo: message.id, payload: { t: message.payload.t } });
        return;
      case 'AssetChunk':
        this.receiveChunk(message.replyTo, message.payload);
        return;
      case 'AssetUploadAck': {
        const upload = this.uploads.get(message.replyTo);
        if (upload) this.finishUpload(upload);
        return;
      }
      case 'Error': {
        const download = message.replyTo !== undefined ? this.downloads.get(message.replyTo) : undefined;
        if (download && message.replyTo !== undefined) {
          this.renewDownloads();
          this.failDownload(message.replyTo, download, new AssetError(message.payload.code === 'asset_not_found' ? 'O Host não tem essa imagem' : message.payload.message));
          return;
        }
        const upload = message.replyTo !== undefined ? this.uploads.get(message.replyTo) : undefined;
        if (upload) {
          this.failUpload(upload, new AssetError(message.payload.message));
          return;
        }
        if (message.replyTo !== undefined) {
          this.finishIntent(message.replyTo, { status: 'rejected', code: 'internal_error', message: message.payload.message });
        }
        return;
      }
      case 'HandshakeChallenge':
      case 'HandshakeAccept':
      case 'HandshakeReject':
      case 'Pong':
        return;
    }
  }

  private patch(rev: number, baseRev: number, ops: Parameters<typeof applyPatch>[1], chatViewChanged: boolean): void {
    if (this.resyncing || rev <= this.revision) return;
    if (baseRev !== this.revision) {
      this.resync();
      return;
    }
    try {
      const localOps = this.chatStart === 0 ? ops : ops.flatMap(op => {
        const index = op.op === 'replace' ? /^\/chat\/(\d+)$/.exec(op.path)?.[1] : undefined;
        if (index === undefined) return [op];
        const local = Number(index) - this.chatStart;
        return local < 0 ? [] : [{ ...op, path: '/chat/' + String(local) }];
      });
      const next = applyPatch(this.current, localOps);
      if (ops.some((op) => op.path === '/chat')) this.chatStart = 0;
      if (chatViewChanged) this.chatViewEpoch++;
      this.update(next, rev);
    } catch (err: unknown) {
      if (!(err instanceof PatchError)) throw err;
      this.resync();
    }
  }

  /** Lacuna ou patch que não cabe: descarta e pede o estado inteiro. */
  private resync(): void {
    this.resyncing = true;
    this.resyncTimer = setTimeout(() => { this.abortState(STATE_CLOSE.timeout); }, STATE_TRANSFER_TIMEOUT_MS);
    void this.send({ kind: 'session.resync', data: {} });
  }

  private abortState(code: number): void {
    this.stateReceiver.clear();
    clearTimeout(this.resyncTimer);
    this.stateError = stateCloseMessage(code);
    this.socket.close(code);
  }

  private update(state: SessionState, rev: number): void {
    this.current = state;
    this.revision = rev;
    for (const listener of this.listeners) listener(state, rev);
  }
}
