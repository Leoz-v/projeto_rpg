import { describe, expect, it } from 'vitest';
import {
  activeHomebrewRuleCount,
  DEFAULT_HOMEBREW_RULES,
  HomebrewRulesSchema,
  resolveHomebrewRules,
} from '../../src/schemas/homebrew-rules';
import { loadSrdCompendium } from '../../src/srd';
import { rollActionDamage } from '../../src/engine/attack';
import { type Rng } from '../../src/engine/dice';
import {
  criticalDamageBonus,
  filterSpellMaterials,
  flankingOutcome,
  footprintsOnOppositeSides,
  healingPotionInfo,
  healingPotionMaximized,
  isFlankedByPair,
  rollCriticalDice,
  shouldApplyZeroHpExhaustion,
} from '../../src/engine/homebrew-rules';
import { itemUse } from '../../src/engine/item-use';

const fixedRng = (values: readonly number[]): Rng => {
  let i = 0;
  return {
    roll: (sides) => {
      const next = values[i++];
      if (next === undefined) throw new Error(`RNG esgotado para d${sides}`);
      return next;
    },
  };
};

describe('HomebrewRulesSchema', () => {
  it('defaults to official SRD 5.2.1 rules', () => {
    const parsed = HomebrewRulesSchema.parse({});
    expect(parsed).toEqual(DEFAULT_HOMEBREW_RULES);
    expect(activeHomebrewRuleCount(parsed)).toBe(0);
    expect(resolveHomebrewRules(undefined)).toEqual(DEFAULT_HOMEBREW_RULES);
  });

  it('counts active non-SRD homebrew rules accurately', () => {
    const rules = resolveHomebrewRules({
      criticalHit: 'max_plus_roll',
      zeroHpExhaustion: 'combat_only',
      spellMaterials: 'priced_only',
      healingPotions: 'bonus_roll_action_max',
      flanking: 'bonus_2',
    });
    expect(activeHomebrewRuleCount(rules)).toBe(5);
  });
});

describe('critical hit damage rules', () => {
  it('supports SRD doubled dice', () => {
    const rolled = rollCriticalDice('2d6+3', 'srd', fixedRng([2, 5, 4, 1]));
    expect(rolled.dice).toBe('4d6+3');
    expect(rolled.rolls.map((r) => r.value)).toEqual([2, 5, 4, 1]);
    expect(rolled.total).toBe(15);
  });

  it('supports max_plus_roll (Perkins / crunchy crit) with fixed max dice + normal roll', () => {
    const rolled = rollCriticalDice('2d6+3', 'max_plus_roll', fixedRng([2, 5]));
    expect(rolled.dice).toBe('2d6+2d6+3');
    expect(rolled.rolls).toEqual([
      { sides: 6, value: 6, fixed: true },
      { sides: 6, value: 6, fixed: true },
      { sides: 6, value: 2 },
      { sides: 6, value: 5 },
    ]);
    expect(rolled.total).toBe(12 + 7 + 3);
  });

  it('supports double_rolled_dice (doubles only the rolled dice sum, not flat modifiers)', () => {
    const rolled = rollCriticalDice('2d6+3', 'double_rolled_dice', fixedRng([2, 5]));
    expect(rolled.dice).toBe('2d6+3');
    expect(rolled.rolls.map((r) => r.value)).toEqual([2, 5]);
    expect(rolled.total).toBe(7 * 2 + 3);
  });

  it('supports double_total (doubles the entire expression and flat weapon bonus)', () => {
    const rolled = rollCriticalDice('2d6+3', 'double_total', fixedRng([2, 5]));
    expect(rolled.dice).toBe('2d6+3');
    expect(rolled.total).toBe((7 + 3) * 2);
    expect(criticalDamageBonus(4, true, 'double_total')).toBe(8);
    expect(criticalDamageBonus(4, true, 'max_plus_roll')).toBe(4);
    expect(criticalDamageBonus(4, false, 'double_total')).toBe(4);
  });

  it('supports max_all (all doubled dice maximized and fixed)', () => {
    const rolled = rollCriticalDice('2d6+3', 'max_all', fixedRng([]));
    expect(rolled.dice).toBe('4d6+3');
    expect(rolled.rolls.every((r) => r.value === 6 && r.fixed === true)).toBe(true);
    expect(rolled.total).toBe(24 + 3);
  });

  it('rollActionDamage delegates to the selected critical hit rule', () => {
    const groups = rollActionDamage([{ dice: '1d8+2', type: 'slashing' }], true, fixedRng([3]), 'max_plus_roll');
    expect(groups).toHaveLength(1);
    expect(groups[0]?.total).toBe(8 + 3 + 2);
  });
});

describe('zero HP exhaustion (anti-yo-yo)', () => {
  it('applies according to mode and combat state', () => {
    expect(shouldApplyZeroHpExhaustion('off', true)).toBe(false);
    expect(shouldApplyZeroHpExhaustion('always', false)).toBe(true);
    expect(shouldApplyZeroHpExhaustion('always', true)).toBe(true);
    expect(shouldApplyZeroHpExhaustion('combat_only', false)).toBe(false);
    expect(shouldApplyZeroHpExhaustion('combat_only', true)).toBe(true);
  });
});

