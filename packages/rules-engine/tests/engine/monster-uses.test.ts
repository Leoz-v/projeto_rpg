import { describe, expect, it } from 'vitest';
import { availableMonsterUses, monsterUsesAtTurnStart, monsterUsesAfterRest, monsterUseMax, pendingRecharges, withMonsterUse } from '../../src/engine/monster-uses';

const daily = { id: 'legendary_resistance', name: 'Legendary Resistance', limit: { per: 'day', count: 3, lairCount: 4 } };
const breath = { id: 'fire_breath', name: 'Fire Breath', limit: { recharge: 5 } };

describe('monster limited uses', () => {
  it('counts the uses per day, with one more in the lair', () => {
    expect(monsterUseMax(daily.limit, false)).toBe(3);
    expect(monsterUseMax(daily.limit, true)).toBe(4);
    expect(availableMonsterUses(daily, { spent: { legendary_resistance: 2 }, lair: false })).toBe(1);
    // Gastou 4 no covil e saiu: nunca negativo.
    expect(availableMonsterUses(daily, { spent: { legendary_resistance: 4 }, lair: false })).toBe(0);
  });

  it('a recharge action has one use and only a spent one is pending', () => {
    expect(availableMonsterUses(breath, { spent: {}, lair: false })).toBe(1);
    expect(pendingRecharges([daily, breath, { id: 'bite', name: 'Bite' }], { legendary_resistance: 1 })).toEqual([]);
    expect(pendingRecharges([daily, breath], { fire_breath: 1 })).toEqual([{ id: 'fire_breath', name: 'Fire Breath', min: 5 }]);
  });

  it('legendary actions and once-per-turn actions come back at the start of the turn, nothing else', () => {
    const features = [daily, breath, { id: 'legendary_actions', name: 'L', limit: { per: 'round', count: 3 } }, { id: 'banish', name: 'Banish', limit: { per: 'turn', count: 1 } }];
    expect(monsterUsesAtTurnStart(features, { legendary_resistance: 2, fire_breath: 1, legendary_actions: 3, banish: 1 })).toEqual({ legendary_resistance: 2, fire_breath: 1 });
  });

  it('recovers only the declared limits after a short or long rest', () => {
    const features = [
      daily, breath,
      { id: 'short', name: 'Short', limit: { per: 'short_rest', count: 1 } },
      { id: 'long', name: 'Long', limit: { per: 'long_rest', count: 1 } },
      { id: 'round', name: 'Round', limit: { per: 'round', count: 2 } },
      { id: 'turn', name: 'Turn', limit: { per: 'turn', count: 1 } },
    ];
    const spent = { legendary_resistance: 2, fire_breath: 1, short: 1, long: 1, round: 2, turn: 1, other_form: 1 };
    expect(monsterUsesAfterRest(features, spent, 'short')).toEqual({ legendary_resistance: 2, long: 1, other_form: 1 });
    expect(monsterUsesAfterRest(features, spent, 'long')).toEqual({ other_form: 1 });
    expect(spent.fire_breath).toBe(1);
  });

  it('keeps only what is spent in the record', () => {
    expect(withMonsterUse({}, 'a', 1)).toEqual({ a: 1 });
    expect(withMonsterUse({ a: 1, b: 2 }, 'a', -1)).toEqual({ b: 2 });
    expect(withMonsterUse({}, 'a', -1)).toEqual({});
  });
});
