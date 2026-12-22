import type { GizmoWorldPoint, LightAxis, LightGizmoPosition } from '../../canvas/map-hud';
import { METERS_PER_FOOT, TILE_SIZE_METERS } from '../terrain/constants';

const axes: readonly LightAxis[] = ['x', 'y', 'elevationFeet'];
export function translateEmitter(point: GizmoWorldPoint, axis: LightAxis, meters: number): GizmoWorldPoint {
  return { x: point.x + (axis === 'x' ? meters : 0), y: point.y + (axis === 'elevationFeet' ? meters : 0), z: point.z + (axis === 'y' ? meters : 0) };
}

export function projectTranslationGizmo(world: NonNullable<LightGizmoPosition['world']>, drag?: { axis: LightAxis; delta: number }) {
  const center = drag ? translateEmitter(world.center, drag.axis, drag.delta * (drag.axis === 'elevationFeet' ? METERS_PER_FOOT : TILE_SIZE_METERS)) : world.center;
  const origin = world.project(center);
  if (!origin) return null;
  const metersToPixels = Math.max(...axes.map(axis => {
    const p = world.project(translateEmitter(center, axis, 1));
    return p ? Math.hypot(p.x - origin.x, p.y - origin.y) : 0;
  }));
  if (metersToPixels < 0.001) return null;
  const scale = 72 / metersToPixels;
  const tips: Partial<Record<LightAxis, { x: number; y: number }>> = {};
  for (const axis of axes) {
    const tip = world.project(translateEmitter(center, axis, scale));
    if (!tip) continue;
    const x = tip.x - origin.x, y = tip.y - origin.y;
    // A genuinely end-on axis cannot be dragged in this camera view.
    if (Math.hypot(x, y) >= 16) tips[axis] = { x, y };
  }
  return { center, origin, scale, tips };
}
