import { createPhysicsWorkerHandler } from './physics-worker-handler';
import type { PhysicsWorkerRequest, PhysicsWorkerResponse } from './physics-worker-protocol';

// This module runs only inside Vite's dedicated browser worker.
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<PhysicsWorkerRequest>) => void) | null;
  postMessage: (response: PhysicsWorkerResponse) => void;
};
const handle = createPhysicsWorkerHandler();
scope.onmessage = event => { scope.postMessage(handle(event.data)); };
