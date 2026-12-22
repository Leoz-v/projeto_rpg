import { setTimeout as delay } from 'node:timers/promises';
import { ASSET_CHUNK_BYTES, MAX_ASSET_BYTES, type ErrorCode } from '../../shared/protocol';
import { AssetError, type AssetDownloadSource, type ChunkPayload } from '../assets';

interface Transport {
  open(sha: string, signal: AbortSignal): Promise<AssetDownloadSource | undefined>;
  ready(signal: AbortSignal): Promise<void>;
  send(replyTo: string, chunk: ChunkPayload, signal: AbortSignal): Promise<void>;
  fail(replyTo: string, code: ErrorCode, message: string): void;
  log(message: string): void;
}

const MAX_QUEUED = 32;
const REQUEST_BURST = MAX_QUEUED + 1;
const REQUESTS_PER_SECOND = 8;
const BYTES_PER_SECOND = 8 * 1024 * 1024;
/** Sem conseguir entregar nenhum pedaço por este tempo, o download é cancelado. */
const STALL_MS = 25_000;
/** Limite do download inteiro, mesmo que avance devagar. */
const MAX_TRANSFER_MS = 5 * 60_000;

interface Request {
  replyTo: string;
  sha: string;
}

/** Uma transferência ativa por jogador; a fila retém só hashes, sem abrir arquivos. */
export class AssetDownloads {
  private readonly pending: Request[] = [];
  private readonly activeHashes = new Set<string>();
  private pumping = false;
  private stopped = false;
  private active: AbortController | undefined;
  private requestCredits = REQUEST_BURST;
  private lastRefill = performance.now();
  private lastLimitNotice = Number.NEGATIVE_INFINITY;
  private nextSend = 0;

  constructor(private readonly transport: Transport) {}

  request(replyTo: string, sha: string): void {
    if (this.stopped) return;
    const now = performance.now();
    if (this.pending.length >= MAX_QUEUED || this.activeHashes.has(sha)) {
      if (now - this.lastLimitNotice >= 1000) {
        this.lastLimitNotice = now;
        this.transport.fail(replyTo, 'invalid_message', 'Limite de downloads atingido. Aguarde e tente novamente.');
      }
      return;
    }
    this.activeHashes.add(sha);
    this.pending.push({ replyTo, sha });
    if (!this.pumping) void this.pump().catch((err: unknown) => { this.report(err); });
  }

  stop(): void {
    this.stopped = true;
    this.pending.length = 0;
    this.activeHashes.clear();
    this.active?.abort();
  }

  private report(err: unknown): void {
    this.transport.log(`erro ao entregar asset: ${err instanceof Error ? err.message : String(err)}`);
  }

  private async pump(): Promise<void> {
    this.pumping = true;
    try {
      let request: Request | undefined;
      while ((request = this.pending.shift()) !== undefined) {
        try {
          await this.takeCredit();
          if (this.stopped) return;
          await this.transfer(request);
        } finally {
          this.activeHashes.delete(request.sha);
        }
      }
    } finally {
      this.pumping = false;
    }
  }

  /** Depois da rajada inicial, os pedidos da fila esperam a vez em vez de serem recusados. */
  private async takeCredit(): Promise<void> {
    for (;;) {
      const now = performance.now();
      this.requestCredits = Math.min(REQUEST_BURST, this.requestCredits + (now - this.lastRefill) / 1000 * REQUESTS_PER_SECOND);
      this.lastRefill = now;
      if (this.requestCredits >= 1 || this.stopped) break;
      const ms = Math.ceil((1 - this.requestCredits) / REQUESTS_PER_SECOND * 1000);
      await new Promise((resolve) => { setTimeout(resolve, ms); });
    }
    this.requestCredits--;
  }

  private async transfer({ replyTo, sha }: Request): Promise<void> {
    // O prazo conta a partir daqui: o tempo na fila não é culpa deste arquivo.
    const abort = new AbortController();
    const cancel = (): void => { abort.abort(); };
    let stall = setTimeout(cancel, STALL_MS);
    const timer = setTimeout(cancel, MAX_TRANSFER_MS);
    this.active = abort;
    let source: AssetDownloadSource | undefined;
    try {
      await this.transport.ready(abort.signal);
      source = await this.transport.open(sha, abort.signal);
      abort.signal.throwIfAborted();
      if (!source || source.size < 1 || source.size > MAX_ASSET_BYTES || !Number.isSafeInteger(source.size)) {
        this.transport.fail(replyTo, 'asset_not_found', 'Asset não encontrado');
        return;
      }
      const totalSize = source.size;
      const count = Math.ceil(totalSize / ASSET_CHUNK_BYTES);
      for (let index = 0; index < count; index++) {
        const offset = index * ASSET_CHUNK_BYTES;
        const bytes = Math.min(totalSize - offset, ASSET_CHUNK_BYTES);
        const wait = Math.ceil(this.nextSend - performance.now());
        if (wait > 0) await delay(wait, undefined, { signal: abort.signal });
        await this.transport.ready(abort.signal);
        const part = await source.read(offset, bytes);
        if (part.length !== bytes) throw new AssetError('Asset incompleto');
        abort.signal.throwIfAborted();
        this.nextSend = performance.now() + bytes / BYTES_PER_SECOND * 1000;
        await this.transport.send(replyTo, { sha256: sha, mime: source.mime, totalSize, count, index, data: part.toString('base64') }, abort.signal);
        clearTimeout(stall);
        stall = setTimeout(cancel, STALL_MS);
      }
    } catch (err: unknown) {
      if (this.stopped) return;
      if (abort.signal.aborted) this.timeout(replyTo);
      else {
        this.report(err);
        this.transport.fail(replyTo, 'internal_error', 'Falha ao entregar o asset');
      }
    } finally {
      this.active = undefined;
      clearTimeout(stall);
      clearTimeout(timer);
      try {
        await source?.close();
      } catch (err: unknown) {
        this.report(err);
      }
    }
  }

  private timeout(replyTo: string): void {
    this.transport.fail(replyTo, 'internal_error', 'Tempo esgotado ao baixar o asset. Tente novamente.');
  }
}
