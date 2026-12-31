import { describeError } from '../diagnostics';
import { sessionAssets } from '../assets/session-assets';
import { randomBytes, randomUUID } from 'node:crypto';
import { memoryIdentityKeys, type PlayerIdentityKeys, verifyIdentity } from '../identity';
import type { AddressInfo } from 'node:net';
import { type RawData, WebSocket, WebSocketServer } from 'ws';
import {
  ASSET_CHUNK_BYTES,
  type AssetMime,
  type ClientMessage,
  type SessionState,
  ClientMessageSchema,
  DEFAULT_MAX_PLAYERS,
  DEFAULT_PORT,
  HANDSHAKE_REJECT_MESSAGES,
  HANDSHAKE_TIMEOUT_MS,
  type HandshakeRejectReason,
  type Intent,
  type MapPing,
  type VoiceCommand,
  type VoiceRoster,
  MAX_FRAME_BYTES,
  PING_INTERVAL_MS,
  PONG_TIMEOUT_MS,
} from '../../shared/protocol';
import { PROTOCOL_VERSION } from '../../shared/versions';
import { type AssetDownloadSource, AssetError, sniffVisualMime } from '../assets';
import type { HostSession, IntentOutcome, StateChange } from '../session';
import { AssetDownloads } from './asset-downloads';
import { DOWNLOAD_HIGH_WATER_BYTES, voiceFits, waitForDownloadSocket, writeDownloadFrame } from './download-socket';
import { type VoiceEvent, VoiceRoom } from './voice-room';
import { decode, encode, type OutgoingHostMessage } from './codec';
import { planStateTransfer, STATE_CLOSE } from './state-transfer';
import { hostUploadBudget, hostUploadRate, PendingUploads, playerUploadRate, uploadChunkBytes, type UploadRate } from './upload-limits';

/**
 * Servidor WebSocket do Host (docs/network-protocol.md): handshake, entrega
 * dos `Intent` ao executor de sessão e transmissão dos patches filtrados por
 * cliente. Nenhuma regra mora aqui. Nenhum erro de um cliente derruba a mesa.
 */

export interface HostServerOptions {
  session: HostSession;
  appVersion: string;
  /** Porta; `0` escolhe uma livre (testes). Padrão: 47820. */
  port?: number;
  /** Interface de rede. Padrão: todas. */
  host?: string;
  /** Senha da mesa; sem ela, qualquer um entra. */
  password?: string;
  /** Máximo de jogadores remotos conectados ao mesmo tempo. */
  maxPlayers?: number;
  /** Registro persistente por campanha; testes isolados podem usar memória. */
  identityKeys?: PlayerIdentityKeys;
  /** Prazos (só os testes mudam). */
  timings?: Partial<{ handshakeMs: number; pingIntervalMs: number; pongTimeoutMs: number }>;
  onMapPing?: (ping: MapPing) => void;
  /** Voz para a tela do mestre, que não passa pela rede. */
  onVoice?: (event: VoiceEvent) => void;
  packageAssetHashes?: (state: SessionState) => Iterable<string>;
  /** Cada mudança de estado, para a tela do mestre (visão completa). */
  onChange?: (change: StateChange) => void;
  /** Problemas que não chegam a nenhum cliente. */
  log?: (message: string) => void;
  /** Assets que o Host entrega (`AssetRequest`) e recebe (`AssetUploadChunk`); sem ele, todo pedido é `asset_not_found`. */
  assets?: {
    openDownload?(sha256: string, signal: AbortSignal): Promise<AssetDownloadSource | undefined>;
    put?(bytes: Buffer, expectedSha256?: string): { sha256: string; mime: AssetMime; size: number };
  };
}

interface Peer {
  socket: WebSocket;
  playerId?: string;
  lastPong: number;
  handshakeTimer?: NodeJS.Timeout;
  challenge?: { hello: Extract<ClientMessage, { type: 'Handshake' }>; id: string; nonce: string };
  downloads?: AssetDownloads;
  visibleAssets?: { rev: number; hashes: Set<string> };
  recentUploads?: string[];
  uploads?: PendingUploads;
  uploadRate?: UploadRate;
  uploadRateNoticeAt?: number;
}

