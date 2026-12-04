import { EncounterBudgetSchema } from '../schemas/encounter';
import table from '../srd/data/encounters.json';

/**
 * Encontros de combate (SRD 5.2.1, p. 202; nota 0129): o orçamento de XP do
 * grupo em cada dificuldade (a soma do XP por personagem, pelo nível de cada
 * um) e a dificuldade de um encontro pelo XP dos monstros.
 */

const BUDGET = EncounterBudgetSchema.parse(table).xpBudget;

export type EncounterDifficulty = 'low' | 'moderate' | 'high';

/** O orçamento do grupo: soma, para cada personagem, o XP da linha do nível dele (1 a 20). */
export function encounterBudget(levels: readonly number[]): Record<EncounterDifficulty, number> {
  const sum = { low: 0, moderate: 0, high: 0 };
  for (const level of levels) {
    const row = BUDGET[Math.min(20, Math.max(1, Math.trunc(level))) - 1];
    if (!row) continue;
    sum.low += row.low;
    sum.moderate += row.moderate;
    sum.high += row.high;
  }
  return sum;
}

/**
 * Onde o XP do encontro cai: até o orçamento baixo, `low`; até o moderado,
 * `moderate`; até o alto, `high`; acima, `beyond`. Sem monstros ou sem grupo, `none`.
 */
export function encounterDifficulty(levels: readonly number[], xp: number): EncounterDifficulty | 'beyond' | 'none' {
  if (xp <= 0 || levels.length === 0) return 'none';
  const budget = encounterBudget(levels);
  if (xp <= budget.low) return 'low';
  if (xp <= budget.moderate) return 'moderate';
  if (xp <= budget.high) return 'high';
  return 'beyond';
}
