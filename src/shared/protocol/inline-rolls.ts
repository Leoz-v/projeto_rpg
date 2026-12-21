import { z } from 'zod';
import { IdSchema } from 'rules-engine/schemas';
import { InstanceIdSchema, UuidSchema } from './common';
import { chatDiceParts, ChatDiceFormulaSchema } from './custom-dice';

export const InlineRollSourceSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('spell'), spellId: IdSchema }),
  z.strictObject({ kind: z.literal('inventory'), instanceId: InstanceIdSchema, itemId: IdSchema }),
  z.strictObject({ kind: z.literal('feature'), featureId: IdSchema, sourceId: IdSchema.optional(), sourceKind: z.string().min(1).max(32) }),
]);
export type InlineRollSource = z.infer<typeof InlineRollSourceSchema>;

export const InlineRollRequestSchema = z.strictObject({
  characterId: UuidSchema,
  source: InlineRollSourceSchema,
  marker: z.string().min(1).max(240),
});

export interface InlineDescriptionRoll {
  offset: number;
  marker: string;
  formula: string;
  label: string;
  visibility: 'public' | 'gm';
}

/** Only explicit, bounded roll actions. This does not evaluate HTML, commands or document data. */
export function inlineRolls(text: string): InlineDescriptionRoll[] {
  const result: InlineDescriptionRoll[] = [];
  for (const match of text.matchAll(/(?<![\\\x5b])\[\[\/(roll|gmroll|r|gr)[ \t]+([^\x5b\]\r\n]{1,120})\]\](?:\{([^{}\r\n]{1,100})\})?(?![\]{])/gu)) {
    const [marker, command, body, title] = match;
    if (body === undefined) continue;
    const formula = body.trim().toLowerCase().replace(/[ \t]*([+-])[ \t]*/gu, '$1');
    if (!ChatDiceFormulaSchema.safeParse(formula).success
      || ![...chatDiceParts(formula)].some(part => 'count' in part && part.count > 0)) continue;
    result.push({ offset: match.index, marker, formula, label: title?.trim() || formula,
      visibility: command === 'gr' || command === 'gmroll' ? 'gm' : 'public' });
  }
  return result;
}
