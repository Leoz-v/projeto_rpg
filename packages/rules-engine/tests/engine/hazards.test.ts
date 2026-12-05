import { describe, expect, it } from 'vitest';
import { clampExhaustionCauses, exhaustionAfterLongRest, fallDice, hazardDc, lockedExhaustion, loadSrdCompendium } from '../../src';

/** Perigos, ambiente e medo (nota 0132). */

describe('hazards (note 0132)', () => {
  const hazards = loadSrdCompendium().hazards;

  it('imports the glossary hazards, the environment, fear and mental stress', () => {
    expect(hazards).toHaveLength(21);
    expect(new Set(hazards.map((h) => h.group))).toEqual(new Set(['hazard', 'need', 'environment', 'fear', 'mental_stress']));
    expect(hazards.find((h) => h.id === 'extreme_heat')?.apply).toMatchObject({ kind: 'save', ability: 'con', dc: 5, dcStep: 1, armorDisadvantage: true, autoSucceedResistant: 'fire' });
    expect(hazards.find((h) => h.id === 'mental_stress_dc_20')?.apply).toMatchObject({ dc: 20, damage: [{ dice: '9d6', type: 'psychic' }] });
  });

  it('falls deal 1d6 per 10 feet, up to 20d6', () => {
    expect(fallDice(5)).toBeUndefined();
    expect(fallDice(35)).toBe('3d6');
    expect(fallDice(500)).toBe('20d6');
  });

  it('the extreme heat DC grows by the hour', () => {
    const heat = hazards.find((h) => h.id === 'extreme_heat')?.apply;
    if (heat?.kind !== 'save') throw new Error('sem calor');
    expect([1, 2, 5].map((h) => hazardDc(heat, h))).toEqual([5, 6, 9]);
  });

  it('a long rest keeps the Exhaustion locked to a cause', () => {
    expect(exhaustionAfterLongRest(3)).toBe(2);
    expect(exhaustionAfterLongRest(3, lockedExhaustion({ dehydration: 2 }))).toBe(2);
    expect(exhaustionAfterLongRest(2, lockedExhaustion({ dehydration: 2 }))).toBe(2);
    expect(exhaustionAfterLongRest(2, lockedExhaustion({ dehydration: 1, malnutrition: 1 }))).toBe(2);
    expect(clampExhaustionCauses({ dehydration: 2, suffocation: 1 }, 2)).toEqual({ suffocation: 1, dehydration: 1 });
    expect(clampExhaustionCauses({ dehydration: 2 }, 0)).toBeUndefined();
  });
});
