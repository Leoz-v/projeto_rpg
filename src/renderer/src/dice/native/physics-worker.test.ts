import { describe, expect, it, vi } from 'vitest';
import { createPhysicsWorkerClient } from './physics-worker-client';
import { createPhysicsWorkerHandler } from './physics-worker-handler';
import { createDicePhysics, type PhysicsDie } from './physics';
import type { PhysicsWorkerRequest, PhysicsWorkerResponse } from './physics-worker-protocol';

const dice: readonly PhysicsDie[] = [
  { id: 'a', kind: 'd6', value: 4 },
  { id: 'b', kind: 'd20', value: 12 },
];
const options = { seed: 123, maxSeconds: 0.6 };

function harness() {
  const handle = createPhysicsWorkerHandler();
  const messages: PhysicsWorkerRequest[] = [];
  const port = {
    onmessage: null as ((event: MessageEvent<PhysicsWorkerResponse>) => void) | null,
    onerror: null as ((event: ErrorEvent) => void) | null,
    onmessageerror: null as ((event: MessageEvent) => void) | null,
    postMessage: vi.fn((message: PhysicsWorkerRequest) => { messages.push(message); }),
    terminate: vi.fn(),
  };
  function deliver() {
    const next = messages.shift();
    if (!next) throw new Error('Missing request');
    port.onmessage?.(new MessageEvent('message', { data: handle(next) }));
  }
  return { client: createPhysicsWorkerClient(port), port, deliver, messages };
}

describe('native physics worker', () => {
  it('matches the fixed-step kernel exactly, preserving authorized values', async () => {
    const { client, deliver, port } = harness();
    const local = createDicePhysics(dice, options);
    const initial = client.start(dice, options);
    deliver();
    expect(await initial).toEqual(local.snapshot());
    for (let i = 0; i < 6; i++) {
      const step = client.step(0.1);
      deliver();
      expect(await step).toEqual(local.step(0.1));
    }
    client.dispose();
    local.dispose();
    expect(port.terminate).toHaveBeenCalledOnce();
  });

  it('bounds outstanding requests and ignores stale replies', async () => {
    const { client, port, messages, deliver } = harness();
    const first = client.start(dice, options);
    await expect(client.step(0.1)).rejects.toThrow('busy');
    expect(messages).toHaveLength(1);
    port.onmessage?.(new MessageEvent('message', { data: { id: 999, kind: 'error', message: 'stale' } }));
    deliver();
    expect((await first).poses).toHaveLength(2);
    client.dispose();
  });

  it('rejects pending work and terminates exactly once on cancellation or failure', async () => {
    const { client, port } = harness();
    const first = client.start(dice, options);
    const error = expect(first).rejects.toThrow('failed');
    port.onerror?.(new Event('error') as ErrorEvent);
    await error;
    client.dispose();
    expect(port.terminate).toHaveBeenCalledOnce();
    expect(port.onmessage).toBeNull();
    await expect(client.step(0.1)).rejects.toThrow('unavailable');
  });

  it('releases pending promises on deliberate disposal and reports worker rejection', async () => {
    const one = harness();
    const first = one.client.start(dice, options);
    const cancelled = expect(first).rejects.toThrow('disposed');
    one.client.dispose();
    await cancelled;
    const two = harness();
    const bad = two.client.start([{ id: 'bad', kind: 'd6', value: 99 }], options);
    two.deliver();
    await expect(bad).rejects.toThrow('Invalid value');
    expect(two.port.terminate).toHaveBeenCalledOnce();
  });
});