// Limita a fila por jogador, incluindo a expansão Base64 de um estado máximo.
const MAX_STATE_QUEUE_BYTES = 48 * 1024 * 1024;

/**
 * Compressão negociada no WebSocket (nota 0268); o cliente `ws` já a oferece.
 * Nível 1: o estado cai a cerca de um quinto em ~1 ms. Sem contexto entre
 * mensagens, uma conexão parada não segura memória do zlib. O `maxPayload`
 * vale para o tamanho descomprimido.
 */
const COMPRESSION = { zlibDeflateOptions: { level: 1 }, threshold: 1024, serverNoContextTakeover: true, clientNoContextTakeover: true };

export class HostServer {
  private server: WebSocketServer | undefined;
  private heartbeat: NodeJS.Timeout | undefined;
  private readonly peers = new Set<Peer>();
  private readonly uploadBudget = hostUploadBudget();
  private readonly uploadRate = hostUploadRate();
  private readonly voice: VoiceRoom;
  private readonly identityKeys: PlayerIdentityKeys;
  private readonly timings: { handshakeMs: number; pingIntervalMs: number; pongTimeoutMs: number };

  constructor(private readonly options: HostServerOptions) {
    this.identityKeys = options.identityKeys ?? memoryIdentityKeys();
    const { session } = options;
    this.voice = new VoiceRoom({
      isGm: (id) => session.roleOf(id) === 'gm',
      audience: () => Object.entries(session.state.players).flatMap(([id, player]) => (player.connected ? [id] : [])),
      newId: randomUUID,
      send: (id, event) => {
        if (session.roleOf(id) === 'gm') options.onVoice?.(event);
        else for (const peer of this.peers) if (peer.playerId === id) this.sendVoice(peer, event);
      },
    });
    this.timings = {
      handshakeMs: options.timings?.handshakeMs ?? HANDSHAKE_TIMEOUT_MS,
      pingIntervalMs: options.timings?.pingIntervalMs ?? PING_INTERVAL_MS,
      pongTimeoutMs: options.timings?.pongTimeoutMs ?? PONG_TIMEOUT_MS,
    };
  }

  /** Abre a porta e devolve o número dela. */
  async start(): Promise<number> {
    const server = new WebSocketServer({ port: this.options.port ?? DEFAULT_PORT, host: this.options.host, maxPayload: MAX_FRAME_BYTES, perMessageDeflate: COMPRESSION });
    await new Promise<void>((resolve, reject) => {
      server.once('listening', resolve);
      server.once('error', reject);
    });
    server.on('error', (err) => { this.log(`erro no servidor: ${err.message}`); });
    server.on('connection', (socket) => { this.accept(socket); });
    this.server = server;
    this.heartbeat = setInterval(() => { this.checkPeers(); }, this.timings.pingIntervalMs);
    return (server.address() as AddressInfo).port;
  }

  /** Fecha todas as conexões e a porta. */
  async stop(): Promise<void> {
    clearInterval(this.heartbeat);
    for (const peer of this.peers) {
      peer.downloads?.stop();
      peer.uploads?.clear();
      peer.socket.terminate();
    }
    const server = this.server;
    this.server = undefined;
    // Garanta que o estado da sessão reflita todas as desconexões antes de
    // resolver stop(), independentemente da ordem dos callbacks de socket.
    for (const peer of this.peers) this.drop(peer);
    if (server) await new Promise<void>((resolve) => { server.close(() => { resolve(); }); });
  }

  /** `Intent` do mestre local (via IPC): o mesmo executor, a mesma transmissão. */
  dispatch(playerId: string, intent: Intent): IntentOutcome {
    const outcome = this.options.session.handle(playerId, intent);
    if (outcome.mapPing) this.broadcastMapPing(outcome.mapPing);
    if (outcome.change) this.broadcast(outcome.change);
    return outcome;
  }

  /** Voz: um comando do mestre local ou de um jogador (nota 0398). */
  voiceCommand(playerId: string, command: VoiceCommand): void {
    this.voice.command(playerId, command);
  }

  voiceRoster(playerId: string): VoiceRoster {
    return this.voice.rosterFor(playerId);
  }

