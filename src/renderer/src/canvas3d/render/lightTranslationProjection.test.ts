import { describe, expect, it } from 'vitest';
import { projectTranslationGizmo, translateEmitter } from './lightTranslationProjection';

describe('native light translation projection', () => {
  it('maps the blue world Z axis to map y and green Y to elevation', () => {
    expect(translateEmitter({ x: 1, y: 2, z: 3 }, 'y', 2)).toEqual({ x: 1, y: 2, z: 5 });
    expect(translateEmitter({ x: 1, y: 2, z: 3 }, 'elevationFeet', 2)).toEqual({ x: 1, y: 4, z: 3 });
  });

  it('projects native endpoints and hides the end-on elevation axis in top view', () => {
    const projection = projectTranslationGizmo({
      center: { x: 1, y: 2, z: 3 }, project: p => ({ x: p.x * 20, y: p.z * 20 }),
    });
    expect(projection?.origin).toEqual({ x: 20, y: 60 });
    expect(projection?.tips.x?.x).toBeCloseTo(72);
    expect(projection?.tips.y?.y).toBeCloseTo(72);
    expect(projection?.tips.elevationFeet).toBeUndefined();
  });

  it('keeps the drag preview in world space under a different camera projection', () => {
    const projection = projectTranslationGizmo({
      center: { x: 1, y: 2, z: 3 }, project: p => ({ x: p.x * 20 - p.z * 10, y: p.z * 10 - p.y * 20 }),
    }, { axis: 'elevationFeet', delta: 1 });
    expect(projection?.center.y).toBeCloseTo(2.3);
    expect(projection?.tips.elevationFeet?.y).toBeLessThan(0);
    expect(projectTranslationGizmo({ center: { x: 0, y: 0, z: 0 }, project: () => null })).toBeNull();
  });
});
