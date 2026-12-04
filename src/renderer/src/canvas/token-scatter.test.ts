import { describe, expect, it } from 'vitest';
import { WORLD_UNITS_PER_CELL } from '../../../shared/protocol';
import { makeToken } from '../../../shared/protocol/test-fixtures';
import {
  buildCollisionGroups,
  calculateTokenScatterOffsets,
  DEFAULT_SCATTER,
  isTokenAligned,
  type ScatterToken,
} from './token-scatter';

const tok = (id: string, x: number, y: number, overrides: Partial<ScatterToken> = {}): ScatterToken =>
  makeToken({ id, name: id, position: { x, y }, ...overrides });

function requireOffset(offsets: ReadonlyMap<string, { x: number; y: number }>, id: string): { x: number; y: number } {
  const offset = offsets.get(id);
  expect(offset).toBeDefined();
  if (!offset) throw new Error(`Missing offset for ${id}`);
  return offset;
}

describe('token-scatter', () => {
  it('returns no offsets when tokens do not overlap', () => {
    const tokens = [tok('a', 0, 0), tok('b', 100, 0), tok('c', 0, 100)];
    const offsets = calculateTokenScatterOffsets(tokens);
    expect(offsets.size).toBe(0);
  });

  it('scatters two Medium tokens on the same tile symmetrically and deterministically', () => {
    const a = tok('a', 200, 300);
    const b = tok('b', 200, 300);

    const offsetsAB = calculateTokenScatterOffsets([a, b]);
    const offsetsBA = calculateTokenScatterOffsets([b, a]);

    const offA = requireOffset(offsetsAB, 'a');
    const offB = requireOffset(offsetsAB, 'b');
    expect(Math.hypot(offA.x, offA.y)).toBeGreaterThan(0);
    expect(offA.x).toBeCloseTo(-offB.x, 5);
    expect(offA.y).toBeCloseTo(-offB.y, 5);

    // Ordem de entrada não altera o resultado (ordenado por id).
    expect(offsetsBA.get('a')).toEqual(offA);
    expect(offsetsBA.get('b')).toEqual(offB);

    // Respeita o teto de deslocamento (`gridSize * scatter * 1.5`).
    const maxLen = WORLD_UNITS_PER_CELL * DEFAULT_SCATTER * 1.5 + 1e-6;
    expect(Math.hypot(offA.x, offA.y)).toBeLessThanOrEqual(maxLen);
    expect(Math.hypot(offB.x, offB.y)).toBeLessThanOrEqual(maxLen);
  });

  it('gives distinct visual positions to 3 and 4 tokens sharing the same tile', () => {
    for (const count of [3, 4]) {
      const tokens = Array.from({ length: count }, (_, i) => tok(`t${i}`, 100, 100));
      const offsets = calculateTokenScatterOffsets(tokens);
      expect(offsets.size).toBe(count);

      for (let i = 0; i < count; i++) {
        for (let j = i + 1; j < count; j++) {
          const oi = requireOffset(offsets, `t${i}`);
          const oj = requireOffset(offsets, `t${j}`);
          expect(Math.hypot(oi.x - oj.x, oi.y - oj.y)).toBeGreaterThan(10);
        }
      }
    }
  });

  it('respects elevation by default and allows ignoring it', () => {
    const ground = tok('ground', 100, 100, { elevation: 0 });
    const flying = tok('flying', 100, 100, { elevation: 20 });

    expect(calculateTokenScatterOffsets([ground, flying]).size).toBe(0);
    expect(calculateTokenScatterOffsets([ground, flying], { ignoreElevation: true }).size).toBe(2);
  });

  it('scatters overlapping tokens of different sizes with area weighting, and respects collideDifferentSizes/samePositionOnly', () => {
    const large = tok('large', 100, 100, { size: 'large' }); // 200x200 covering (100..300, 100..300)
    const medium = tok('medium', 200, 200, { size: 'medium' }); // 100x100 inside bottom-right quadrant

    const offsets = calculateTokenScatterOffsets([large, medium]);
    expect(offsets.size).toBe(2);

    const largeOff = requireOffset(offsets, 'large');
    const mediumOff = requireOffset(offsets, 'medium');
    const largeLen = Math.hypot(largeOff.x, largeOff.y);
    const mediumLen = Math.hypot(mediumOff.x, mediumOff.y);
    // O token menor sofre mais empurrão relativo durante a separação iterativa.
    expect(mediumLen).toBeGreaterThan(0);
    expect(largeLen).toBeGreaterThan(0);

    // Desativar colisão entre tamanhos diferentes impede o espalhamento.
    expect(calculateTokenScatterOffsets([large, medium], { collideDifferentSizes: false }).size).toBe(0);

    // `samePositionOnly` ignora tokens com cantos (x, y) distintos, mesmo sobrepostos.
    expect(calculateTokenScatterOffsets([large, medium], { samePositionOnly: true }).size).toBe(0);

    const mediumSameOrigin = tok('medium-origin', 100, 100, { size: 'medium' });
    expect(calculateTokenScatterOffsets([large, mediumSameOrigin], { samePositionOnly: true }).size).toBe(2);
  });

  it('ignores dead tokens by default and includes them when ignoreDead is false', () => {
    const alive = tok('alive', 100, 100);
    const dead = tok('dead', 100, 100);
    const isDead = (t: ScatterToken) => t.id === 'dead';

    expect(calculateTokenScatterOffsets([alive, dead], { isDead }).size).toBe(0);
    expect(calculateTokenScatterOffsets([alive, dead], { isDead, ignoreDead: false }).size).toBe(2);
  });

  it('ignores misaligned tokens by default while treating half-cell Tiny tokens as aligned', () => {
    const aligned = tok('aligned', 100, 100);
    const offGrid = tok('off', 123, 117);
    expect(isTokenAligned(aligned)).toBe(true);
    expect(isTokenAligned(offGrid)).toBe(false);

    expect(calculateTokenScatterOffsets([aligned, offGrid]).size).toBe(0);
    expect(calculateTokenScatterOffsets([aligned, offGrid], { ignoreMisaligned: false }).size).toBe(2);

    // Tiny encaixa em meias células (50 unidades).
    const tinyA = tok('tiny-a', 50, 50, { size: 'tiny' });
    const tinyB = tok('tiny-b', 50, 50, { size: 'tiny' });
    expect(isTokenAligned(tinyA)).toBe(true);
    expect(calculateTokenScatterOffsets([tinyA, tinyB]).size).toBe(2);
  });

  it('groups transitively overlapping tokens into a single connected component', () => {
    const a = tok('a', 0, 0, { size: 'large' }); // 0..200
    const b = tok('b', 100, 0, { size: 'large' }); // 100..300 (overlaps a and c)
    const c = tok('c', 200, 0, { size: 'large' }); // 200..400 (overlaps b only)

    const groups = buildCollisionGroups([a, b, c]);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.map((t) => t.id)).toEqual(['a', 'b', 'c']);
  });
});
