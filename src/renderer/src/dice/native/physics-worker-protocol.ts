import type { PhysicsDie, PhysicsFrame, PhysicsOptions } from './physics';

export type PhysicsWorkerRequest =
  | { id: number; kind: 'start'; dice: readonly PhysicsDie[]; options: PhysicsOptions }
  | { id: number; kind: 'step'; elapsed: number };

export type PhysicsWorkerResponse =
  | { id: number; kind: 'frame'; frame: PhysicsFrame }
  | { id: number; kind: 'error'; message: string };
