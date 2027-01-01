import { z } from 'zod';
import { MAX_FORMULA_DICE, MAX_FORMULA_LENGTH } from './constants';

export const MAX_CUSTOM_DICE_TERMS = 16;
export const CUSTOM_DIE_SIDES = [4, 6, 8, 10, 12, 20] as const;
export const CustomDieDenominationSchema = z.string().regex(/^[abeg-z]$/u, 'Use uma letra de a a z, exceto c, d e f.');
export const CustomDieScoreSchema = z.int().min(-1000).max(1000);
const CustomDiceValuesSchema = z.array(CustomDieScoreSchema).max(20)
  .refine(values => CUSTOM_DIE_SIDES.some(sides => sides === values.length), 'Use 4, 6, 8, 10, 12 ou 20 faces.');
export const CustomDiceTermSchema = z.strictObject({
  denomination: CustomDieDenominationSchema,
  label: z.string().trim().min(1).max(40),
  values: CustomDiceValuesSchema,
});
export const CustomDiceTermsSchema = z.array(CustomDiceTermSchema).max(MAX_CUSTOM_DICE_TERMS)
  .refine(terms => new Set(terms.map(term => term.denomination)).size === terms.length);
export type CustomDiceTerm = z.infer<typeof CustomDiceTermSchema>;

export const CustomRollFaceSchema = z.strictObject({
  denomination: CustomDieDenominationSchema,
  score: CustomDieScoreSchema,
  effectiveScore: CustomDieScoreSchema.optional(),
  // Optional so rolls saved before face artwork support still open.
  values: CustomDiceValuesSchema.optional(),
});
export type CustomRollFace = z.infer<typeof CustomRollFaceSchema>;

const WORLD_DESIGN = '\\[die:world:[a-z][a-z0-9_]{0,23}\\]';
// Qualquer dado de 1 a 100 lados (nota 0401); um visual da campanha só existe para os que têm forma 3D.
const dicePart = (includeStyle: boolean) => '(?:\\d+d(?:'
  + (includeStyle ? '(?:3|4|6|8|10|12|20|100)' + WORLD_DESIGN + '|' : '') + '100|[1-9]\\d?|[abeg-z])|\\d+)';

function diceFormulaSchema(includeStyle: boolean) {
  const part = dicePart(includeStyle);
  const pattern = new RegExp('^' + part + '(?:[+-]' + part + ')*$', 'u');
  return z.string().max(MAX_FORMULA_LENGTH).refine(formula => {
    if (!pattern.test(formula)) return false;
    let dice = 0;
    for (const part of chatDiceParts(formula)) {
      if ('flat' in part) {
        if (Math.abs(part.flat) > 1_000_000_000) return false;
      } else {
        dice += part.count;
        if (dice > MAX_FORMULA_DICE) return false;
      }
    }
    return true;
  }, 'Fórmula inválida ou longa demais.');
}

// Style tags belong to explicit chat commands, not to rules or inline recipes.
export const ChatDiceFormulaSchema = diceFormulaSchema(false);
export const StyledChatDiceFormulaSchema = diceFormulaSchema(true);

type ChatDicePart = { sign: number; count: number; denomination: string; worldDesign?: string } | { flat: number };

/** Callers pass a validated formula. The same parts drive Host math and chat display. */
export function* chatDiceParts(formula: string): Generator<ChatDicePart> {
  for (const [, operator, count, denomination, worldDesign, flat] of formula.matchAll(/([+-]?)(?:(\d+)d(\d+|[abeg-z])(?:\[die:world:([a-z][a-z0-9_]{0,23})\])?|(\d+))/gu)) {
    const sign = operator === '-' ? -1 : 1;
    if (flat !== undefined) yield { flat: sign * Number(flat) };
    else if (denomination !== undefined) yield { sign, count: Number(count), denomination, ...(worldDesign ? { worldDesign } : {}) };
  }
}
