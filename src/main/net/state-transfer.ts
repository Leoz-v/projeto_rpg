import { randomUUID } from 'node:crypto';
import {
  type HostMessage, MAX_FRAME_BYTES, MAX_STATE_TRANSFER_BYTES, STATE_CHUNK_BYTES,
  STATE_TRANSFER_TIMEOUT_MS, StatePatchSchema, StateSnapshotSchema,
} from '../../shared/protocol';
import { decodeText, encode, type OutgoingHostMessage } from './codec';

type Kind = 'StateSnapshot' | 'StatePatch';
type StateMessage = Extract<HostMessage, { type: Kind }>;
type Chunk = Extract<HostMessage, { type: 'StateTransferChunk' }>['payload'];

export const STATE_CLOSE = {
  tooLarge: 4010,
  slow: 4011,
  invalid: 4012,
  timeout: 4013,
} as const;

export function stateCloseMessage(code: number): string | undefined {
  switch (code) {
    case STATE_CLOSE.tooLarge: return 'O estado da mesa excede o limite de 32 MiB';
    case STATE_CLOSE.slow: return 'A conexão não conseguiu acompanhar as atualizações da mesa';
    case STATE_CLOSE.invalid: return 'O Host enviou um estado incompleto ou inválido';
    case STATE_CLOSE.timeout: return 'O estado da mesa não chegou a tempo';
    default: return undefined;
  }
}

export interface StateFrames {
  /** Limite superior dos bytes em trânsito (inclui envelopes e framing WebSocket). */
  wireBytes: number;
  frames: Iterable<string>;
}

/** Frames pequenos mantêm o formato anterior. Base64 divide bytes UTF-8, não caracteres. */
export function planStateTransfer(message: Extract<OutgoingHostMessage, { type: Kind }>): StateFrames | undefined {
  const frame = encode(message);
  const totalBytes = Buffer.byteLength(frame);
  if (totalBytes <= MAX_FRAME_BYTES) return { wireBytes: totalBytes + 16, frames: [frame] };
  if (totalBytes > MAX_STATE_TRANSFER_BYTES) return undefined;
  const parts = Math.ceil(totalBytes / STATE_CHUNK_BYTES);
  return { wireBytes: 4 * Math.ceil(totalBytes / 3) + 512 * parts, frames: chunks(frame, message.type, parts) };
}

function* chunks(frame: string, messageType: Kind, parts: number): Generator<string> {
  const transferId = randomUUID();
  const bytes = Buffer.from(frame, 'utf8');
  for (let index = 0; index < parts; index++) {
    const data = bytes.subarray(index * STATE_CHUNK_BYTES, (index + 1) * STATE_CHUNK_BYTES).toString('base64');
    yield encode({ type: 'StateTransferChunk', payload: { transferId, messageType, totalBytes: bytes.length, index, data } });
  }
}

export class StateTransferError extends Error {}

interface Pending {
  id: string;
  kind: Kind;
  bytes: Buffer;
  next: number;
  deadline: number;
  timer: NodeJS.Timeout;
}

/** Um único estado em montagem por conexão, com prazo fixo e memória limitada. */
export class StateReceiver {
  private pending: Pending | undefined;

  constructor(private readonly expired: () => void) {}

  get active(): boolean {
    return this.pending !== undefined;
  }

  clear(): void {
    clearTimeout(this.pending?.timer);
    this.pending = undefined;
  }

  receive(message: HostMessage): Exclude<HostMessage, { type: 'StateTransferChunk' }> | undefined {
    try {
      if (message.type === 'StateTransferChunk') return this.add(message.payload);
      if (this.active && (message.type === 'StateSnapshot' || message.type === 'StatePatch')) {
        throw new StateTransferError('Estado intercalado');
      }
      return message;
    } catch (err: unknown) {
      this.clear();
      throw err;
    }
  }

  private add(chunk: Chunk): StateMessage | undefined {
    const offset = chunk.index * STATE_CHUNK_BYTES;
    const size = Math.min(STATE_CHUNK_BYTES, chunk.totalBytes - offset);
    if (size <= 0 || chunk.data.length !== Math.ceil(size / 3) * 4) throw new StateTransferError('Tamanho inválido');
    const data = Buffer.from(chunk.data, 'base64');
    if (data.length !== size) throw new StateTransferError('Tamanho inválido');
    if (!this.pending) {
      if (chunk.index !== 0) throw new StateTransferError('Primeira parte ausente');
      this.pending = {
        id: chunk.transferId, kind: chunk.messageType, bytes: Buffer.alloc(chunk.totalBytes), next: 0, deadline: performance.now() + STATE_TRANSFER_TIMEOUT_MS,
        timer: setTimeout(() => { this.clear(); this.expired(); }, STATE_TRANSFER_TIMEOUT_MS),
      };
    }
    const pending = this.pending;
    if (performance.now() >= pending.deadline) {
      this.clear();
      this.expired();
      return undefined;
    }
    if (pending.id !== chunk.transferId || pending.kind !== chunk.messageType ||
        pending.bytes.length !== chunk.totalBytes || pending.next !== chunk.index) {
      throw new StateTransferError('Partes fora de ordem ou incompatíveis');
    }
    data.copy(pending.bytes, offset);
    pending.next++;
    if (offset + size !== chunk.totalBytes) return undefined;

    this.clear();
    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(pending.bytes);
    } catch {
      throw new StateTransferError('UTF-8 inválido');
    }
    const result = pending.kind === 'StateSnapshot'
      ? decodeText(StateSnapshotSchema, text)
      : decodeText(StatePatchSchema, text);
    if (!result.ok) throw new StateTransferError('Estado inválido');
    return result.value;
  }
}