  private sendVoice(peer: Peer, event: VoiceEvent): void {
    if (event.kind === 'audio') {
      if (voiceFits(peer.socket)) this.send(peer, { type: 'VoiceAudio', payload: event.audio });
      return;
    }
    this.send(peer, event.kind === 'roster' ? { type: 'VoiceRoster', payload: event.roster } : { type: 'VoiceSignal', payload: event.signal });
  }

  /** Quantos jogadores remotos já passaram do handshake. */
  get connectedPlayers(): number {
    let count = 0;
    for (const peer of this.peers) if (peer.playerId !== undefined) count += 1;
    return count;
  }

  private log(message: string): void {
    this.options.log?.(message);
  }

  private accept(socket: WebSocket): void {
    const peer: Peer = { socket, lastPong: Date.now() };
    peer.handshakeTimer = setTimeout(() => { socket.close(1008, 'handshake timeout'); }, this.timings.handshakeMs);
    this.peers.add(peer);
    socket.on('message', (raw: RawData, isBinary: boolean) => { this.receive(peer, raw, isBinary); });
    socket.on('close', () => { this.drop(peer); });
    socket.on('error', (err) => {
      peer.downloads?.stop();
      peer.uploads?.clear();
      this.log(`erro na conexão: ${err.message}`);
    });
  }

  private send(peer: Peer, message: OutgoingHostMessage): void {
    if (peer.socket.readyState === WebSocket.OPEN) peer.socket.send(encode(message));
  }

  private receive(peer: Peer, raw: RawData, isBinary: boolean): void {
    try {
      const decoded = decode(ClientMessageSchema, raw, isBinary);
      if (!decoded.ok) {
        this.send(peer, { type: 'Error', ...(decoded.replyTo !== undefined ? { replyTo: decoded.replyTo } : {}), payload: { code: 'invalid_message', message: decoded.message } });
        return;
      }
      if (peer.socket.readyState === WebSocket.OPEN) this.route(peer, decoded.value);
    } catch (err: unknown) {
      this.log(`erro ao processar mensagem: ${describeError(err)}`);
      this.send(peer, { type: 'Error', payload: { code: 'internal_error', message: 'Erro interno do Host' } });
    }
  }

  private route(peer: Peer, message: ClientMessage): void {
    // Antes do `HandshakeAccept`, somente o handshake e a prova de identidade são processados.
    if (peer.playerId === undefined) {
      if (message.type === 'Handshake' && !peer.challenge) this.handshake(peer, message);
      else if (message.type === 'HandshakeProof' && peer.challenge) this.completeHandshake(peer, message);
      return;
    }
    switch (message.type) {
      case 'Handshake':
      case 'HandshakeProof':
        return;
      case 'Intent':
        this.intent(peer, peer.playerId, message);
        return;
      case 'VoiceCommand':
        this.voiceCommand(peer.playerId, message.payload);
        return;
      case 'AssetRequest':
        this.sendAsset(peer, message.id, message.payload.sha256);
        return;
      case 'AssetUploadChunk':
        this.receiveAssetUpload(peer, message.id, message.payload);
        return;
      case 'ChatHistoryRequest': {
        const { before, limit } = message.payload;
        const page = this.options.session.chatHistory(peer.playerId, before, limit);
        // History replies travel in one frame. Keep the contiguous tail and
        // let the existing "older messages" cursor fetch the rest.
        let bytes = 512; // envelope, ids and array delimiters
        let start = page.entries.length;
        while (start > 0) {
          bytes += Buffer.byteLength(JSON.stringify(page.entries[start - 1])) + 1;
          if (bytes > MAX_FRAME_BYTES) break;
          start--;
        }
        const payload = { from: page.from + start, entries: page.entries.slice(start) };
        this.send(peer, { type: 'ChatHistory', replyTo: message.id, payload });
        return;
      }
      case 'Ping':
        this.send(peer, { type: 'Pong', replyTo: message.id, payload: { t: message.payload.t } });
        return;
      case 'Pong':
        peer.lastPong = Date.now();
        return;
      case 'Error':
        this.log(`cliente relatou erro: ${message.payload.code}`);
        return;
    }
  }

