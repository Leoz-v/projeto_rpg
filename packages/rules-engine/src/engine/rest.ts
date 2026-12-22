/**
 * Descansos e Dados de Vida (SRD 5.2.1, Rules Glossary, "Short Rest" e
 * "Long Rest"; nota 0050). O estado (quem descansa, os dados gastos) fica na
 * mesa; aqui só as regras.
 */

/** Dados de Vida gastos, pelo tamanho do dado ("10" → quantos d10 foram gastos). */
export type HitDiceSpent = Readonly<Record<string, number>>;
export const MAX_NPC_HIT_DICE = 200;
export type NpcHitDie = 4 | 6 | 8 | 10 | 12 | 20;

/** O bloco declara os Dados de Vida na fórmula de PV, não no ND.
 * Fórmulas compostas ou fixas não permitem inferir uma reserva. */
export function npcHitDice(formula: string, spent = 0): { die: NpcHitDie; count: number; available: number } | undefined {
  const match = /^(\d+)d(4|6|8|10|12|20)(?:[+-]\d+)?$/.exec(formula.trim());
  if (!match) return undefined;
  const count = Number(match[1]);
  if (!Number.isSafeInteger(count) || count < 1 || count > MAX_NPC_HIT_DICE) return undefined;
  const die = Number(match[2]) as NpcHitDie;
  return { die, count, available: Math.max(0, count - spent) };
}

/** Quantos dados de cada tamanho ainda podem ser gastos (a ficha diz o total; gastos a mais, depois de desfazer um nível, contam como 0). */
export function availableHitDice(hitDice: readonly { die: number; count: number }[], spent: HitDiceSpent): { die: number; available: number; count: number }[] {
  return hitDice.map(({ die, count }) => ({ die, count, available: Math.max(0, count - (spent[String(die)] ?? 0)) }));
}

/** PV de um Dado de Vida gasto: o valor rolado mais o modificador de Constituição, no mínimo 1. */
export function hitDieHealing(roll: number, conModifier: number, double = false): number {
  // O dobro dos PV recuperados (Periapt of Wound Closure; nota 0116).
  return Math.max(1, roll + conModifier) * (double ? 2 : 1);
}

/** O descanso longo reduz a Exaustão em 1. */
export function exhaustionAfterLongRest(level: number, locked = 0): number {
  // Os níveis presos a uma causa que não acabou (desidratação, desnutrição, sufocamento; nota 0132) ficam.
  return Math.max(Math.min(level, locked), level - 1, 0);
}

/** Para começar um descanso, curto ou longo, é preciso ter pelo menos 1 PV. */
export const MIN_HP_TO_REST = 1;
