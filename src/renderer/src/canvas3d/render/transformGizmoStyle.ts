import { FlatMaterial } from '@pixi/3d';
import type { RotationAxis } from './propTransform';

export const GIZMO_AXES: readonly { axis: RotationAxis; color: readonly [number, number, number] }[] = [
  { axis: 'x', color: [0.96, 0.28, 0.28] },
  { axis: 'y', color: [0.26, 0.92, 0.44] },
  { axis: 'z', color: [0.30, 0.62, 1.0] },
];

export function createGizmoMaterial(vertexColors: boolean): FlatMaterial {
  const material = new FlatMaterial({ baseColor: 0xffffff, vertexColors, alphaMode: 'blend', alpha: 0.96 });
  material.state.depthTest = false;
  material.state.depthMask = false;
  return material;
}