  private canDownload(peer: Peer, sha: string): boolean {
    if (!peer.playerId) return false;
    const { session } = this.options;
    if (peer.visibleAssets?.rev !== session.rev) {
      const state = session.snapshotFor(peer.playerId).state;
      const hashes = sessionAssets(state, false);
      for (const hash of this.options.packageAssetHashes?.(state) ?? []) hashes.add(hash);
      peer.visibleAssets = { rev: session.rev, hashes };
    }
    return peer.visibleAssets.hashes.has(sha);
  }

  /** Enfileira o pedido sem ler o arquivo no caminho das ações da mesa. */
  private sendAsset(peer: Peer, replyTo: string, sha256: string): void {
    const assets = this.options.assets;
    peer.downloads ??= new AssetDownloads({
      open: async (sha, signal) => this.canDownload(peer, sha) ? assets?.openDownload?.(sha, signal) : undefined,
      ready: (signal) => waitForDownloadSocket(peer.socket, signal),
      send: (id, payload, signal) => writeDownloadFrame(peer.socket, { type: 'AssetChunk', replyTo: id, payload }, signal),
      fail: (id, code, message) => {
        // Não acrescente respostas de erro a um socket que não está drenando.
        if (peer.socket.bufferedAmount <= DOWNLOAD_HIGH_WATER_BYTES) {
          this.send(peer, { type: 'Error', replyTo: id, payload: { code, message } });
        }
      },
      log: (message) => { this.log(message); },
    });
    peer.downloads.request(replyTo, sha256);
  }

  /** Recebe pedaços de uma imagem enviada por um jogador, valida e grava no `AssetStore`. */
  private receiveAssetUpload(
    peer: Peer,
    replyTo: string,
    payload: Extract<ClientMessage, { type: 'AssetUploadChunk' }>['payload'],
  ): void {
    const { uploadId } = payload;
    const error = (id: string, message: string): void => {
      this.send(peer, { type: 'Error', replyTo: id, payload: { code: 'invalid_message', message } });
    };
    const bytes = uploadChunkBytes(payload.data);
    const start = payload.index === 0;
    peer.uploadRate ??= playerUploadRate();
    if (!peer.uploadRate.allow(bytes, start) || !this.uploadRate.allow(bytes, start)) {
      peer.uploads?.finish(uploadId);
      // Uma enxurrada de pedidos recusados não deve lotar a fila de saída.
      const now = performance.now();
      if (peer.uploadRateNoticeAt === undefined || now - peer.uploadRateNoticeAt >= 1000) {
        peer.uploadRateNoticeAt = now;
        error(replyTo, 'Limite de envio de imagens atingido. Aguarde e tente novamente.');
      }
      return;
    }

    const assets = this.options.assets;
    if (!assets?.put) {
      if (start) error(replyTo, 'Envio de imagens não suportado');
      return;
    }
    peer.uploads ??= new PendingUploads(this.uploadBudget);
    const uploads = peer.uploads;
    let entry = uploads.get(uploadId);
    // Pedaços atrasados de um envio encerrado não abrem outra reserva.
    if (!entry && !start) return;
    if (bytes < 1 || bytes > ASSET_CHUNK_BYTES || bytes > payload.totalSize) {
      uploads.finish(uploadId);
      error(replyTo, 'Tamanho do pedaço de imagem inválido');
      return;
    }
    if (!entry) {
      entry = uploads.begin(uploadId, payload.sha256, payload.totalSize, replyTo, id => {
        error(id, 'Tempo esgotado ao receber a imagem. Tente novamente.');
      });
      if (!entry) {
        error(replyTo, 'Limite de envios simultâneos atingido. Tente novamente quando houver espaço.');
        return;
      }
    }
    try {
      const assembled = entry.assembler.add(payload);
      if (!assembled) {
        entry.replyTo = replyTo;
        return;
      }
      if (sniffVisualMime(assembled.bytes) !== assembled.mime) throw new AssetError('O arquivo não corresponde ao formato anunciado');
      const stored = assets.put(assembled.bytes, payload.sha256);
      uploads.finish(uploadId);
      // Um retrato novo ainda não aparece na visão do jogador. Só aceite hashes de envios concluídos.
      peer.recentUploads = [stored.sha256, ...(peer.recentUploads ?? [])].slice(0, 32);
      this.send(peer, { type: 'AssetUploadAck', replyTo, payload: { sha256: stored.sha256 } });
    } catch (err: unknown) {
      uploads.finish(uploadId);
      error(replyTo, err instanceof AssetError ? err.message : 'Falha ao receber a imagem');
    }
  }

