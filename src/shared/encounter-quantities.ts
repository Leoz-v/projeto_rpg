import { DiceSchema } from 'rules-engine/schemas';

/** Exact bounds for numeric dice expressions, without actually consuming randomness. */
export function encounterQuantityBounds(raw: string): { formula: string; min: number; max: number } | undefined {
  const formula = raw.replace(/\s+/gu, '').toLowerCase().replace(/(^|[+-])d/gu, (_match, sign: string) => sign + '1d');
  if (formula.length > 100 || !DiceSchema.safeParse(formula).success) return undefined;
  let min = 0, max = 0, dice = 0;
  for (const [, sign, count, sides, flat] of formula.matchAll(/([+-]?)(?:(\d+)d(\d+)|(\d+))/gu)) {
    const n = Number(count ?? 0), value = Number(flat ?? 0), faces = Number(sides ?? 0);
    if (n > 50 || value > 100 || (sides !== undefined && n < 1)) return undefined;
    dice += n;
    const low = sides === undefined ? value : n;
    const high = sides === undefined ? value : n * faces;
    min += sign === '-' ? -high : low;
    max += sign === '-' ? -low : high;
  }
  return dice > 0 && dice <= 50 && min >= 0 && max >= 1 && max <= 50 ? { formula, min, max } : undefined;
}
