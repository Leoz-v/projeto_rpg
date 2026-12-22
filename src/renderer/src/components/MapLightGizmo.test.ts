import { describe, expect, it } from 'vitest';
import { ZERO_LIGHT_OFFSET } from '../../../shared/protocol';
import { adjustLightOffset } from './MapLightGizmo';

describe('precision light adjustments', () => {
  it('adjusts one axis, preserves the other axes and rounds to hundredths', () => {
    const base = { x: 5, y: 5 };
    const map = { width: 10, height: 10 };
    expect(adjustLightOffset(base, { x: 0, y: 0.25, elevationFeet: 2 }, 'x', 0.126, map))
      .toEqual({ x: 0.13, y: 0.25, elevationFeet: 2 });
    expect(adjustLightOffset(base, ZERO_LIGHT_OFFSET, 'elevationFeet', 100, map).elevationFeet).toBe(50);
    expect(adjustLightOffset({ x: 9.8, y: 2 }, ZERO_LIGHT_OFFSET, 'x', 1, map).x).toBeCloseTo(0.2);
  });
});