  private rejectHandshake(peer: Peer, replyTo: string, reason: HandshakeRejectReason): void {
    this.send(peer, {
      type: 'HandshakeReject',
      replyTo,
      payload: { reason, message: HANDSHAKE_REJECT_MESSAGES[reason], ...(reason === 'protocol_mismatch' ? { hostProtocolVersion: PROTOCOL_VERSION } : {}) },
    });
    peer.socket.close(1000, reason);
  }

  /** Por que este `Handshake` não entra, na ordem da seção 2.3; `undefined` se entra. */
  private refusal(hello: Extract<ClientMessage, { type: 'Handshake' }>['payload']): HandshakeRejectReason | undefined {
    const { session, password, maxPlayers = DEFAULT_MAX_PLAYERS } = this.options;
    if (hello.protocolVersion !== PROTOCOL_VERSION) return 'protocol_mismatch';
    if (password !== undefined && hello.sessionPassword !== password) return 'bad_password';
    // O mestre está sempre conectado: ninguém de fora entra com o id dele.
    if (session.isConnected(hello.playerId)) return 'duplicate_player';
    if (this.connectedPlayers >= maxPlayers) return 'session_full';
    return undefined;
  }

  private handshake(peer: Peer, message: Extract<ClientMessage, { type: 'Handshake' }>): void {
    const reason = this.refusal(message.payload);
    if (reason) {
      this.rejectHandshake(peer, message.id, reason);
      return;
    }
    const id = randomUUID();
    const nonce = randomBytes(32).toString('hex');
    peer.challenge = { hello: message, id, nonce };
    this.send(peer, { type: 'HandshakeChallenge', id, replyTo: message.id, payload: { campaignId: this.options.session.state.campaign.id, nonce } });
  }

  private completeHandshake(peer: Peer, proof: Extract<ClientMessage, { type: 'HandshakeProof' }>): void {
    const challenge = peer.challenge;
    if (!challenge) return;
    // Consome o desafio antes de qualquer validação; não pode ser repetido.
    delete peer.challenge;
    const { session } = this.options;
    const message = challenge.hello;
    const hello = message.payload;
    const reason = this.refusal(hello);
    if (reason) {
      this.rejectHandshake(peer, message.id, reason);
      return;
    }
    const { publicKey, signature } = proof.payload;
    if (proof.replyTo !== challenge.id || !verifyIdentity(publicKey, signature, session.state.campaign.id, hello.playerId, challenge.nonce)) {
      this.rejectHandshake(peer, message.id, 'identity_invalid');
      return;
    }
    try {
      const registered = this.identityKeys.get(hello.playerId);
      if (registered !== undefined && registered !== publicKey) {
        this.rejectHandshake(peer, message.id, 'identity_invalid');
        return;
      }
      if (registered === undefined) {
        // Não permite que o primeiro a chegar se aproprie de um id de campanha antiga.
        if (session.roleOf(hello.playerId) !== undefined) {
          this.rejectHandshake(peer, message.id, 'identity_required');
          return;
        }
        this.identityKeys.register(hello.playerId, publicKey);
      }
    } catch {
      this.rejectHandshake(peer, message.id, 'identity_unavailable');
      return;
    }

    const change = session.connect({ playerId: hello.playerId, displayName: hello.displayName });
    clearTimeout(peer.handshakeTimer);
    peer.playerId = hello.playerId;
    peer.lastPong = Date.now();
    const { campaign } = session.state;
    this.send(peer, {
      type: 'HandshakeAccept',
      replyTo: message.id,
      payload: { protocolVersion: PROTOCOL_VERSION, hostAppVersion: this.options.appVersion, campaignId: campaign.id, campaignName: campaign.name, role: 'player' },
    });
    this.snapshot(peer, hello.playerId);
    this.sendVoice(peer, { kind: 'roster', roster: this.voice.rosterFor(hello.playerId) });
    // Os outros recebem a entrada como patch; o novo já a tem no snapshot.
    this.broadcast(change, peer);
  }

