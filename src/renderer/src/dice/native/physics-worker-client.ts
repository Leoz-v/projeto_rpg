import type { PhysicsDie, PhysicsFrame, PhysicsOptions } from './physics';
import type { PhysicsWorkerRequest, PhysicsWorkerResponse } from './physics-worker-protocol';

type Port = Pick<Worker, 'postMessage' | 'terminate' | 'onmessage' | 'onerror' | 'onmessageerror'>;
type Pending = { id: number; resolve: (frame: PhysicsFrame) => void; reject: (error: Error) => void };

/** One worker and at most one outstanding frame request per visual throw. */
export function createPhysicsWorkerClient(
  port: Port,
): {
  start(dice: readonly PhysicsDie[], options: PhysicsOptions): Promise<PhysicsFrame>;
  step(elapsed: number): Promise<PhysicsFrame>;
  dispose(): void;
} {
  let pending: Pending | undefined;
  let closed = false;
  let started = false;
  let id = 0;

  function close(error: Error): void {
    if (closed) return;
    closed = true;
    port.onmessage = null;
    port.onerror = null;
    port.onmessageerror = null;
    port.terminate();
    const current = pending;
    pending = undefined;
    current?.reject(error);
  }

  port.onmessage = (event: MessageEvent<PhysicsWorkerResponse>) => {
    const current = pending;
    if (closed || !current || current.id !== event.data.id) return;
    pending = undefined;
    if (event.data.kind === 'frame') current.resolve(event.data.frame);
    else {
      const error = new Error(event.data.message);
      current.reject(error);
      close(error);
    }
  };
  port.onerror = () => { close(new Error('Dice worker failed')); };
  port.onmessageerror = () => { close(new Error('Dice worker message failed')); };

  function request(message: PhysicsWorkerRequest): Promise<PhysicsFrame> {
    if (closed || pending) return Promise.reject(new Error('Dice worker unavailable or busy'));
    return new Promise((resolve, reject) => {
      pending = { id: message.id, resolve, reject };
      try { port.postMessage(message); }
      catch (error) { close(error instanceof Error ? error : new Error('Dice worker send failed')); }
    });
  }

  return {
    start(dice, options) {
      if (started) return Promise.reject(new Error('Dice worker already started'));
      started = true;
      return request({ id: ++id, kind: 'start', dice, options });
    },
    step(elapsed) {
      if (!started) return Promise.reject(new Error('Dice worker not started'));
      return request({ id: ++id, kind: 'step', elapsed });
    },
    dispose() { close(new Error('Dice worker disposed')); },
  };
}

export function createNativePhysicsWorker(): ReturnType<typeof createPhysicsWorkerClient> {
  return createPhysicsWorkerClient(new Worker(new URL('./physics.worker.ts', import.meta.url), { type: 'module' }));
}
