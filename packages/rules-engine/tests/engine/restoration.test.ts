import { describe, expect, it } from 'vitest';
import { drainedHealing, exhaustionAfterCure, mirrorImageDiverts, mirrorImageIgnored, splitHealingProblem } from '../../src/engine/restoration';

describe('healing and restoration (note 0140)', () => {
  it('Mass Heal: one amount per target, up to the total', () => {
    expect(splitHealingProblem(700, [300, 400], 2)).toBeUndefined();
    expect(splitHealingProblem(700, [0, 10], 2)).toBeUndefined();
    expect(splitHealingProblem(700, [400, 400], 2)).toBe('No máximo 700 PV no total (pedidos 800)');
    expect(splitHealingProblem(700, [10], 2)).toBe('Diga quantos PV vão para cada alvo');
    expect(splitHealingProblem(700, undefined, 1)).toBe('Diga quantos PV vão para cada alvo');
    expect(splitHealingProblem(700, [-1], 1)).toBe('Os PV de cada alvo são um inteiro, 0 ou mais');
  });

  it('Vampiric Touch heals half the damage dealt, rounded down; Greater Restoration removes Exhaustion levels', () => {
    expect([0, 1, 7, 10].map(drainedHealing)).toEqual([0, 0, 3, 5]);
    expect(exhaustionAfterCure(2, 1)).toBe(1);
    expect(exhaustionAfterCure(0, 1)).toBe(0);
  });
});

describe('spell defenses (note 0141)', () => {
  it('Mirror Image: any d6 at 3 or more diverts the hit; blinded, blindsight or truesight ignore it', () => {
    expect(mirrorImageDiverts([1, 2, 2], 3)).toBe(false);
    expect(mirrorImageDiverts([1, 3], 3)).toBe(true);
    expect(mirrorImageIgnored({ blinded: true, senses: [] })).toBe(true);
    expect(mirrorImageIgnored({ blinded: false, senses: ['darkvision'] })).toBe(false);
    expect(mirrorImageIgnored({ blinded: false, senses: ['truesight'] })).toBe(true);
  });
});