  private intent(peer: Peer, playerId: string, message: Extract<ClientMessage, { type: 'Intent' }>): void {
    const { payload } = message;
    const portrait = payload.kind === 'character.update' && payload.data.portrait;
    const artwork = payload.kind === 'inventory.appearance' && payload.data.appearance?.artwork;
    const image = portrait || artwork;
    // O hash de uma imagem sigilosa não basta para publicá-la pela ficha de
    // personagem: exija prova de envio concluído ou acesso já autorizado.
    if (image && !peer.recentUploads?.includes(image) && !this.canDownload(peer, image)) {
      this.send(peer, { type: 'IntentResult', replyTo: message.id, payload: {
        status: 'rejected', code: 'not_allowed', message: portrait
          ? 'Envie a imagem antes de usá-la como retrato'
          : 'Envie a imagem antes de usá-la como arte da cópia',
      } });
      return;
    }
    const outcome = this.options.session.handle(playerId, message.payload);
    this.send(peer, { type: 'IntentResult', replyTo: message.id, payload: outcome.result });
    if (outcome.resync) this.snapshot(peer, playerId);
    if (outcome.mapPing) this.broadcastMapPing(outcome.mapPing);
    if (outcome.change) this.broadcast(outcome.change);
  }

  private broadcastMapPing({ ping, recipients }: NonNullable<IntentOutcome['mapPing']>): void {
    for (const peer of this.peers) {
      if (peer.playerId && recipients.has(peer.playerId)) this.send(peer, { type: 'MapPing', payload: ping });
    }
    this.options.onMapPing?.(ping);
  }

  private sendState(
    peer: Peer,
    message: Extract<OutgoingHostMessage, { type: 'StateSnapshot' | 'StatePatch' }>,
  ): 'sent' | 'too_large' | 'closed' {
    if (peer.socket.readyState !== WebSocket.OPEN) return 'closed';
    const plan = planStateTransfer(message);
    if (!plan) return 'too_large';
    if (peer.socket.bufferedAmount + plan.wireBytes > MAX_STATE_QUEUE_BYTES) {
      peer.socket.close(STATE_CLOSE.slow);
      return 'closed';
    }
    // Estas partes são enfileiradas juntas e não intercalam outra revisão.
    for (const frame of plan.frames) peer.socket.send(frame);
    return 'sent';
  }

  private snapshot(peer: Peer, playerId: string): void {
    const { session } = this.options;
    if (peer.socket.readyState !== WebSocket.OPEN) return;
    if (this.sendState(peer, { type: 'StateSnapshot', payload: { rev: session.rev, ...session.snapshotFor(playerId) } }) === 'too_large') {
      peer.socket.close(STATE_CLOSE.tooLarge);
    }
  }

  private broadcast(change: StateChange, except?: Peer): void {
    for (const peer of this.peers) {
      if (peer === except || peer.playerId === undefined || peer.socket.readyState !== WebSocket.OPEN) continue;
      const result = this.sendState(peer, { type: 'StatePatch', payload: this.options.session.patchFor(change, peer.playerId) });
      // Um patch pode conter substituições grandes mesmo se o estado final couber.
      if (result === 'too_large') this.snapshot(peer, peer.playerId);
    }
    this.options.onChange?.(change);
  }

  private drop(peer: Peer): void {
    // stop() pode ter removido este peer antes do evento close do socket.
    if (!this.peers.delete(peer)) return;
    clearTimeout(peer.handshakeTimer);
    peer.downloads?.stop();
    peer.uploads?.clear();
    if (peer.playerId === undefined) return;
    const change = this.options.session.disconnect(peer.playerId);
    if (change) this.broadcast(change);
    this.voice.disconnected(peer.playerId);
  }

  /** Manda `Ping` a todos e derruba quem não respondeu dentro do prazo. */
  private checkPeers(): void {
    const trayChange = this.options.session.settleExpiredTrayRolls();
    if (trayChange) this.broadcast(trayChange);
    const now = Date.now();
    for (const peer of this.peers) {
      if (peer.playerId === undefined) continue;
      if (now - peer.lastPong > this.timings.pongTimeoutMs) {
        peer.socket.terminate();
        continue;
      }
      this.send(peer, { type: 'Ping', payload: { t: now } });
    }
  }
}
