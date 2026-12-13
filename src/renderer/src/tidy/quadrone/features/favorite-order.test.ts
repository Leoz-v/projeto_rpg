import { describe, expect, it } from 'vitest';
import { moveFavorite, sameFavoriteOrder, favoriteOrderNeighbor, canReorderFavorites } from './favorite-order';

import { rowDropPosition } from './list-reorder';

describe('scoped favorite ordering', () => {
  it('moves relative to an exact target without deleting stale identities', () => {
    const original = new Set(['item:a', 'missing', 'skill:b', 'slot:c']);
    expect([...moveFavorite(original, 'slot:c', 'item:a', 'before')]).toEqual(['slot:c', 'item:a', 'missing', 'skill:b']);
    expect([...moveFavorite(original, 'item:a', 'skill:b', 'after')]).toEqual(['missing', 'skill:b', 'item:a', 'slot:c']);
    expect([...original]).toEqual(['item:a', 'missing', 'skill:b', 'slot:c']);
  });
  it('rejects missing identities, self moves and no-op ordering', () => {
    const original = new Set(['a', 'b']);
    expect(moveFavorite(original, 'x', 'b', 'before')).toBe(original);
    expect(moveFavorite(original, 'a', 'x', 'after')).toBe(original);
    expect(moveFavorite(original, 'a', 'a', 'after')).toBe(original);
    expect(moveFavorite(original, 'a', 'b', 'before')).toBe(original);
    expect(moveFavorite(original, 'b', 'a', 'after')).toBe(original);
  });
  it('uses the hovered half', () => {
    expect(rowDropPosition(10, 0, 40)).toBe('before');
    expect(rowDropPosition(20, 0, 40)).toBe('after');
  });
});

describe('favorite and pin reorder snapshots',()=>{
  it('requires both live visible identities and excludes duplicate targets',()=>{
    const all=new Set(['a','hidden','b','c']);
    expect(canReorderFavorites(all,['a','b'],'a','b')).toBe(true);
    expect(canReorderFavorites(all,['a','b'],'a','hidden')).toBe(false);
    expect(canReorderFavorites(all,['a','b','b'],'a','b')).toBe(false);
    expect(canReorderFavorites(all,['a','b'],'a','a')).toBe(false);
  });
  it('detects changed order or filters, and finds current visible neighbors',()=>{
    expect(sameFavoriteOrder(['a','b'],['b','a'])).toBe(false);
    expect(sameFavoriteOrder(['a','b'],['a'])).toBe(false);
    expect(sameFavoriteOrder(['a','b'],['a','b'])).toBe(true);
    expect(favoriteOrderNeighbor(['a','c'],'a',1)).toBe('c');
    expect(favoriteOrderNeighbor(['a','c'],'hidden',1)).toBeUndefined();
  });
});