describe('spell material component rules', () => {
  const reqs = [
    { itemId: 'bat_guano', quantity: 1, costGp: 0, consumed: false },
    { itemId: 'pearl', quantity: 1, costGp: 100, consumed: false },
    { itemId: 'diamond', quantity: 1, costGp: 300, consumed: true },
  ];

  it('handles srd, subtle, priced_only, priced_consumed_only, and none', () => {
    expect(filterSpellMaterials(reqs, 'srd').map((r) => r.itemId)).toEqual(['bat_guano', 'pearl', 'diamond']);
    expect(filterSpellMaterials(reqs, 'srd', { subtle: true }).map((r) => r.itemId)).toEqual(['pearl', 'diamond']);
    expect(filterSpellMaterials(reqs, 'priced_only').map((r) => r.itemId)).toEqual(['pearl', 'diamond']);
    expect(filterSpellMaterials(reqs, 'priced_consumed_only').map((r) => r.itemId)).toEqual(['diamond']);
    expect(filterSpellMaterials(reqs, 'none')).toEqual([]);
  });
});

describe('healing potion rules', () => {
  it('detects SRD Potion of Healing variants and computes max healing', () => {
    const srd = loadSrdCompendium();
    const potion = srd.items.find((i) => i.id === 'potion_of_healing');
    if (!potion) throw new Error('missing potion_of_healing');
    expect(healingPotionInfo(potion, itemUse(potion, 'healing'))).toEqual({ dice: '2d4+2', max: 10 });
    expect(healingPotionInfo(potion, itemUse(potion, 'greater'))).toEqual({ dice: '4d4+4', max: 20 });
    expect(healingPotionInfo(potion, itemUse(potion, 'superior'))).toEqual({ dice: '8d4+8', max: 40 });
    expect(healingPotionInfo(potion, itemUse(potion, 'supreme'))).toEqual({ dice: '10d4+20', max: 60 });
  });

  it('maximizes healing only when configured', () => {
    expect(healingPotionMaximized('srd', 'action')).toBe(false);
    expect(healingPotionMaximized('bonus_roll_action_max', 'bonus')).toBe(false);
    expect(healingPotionMaximized('bonus_roll_action_max', undefined)).toBe(false);
    expect(healingPotionMaximized('bonus_roll_action_max', 'action')).toBe(true);
    expect(healingPotionMaximized('always_max', 'bonus')).toBe(true);
    expect(healingPotionMaximized('always_max', undefined)).toBe(true);
  });
});

describe('flanking geometry and rules', () => {
  it('detects opposite sides and opposite corners for Medium targets', () => {
    const target = { x: 2, y: 2, size: 'medium' as const };
    // West & East
    expect(footprintsOnOppositeSides({ x: 1, y: 2, size: 'medium' }, { x: 3, y: 2, size: 'medium' }, target)).toBe(true);
    // North & South
    expect(footprintsOnOppositeSides({ x: 2, y: 1, size: 'medium' }, { x: 2, y: 3, size: 'medium' }, target)).toBe(true);
    // NW & SE corners
    expect(footprintsOnOppositeSides({ x: 1, y: 1, size: 'medium' }, { x: 3, y: 3, size: 'medium' }, target)).toBe(true);
    // NE & SW corners
    expect(footprintsOnOppositeSides({ x: 3, y: 1, size: 'medium' }, { x: 1, y: 3, size: 'medium' }, target)).toBe(true);
    // Adjacent sides (West & North) -> NOT flanking
    expect(footprintsOnOppositeSides({ x: 1, y: 2, size: 'medium' }, { x: 2, y: 1, size: 'medium' }, target)).toBe(false);
    // NW & East (line enters Top and exits Right) -> NOT opposite sides
    expect(footprintsOnOppositeSides({ x: 1, y: 1, size: 'medium' }, { x: 3, y: 2, size: 'medium' }, target)).toBe(false);
  });

  it('detects opposite sides for Large targets', () => {
    const large = { x: 2, y: 2, size: 'large' as const }; // [2,4] x [2,4]
    // West top (1,2) & East bottom (4,3) -> crosses left to right
    expect(isFlankedByPair({ x: 1, y: 2, size: 'medium' }, { x: 4, y: 3, size: 'medium' }, large, true)).toBe(true);
    // NW corner (1,1) & SE corner (4,4) -> opposite corners
    expect(isFlankedByPair({ x: 1, y: 1, size: 'medium' }, { x: 4, y: 4, size: 'medium' }, large, true)).toBe(true);
    // Same side (1,2) & (1,3) -> NOT flanking
    expect(isFlankedByPair({ x: 1, y: 2, size: 'medium' }, { x: 1, y: 3, size: 'medium' }, large, true)).toBe(false);
    // Relaxed mode (any adjacent ally) -> flanking!
    expect(isFlankedByPair({ x: 1, y: 2, size: 'medium' }, { x: 1, y: 3, size: 'medium' }, large, false)).toBe(true);
    // Ally too far away (10 ft) -> NOT flanking even in relaxed mode
    expect(isFlankedByPair({ x: 1, y: 2, size: 'medium' }, { x: 5, y: 2, size: 'medium' }, large, false)).toBe(false);
  });

  it('maps flanking modes to advantage or attack bonus', () => {
    expect(flankingOutcome('off')).toEqual({});
    expect(flankingOutcome('advantage')).toEqual({ advantage: true });
    expect(flankingOutcome('bonus_2')).toEqual({ bonus: 2 });
    expect(flankingOutcome('bonus_1')).toEqual({ bonus: 1 });
  });
});
