import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  HostMessageSchema, MAX_FRAME_BYTES, MAX_STATE_TRANSFER_BYTES, STATE_TRANSFER_TIMEOUT_MS,
  StateTransferChunkSchema,
} from '../../shared/protocol';
import { decodeText, type OutgoingHostMessage } from './codec';
import { planStateTransfer, StateReceiver, StateTransferError } from './state-transfer';

function patch(value: string): Extract<OutgoingHostMessage, { type: 'StatePatch' }> {
  return { type: 'StatePatch', payload: { rev: 2, baseRev: 1, ops: [{ op: 'replace', path: '/campaign/name', value }] } };
}

function messages(message: ReturnType<typeof patch>) {
  const plan = planStateTransfer(message);
  if (!plan) throw new Error('expected an encodable state');
  let bytes = 0;
  const decoded = [...plan.frames].map((frame) => {
    const frameBytes = Buffer.byteLength(frame);
    expect(frameBytes).toBeLessThanOrEqual(MAX_FRAME_BYTES);
    bytes += frameBytes;
    const result = decodeText(HostMessageSchema, frame);
    if (!result.ok) throw new Error(result.message);
    return result.value;
  });
  expect(bytes).toBeLessThanOrEqual(plan.wireBytes);
  return decoded;
}

afterEach(() => { vi.useRealTimers(); });

describe('multipart state', () => {
  it('keeps a small message as one ordinary frame', () => {
    const message = patch('Mesa');
    expect(messages(message)).toEqual([expect.objectContaining(message)]);
  });

  it('splits UTF-8 without exposing partial patch operations', () => {
    const message = patch('🧙🏽 Português 日本語'.repeat(65_000));
    const parts = messages(message);
    expect(parts.length).toBeGreaterThan(2);
    const receiver = new StateReceiver(() => undefined);
    try {
      for (const part of parts.slice(0, -1)) expect(receiver.receive(part)).toBeUndefined();
      const last = parts.at(-1);
      if (!last) throw new Error('expected final part');
      expect(receiver.receive(last)).toMatchObject(message);
      expect(receiver.active).toBe(false);
    } finally {
      receiver.clear();
    }
  });

  it('releases incomplete state at the fixed deadline and can receive a new transfer', () => {
    vi.useFakeTimers();
    const [first, next] = messages(patch('é'.repeat(700_000)));
    if (!first || !next) throw new Error('expected multipart state');
    const expired = vi.fn();
    const receiver = new StateReceiver(expired);
    try {
      receiver.receive(first);
      vi.advanceTimersByTime(STATE_TRANSFER_TIMEOUT_MS - 1);
      receiver.receive(next);
      expect(expired).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(expired).toHaveBeenCalledTimes(1);
      expect(receiver.active).toBe(false);
      expect(receiver.receive(first)).toBeUndefined();
    } finally {
      receiver.clear();
    }
  });

  it('discards an out-of-order transfer and rejects sizes above the total limit', () => {
    const [first, , last] = messages(patch('é'.repeat(700_000)));
    if (first?.type !== 'StateTransferChunk' || !last) throw new Error('expected multipart state');
    const receiver = new StateReceiver(() => undefined);
    try {
      receiver.receive(first);
      expect(() => receiver.receive(last)).toThrow(StateTransferError);
      expect(receiver.active).toBe(false);
      expect(StateTransferChunkSchema.safeParse({
        ...first, payload: { ...first.payload, totalBytes: MAX_STATE_TRANSFER_BYTES + 1 },
      }).success).toBe(false);
      expect(planStateTransfer(patch('a'.repeat(MAX_STATE_TRANSFER_BYTES)))).toBeUndefined();
    } finally {
      receiver.clear();
    }
  });
});
