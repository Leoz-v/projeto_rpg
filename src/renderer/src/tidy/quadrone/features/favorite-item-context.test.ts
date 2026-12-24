import { describe, expect, it } from 'vitest';
import type { WeaponAttack } from '../host-api';
import { canEquip, favoriteCharges, favoriteWeaponAttack } from './favorite-item-context';

describe('favorite item context', () => {
  it('displays only valid live charge pools, including depleted pools', () => {
    expect(favoriteCharges({ available: 0, max: 3, spells: [] })).toEqual({ available: 0, max: 3 });
    expect(favoriteCharges({ available: 2, max: 3 })).toEqual({ available: 2, max: 3 });
    for (const value of [undefined, null, {}, { available: 4, max: 3 }, { available: -1, max: 3 },
      { available: 0, max: 0 }, { available: '2', max: 3 }, { available: 1.5, max: 3 }]) {
      expect(favoriteCharges(value)).toBeUndefined();
    }
  });
  it('shares the inventory equipment eligibility', () => {
    expect(canEquip({ kind: 'armor' })).toBe(true);
    expect(canEquip({ kind: 'weapon' })).toBe(true);
    expect(canEquip({ kind: 'magic_item' })).toBe(true);
    expect(canEquip({ kind: 'gear' })).toBe(false);
    expect(canEquip({ kind: 'gear', activities: [{ id: 'kit', quantity: 1, activation: 'equipped' }] })).toBe(true);
    expect(canEquip({ kind: 'tool' })).toBe(false);
    expect(canEquip({})).toBe(false);
  });
  it('matches only one derived attack by the live instance identity', () => {
    const attack = { instanceId: 'sword' } as WeaponAttack;
    const other = { instanceId: 'other' } as WeaponAttack;
    const item = { instanceId: 'sword', kind: 'weapon' as const };
    expect(favoriteWeaponAttack(item, [other, attack])).toBe(attack);
    expect(favoriteWeaponAttack({ ...item, kind: 'magic_item' }, [attack])).toBe(attack);
    expect(favoriteWeaponAttack(item, [other])).toBeUndefined();
    expect(favoriteWeaponAttack(item, [attack, attack])).toBeUndefined();
    expect(favoriteWeaponAttack({ ...item, kind: 'gear' }, [attack])).toBeUndefined();
  });
});
