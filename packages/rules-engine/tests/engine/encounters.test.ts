import { describe, expect, it } from 'vitest';
import { encounterBudget, encounterDifficulty } from '../../src/engine';

/** O orçamento de XP dos encontros (SRD 5.2.1, p. 202; nota 0129), com os exemplos do texto. */
describe('encounters (note 0129)', () => {
  it('the budget sums the row of each character level', () => {
    // Exemplo 1: quatro personagens de nível 1, baixa: 50 x 4 = 200.
    expect(encounterBudget([1, 1, 1, 1]).low).toBe(200);
    // Exemplo 2: cinco de nível 3, moderada: 225 x 5 = 1.125.
    expect(encounterBudget([3, 3, 3, 3, 3]).moderate).toBe(1125);
    // Níveis diferentes: cada um pela própria linha.
    expect(encounterBudget([5, 4])).toEqual({ low: 750, moderate: 1125, high: 1600 });
    expect(encounterBudget([20])).toEqual({ low: 6400, moderate: 13200, high: 22000 });
  });

  it('the difficulty of an encounter by its XP', () => {
    const party = [1, 1, 1, 1];
    expect(encounterDifficulty(party, 0)).toBe('none');
    // 1 Bugbear Warrior (200 XP): baixa.
    expect(encounterDifficulty(party, 200)).toBe('low');
    expect(encounterDifficulty(party, 300)).toBe('moderate');
    expect(encounterDifficulty(party, 400)).toBe('high');
    expect(encounterDifficulty(party, 401)).toBe('beyond');
    expect(encounterDifficulty([], 100)).toBe('none');
  });
});
