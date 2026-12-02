import { describe, expect, it } from 'vitest';
import { computeThumbnailFraming } from '../assetThumbnails';

describe('computeThumbnailFraming', () => {
  it('normalizes model scale by largest dimension and centers its bounding box at origin', () => {
    const framing = computeThumbnailFraming({ x: 4, y: 2, z: 1 }, { x: 2, y: 1, z: -0.5 });
    expect(framing.scale).toBeCloseTo(0.25, 6);
    expect(framing.offsetX).toBeCloseTo(-0.5, 6);
    expect(framing.offsetY).toBeCloseTo(-0.25, 6);
    expect(framing.offsetZ).toBeCloseTo(0.125, 6);
  });

  it('places camera in positive-XYZ 3/4 isometric studio octant at a safe framing distance', () => {
    const cube = computeThumbnailFraming({ x: 2, y: 2, z: 2 }, { x: 0, y: 1, z: 0 });
    expect(cube.camX).toBeGreaterThan(0);
    expect(cube.camY).toBeGreaterThan(0);
    expect(cube.camZ).toBeGreaterThan(0);

    const dist = Math.hypot(cube.camX, cube.camY, cube.camZ);
    // Bounding sphere of unit cube has radius sqrt(0.75) ~= 0.866; at 36 deg FOV distance should be > 2.8
    expect(dist).toBeGreaterThan(2.5);
    expect(dist).toBeLessThan(4.5);
  });

  it('handles degenerate or non-finite bounds safely without NaN', () => {
    const framing = computeThumbnailFraming(
      { x: 0, y: Number.NaN, z: 0 },
      { x: Number.POSITIVE_INFINITY, y: 0, z: 0 }
    );
    expect(Number.isFinite(framing.scale)).toBe(true);
    expect(Number.isFinite(framing.offsetX)).toBe(true);
    expect(Number.isFinite(framing.camX)).toBe(true);
    expect(Number.isFinite(framing.camY)).toBe(true);
    expect(Number.isFinite(framing.camZ)).toBe(true);
  });
});
