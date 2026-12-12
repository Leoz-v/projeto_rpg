import { describe, expect, it } from 'vitest';
import { TOKEN_MARKER_STROKE, TOKEN_SELECTION_SHAPE, TOKEN_TARGET_SHAPE } from './token-indicators';

const xs = (points: readonly number[]): number[] => points.filter((_, i) => i % 2 === 0);
const ys = (points: readonly number[]): number[] => points.filter((_, i) => i % 2 === 1);

describe('token marker geometry', () => {
  it('keeps the four selection corners away from the face and the horizontal aim markers', () => {
    expect(TOKEN_SELECTION_SHAPE).toHaveLength(4);
    const quadrants = new Set<string>();
    for (const points of TOKEN_SELECTION_SHAPE) {
      const x = xs(points);
      const y = ys(points);
      const [firstX] = x;
      const [firstY] = y;
      if (firstX === undefined || firstY === undefined) throw new Error('Empty corner');
      quadrants.add(`${Math.sign(firstX)}:${Math.sign(firstY)}`);
      expect(x.every(value => Math.sign(value) === Math.sign(firstX))).toBe(true);
      expect(y.every(value => Math.sign(value) === Math.sign(firstY))).toBe(true);
      expect(Math.min(...y.map(Math.abs)) - TOKEN_MARKER_STROKE / 2).toBeGreaterThan(0.15);
    }
    expect(quadrants.size).toBe(4);
  });

  it('places the target chevrons opposite each other without crossing the portrait or the top/bottom HUD', () => {
    expect(TOKEN_TARGET_SHAPE).toHaveLength(2);
    const [right, left] = TOKEN_TARGET_SHAPE;
    if (!right) throw new Error('Missing chevron');
    expect(left).toEqual(right.map((point, i) => i % 2 === 0 ? -point : point));
    expect(Math.min(...xs(right)) - TOKEN_MARKER_STROKE / 2).toBeGreaterThan(0.44);
    expect(Math.max(...ys(right).map(Math.abs)) + TOKEN_MARKER_STROKE / 2).toBeLessThan(0.15);
  });
});
