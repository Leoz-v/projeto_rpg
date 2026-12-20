import { createDicePhysics } from './physics';
import type { PhysicsWorkerRequest, PhysicsWorkerResponse } from './physics-worker-protocol';

/** One simulation per worker; the only inputs are already authorized visual faces. */
export function createPhysicsWorkerHandler(): (request: PhysicsWorkerRequest) => PhysicsWorkerResponse {
  let simulation: ReturnType<typeof createDicePhysics> | undefined;
  return request => {
    try {
      if (request.kind === 'start') {
        if (simulation) throw new Error('Simulation already started');
        simulation = createDicePhysics(request.dice, request.options);
        return { id: request.id, kind: 'frame', frame: simulation.snapshot() };
      }
      if (!simulation) throw new Error('Simulation not started');
      const frame = simulation.step(request.elapsed);
      if (frame.done) {
        simulation.dispose();
        simulation = undefined;
      }
      return { id: request.id, kind: 'frame', frame };
    } catch (error) {
      simulation?.dispose();
      simulation = undefined;
      return { id: request.id, kind: 'error', message: error instanceof Error ? error.message : 'Dice physics failed' };
    }
  };
}
