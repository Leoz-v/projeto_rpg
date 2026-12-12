import { describe, expect, it } from 'vitest';
import { defaultSpellTargets } from './spell-target-defaults';

describe('spell target defaults', () => {
  it('uses only visible targets in targeting order and respects the count', () => {
    expect(defaultSpellTargets(['b', 'missing', 'a', 'b'], ['a', 'b'], 0, 1)).toEqual({ picks: [], selected: ['b'] });
    expect(defaultSpellTargets(['b', 'a'], ['a', 'b'], 0)).toEqual({ picks: [], selected: ['b', 'a'] });
  });
  it('defaults repeated projectiles to a single marked target without inventing another target', () => {
    expect(defaultSpellTargets(['a'], ['a', 'b'], 3)).toEqual({ picks: ['a', 'a', 'a'], selected: ['a'] });
    expect(defaultSpellTargets(['b', 'a'], ['a', 'b'], 3).picks).toEqual(['b', 'a', '']);
    expect(defaultSpellTargets([], ['a'], 2).picks).toEqual(['', '']);
  });
});
