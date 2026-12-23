import type { Rng } from './dice';
import { encounterBudget, type EncounterDifficulty } from './encounters';

/** O que o gerador precisa saber de uma criatura. */
export interface EncounterCandidate { id: string; type: string; cr: number; xp: number }
export interface GeneratedEncounter { creatures: { monsterId: string; count: number }[]; xp: number }

/** SRD 5.2.1, p. 203: mais de duas criaturas por personagem ou de três blocos pesa na mesa. */
export const CREATURES_PER_CHARACTER = 2;
const MAX_BLOCKS = 3;
const ATTEMPTS = 300;

/** O ND mais alto que o gerador usa sem o mestre pedir: o nível médio do grupo (SRD 5.2.1, p. 203). */
export const defaultMaxCr = (levels: readonly number[]): number =>
  Math.max(1, Math.round(levels.reduce((sum, level) => sum + level, 0) / Math.max(1, levels.length)));

/**
 * Sorteia um grupo cujo XP cai na dificuldade pedida (nota 0327): acima do
 * orçamento da dificuldade anterior e sem passar do orçamento dela. Se as
 * criaturas não alcançam a faixa, devolve o mais perto que coube; `undefined`
 * quando nenhuma cabe.
 */
export function generateEncounter(candidates: readonly EncounterCandidate[], levels: readonly number[], difficulty: EncounterDifficulty, rng: Rng, cr: { min?: number | undefined; max?: number | undefined } = {}): GeneratedEncounter | undefined {
  const budgets = encounterBudget(levels);
  const budget = budgets[difficulty];
  const floor = difficulty === 'high' ? budgets.moderate + 1 : difficulty === 'moderate' ? budgets.low + 1 : Math.ceil(budget * 0.6);
  const most = Math.max(1, levels.length * CREATURES_PER_CHARACTER);
  const maxCr = cr.max ?? defaultMaxCr(levels);
  // As criaturas de ND 0 quase não valem XP: só entram se o mestre pedir.
  const pool = candidates.filter((each) => each.xp > 0 && each.xp <= budget && each.cr <= maxCr && (cr.min !== undefined ? each.cr >= cr.min : cr.max === 0 || each.cr > 0));
  if (pool.length === 0) return undefined;
  const pick = <T>(list: readonly T[]): T | undefined => (list.length > 0 ? list[rng.roll(list.length) - 1] : undefined);

  let best: GeneratedEncounter | undefined;
  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    const lead = pick(pool);
    if (!lead) break;
    const group = new Map([[lead.id, { ...lead, count: 1 }]]);
    let xp = lead.xp;
    let count = 1;
    for (let blocks = rng.roll(MAX_BLOCKS); blocks > 1 && count < most; blocks -= 1) {
      const fits = pool.filter((each) => !group.has(each.id) && xp + each.xp <= budget);
      const kin = fits.filter((each) => each.type === lead.type);
      // Três em quatro companheiros são do mesmo tipo: lobos com lobos, gigantes com um cão infernal de vez em quando.
      const friend = pick(kin.length > 0 && (fits.length === kin.length || rng.roll(4) > 1) ? kin : fits);
      if (!friend) break;
      group.set(friend.id, { ...friend, count: 1 });
      xp += friend.xp;
      count += 1;
    }
    while (count < most) {
      const more = pick([...group.values()].filter((each) => xp + each.xp <= budget));
      if (!more) break;
      more.count += 1;
      xp += more.xp;
      count += 1;
    }
    if (!best || xp > best.xp) best = { creatures: [...group.values()].map((each) => ({ monsterId: each.id, count: each.count })), xp };
    if (xp >= floor) return { creatures: [...group.values()].map((each) => ({ monsterId: each.id, count: each.count })), xp };
  }
  return best;
}
