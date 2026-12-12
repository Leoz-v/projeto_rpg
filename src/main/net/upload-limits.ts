import { ASSET_CHUNK_BYTES, ASSET_TIMEOUT_MS, MAX_ASSET_BYTES } from '../../shared/protocol';
import { ChunkAssembler } from '../assets';

/** Reserva o pior caso de montagem: pedaços retidos e uma cópia contígua. */
export class UploadBudget {
  private bytes = 0;
  private active = 0;

  constructor(private readonly maxBytes: number, private readonly maxActive: number) {}

  reserve(size: number): (() => void) | undefined {
    const bytes = size * 2;
    if (!Number.isSafeInteger(size) || size < 1 || size > MAX_ASSET_BYTES ||
        this.active >= this.maxActive || this.bytes + bytes > this.maxBytes) return undefined;
    this.bytes += bytes;
    this.active++;
    let reserved = true;
    return () => {
      if (!reserved) return;
      reserved = false;
      this.active--;
      this.bytes -= bytes;
    };
  }
}

export const hostUploadBudget = (): UploadBudget => new UploadBudget(4 * MAX_ASSET_BYTES, 8);
const playerUploadBudget = (): UploadBudget => new UploadBudget(2 * MAX_ASSET_BYTES, 2);

interface PendingUpload {
  assembler: ChunkAssembler;
  replyTo: string;
  timer: NodeJS.Timeout;
  deadline: number;
  onExpire: (replyTo: string) => void;
  release: () => void;
}

/** Reservas por conexão. Todos os caminhos de saída passam por `finish`. */
export class PendingUploads {
  private readonly local = playerUploadBudget();
  private readonly entries = new Map<string, PendingUpload>();

  constructor(
    private readonly host: UploadBudget,
    private readonly now: () => number = () => performance.now(),
  ) {}

  get(id: string): PendingUpload | undefined {
    const entry = this.entries.get(id);
    if (entry && this.now() >= entry.deadline) {
      // O callback do timer pode estar atrasado pelo loop de eventos.
      this.expire(id);
      return undefined;
    }
    return entry;
  }

  begin(id: string, sha256: string, size: number, replyTo: string, expire: (replyTo: string) => void): PendingUpload | undefined {
    if (this.entries.has(id)) return undefined;
    const releaseLocal = this.local.reserve(size);
    if (!releaseLocal) return undefined;
    const releaseHost = this.host.reserve(size);
    if (!releaseHost) {
      releaseLocal();
      return undefined;
    }
    const entry: PendingUpload = {
      assembler: new ChunkAssembler(sha256),
      replyTo,
      deadline: this.now() + ASSET_TIMEOUT_MS,
      onExpire: expire,
      timer: setTimeout(() => { this.expire(id); }, ASSET_TIMEOUT_MS),
      release: () => { releaseLocal(); releaseHost(); },
    };
    this.entries.set(id, entry);
    return entry;
  }

  private expire(id: string): void {
    const entry = this.entries.get(id);
    if (!entry) return;
    this.finish(id);
    entry.onExpire(entry.replyTo);
  }

  finish(id: string): void {
    const entry = this.entries.get(id);
    if (!entry) return;
    this.entries.delete(id);
    clearTimeout(entry.timer);
    entry.release();
  }

  clear(): void {
    for (const id of this.entries.keys()) this.finish(id);
  }
}

/** Um crédito proporcional ao tamanho limita o trabalho; um custo mínimo
 * também limita o processamento de pedaços pequenos. Envios novos têm um
 * crédito separado para limitar gravações pequenas em sequência. */
export class UploadRate {
  private work: number;
  private starts: number;
  private updatedAt: number;

  constructor(
    private readonly workCapacity: number,
    private readonly workPerSecond: number,
    private readonly startCapacity: number,
    private readonly startsPerSecond: number,
    private readonly now: () => number = () => performance.now(),
  ) {
    this.work = workCapacity;
    this.starts = startCapacity;
    this.updatedAt = this.now();
  }

  allow(bytes: number, start: boolean): boolean {
    const now = this.now();
    const seconds = Math.max(0, now - this.updatedAt) / 1000;
    this.updatedAt = now;
    this.work = Math.min(this.workCapacity, this.work + seconds * this.workPerSecond);
    this.starts = Math.min(this.startCapacity, this.starts + seconds * this.startsPerSecond);
    const cost = Math.max(bytes, ASSET_CHUNK_BYTES / 8);
    if (this.work < cost || (start && this.starts < 1)) return false;
    this.work -= cost;
    if (start) this.starts--;
    return true;
  }
}

export const hostUploadRate = (): UploadRate => new UploadRate(4 * MAX_ASSET_BYTES, MAX_ASSET_BYTES, 16, 4);
export const playerUploadRate = (): UploadRate => new UploadRate(2 * MAX_ASSET_BYTES, MAX_ASSET_BYTES / 4, 4, 1);

/** O schema já validou Base64: mede o pedaço antes de decodificar. */
export function uploadChunkBytes(data: string): number {
  const padding = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0;
  return data.length / 4 * 3 - padding;
}
