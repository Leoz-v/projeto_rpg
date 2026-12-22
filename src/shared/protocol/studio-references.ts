import { z } from 'zod';
import { UuidSchema, Sha256Schema, NameSchema } from './common';
import { JournalDraftSchema, MAX_JOURNAL_ENTRIES, VisibilitySchema } from './state';

/** Fórmula numérica limitada; não aceita expressões Foundry, dados customizados ou scripts. */
export const StudioTableFormulaSchema = z.string().max(80).regex(/^\d+d\d+(?:[+-](?:\d+d\d+|\d+))*$/).refine(formula => {
  let count = 0, bound = 0;
  for (const part of formula.matchAll(/(\d+)d(\d+)|(\d+)/g)) {
    const n = Number(part[1] ?? 0), sides = Number(part[2] ?? 0), flat = Number(part[3] ?? 0);
    if (part[1] !== undefined && (n < 1 || sides < 1 || sides > 10000)) return false;
    count += n; bound += n * sides + flat;
  }
  return count <= 100 && bound <= 1_000_000;
}, 'Fórmula de tabela fora dos limites.');

const Range = z.tuple([z.int().min(-1_000_000).max(1_000_000), z.int().min(-1_000_000).max(1_000_000)]).refine(([min, max]) => min <= max);
const Row = z.strictObject({ range: Range, text: z.string().min(1).max(2000) });
export const StudioRollTableSchema = z.strictObject({
  name: z.string().min(1).max(100),
  formula: StudioTableFormulaSchema,
  rows: z.array(Row).min(1).max(200),
}).superRefine(({ rows }, ctx) => {
  const sorted = [...rows].sort((a,b) => a.range[0] - b.range[0]);
  if (sorted.some((row,i) => i > 0 && row.range[0] <= (sorted[i-1]?.range[1] ?? -Infinity))) {
    ctx.addIssue({code:'custom', message:'Intervalos de tabela sobrepostos.'});
  }
});
export type StudioRollTable = z.infer<typeof StudioRollTableSchema>;
export const StudioReferenceTargetSchema = z.discriminatedUnion('kind', [
  z.strictObject({kind:z.literal('character'), id:UuidSchema}),
  z.strictObject({kind:z.literal('npc'), id:UuidSchema}),
]);
export const StudioReferenceIntentDataSchema = z.discriminatedUnion('action', [
  z.strictObject({action:z.literal('journal'), target:StudioReferenceTargetSchema, entries:z.array(JournalDraftSchema).min(1).max(MAX_JOURNAL_ENTRIES)}),
  z.strictObject({action:z.literal('table'), table:StudioRollTableSchema, visibility:VisibilitySchema}),
  z.strictObject({action:z.literal('actor'), name:NameSchema, portrait:Sha256Schema.optional(), ownerId:UuidSchema.optional(), notes:z.array(JournalDraftSchema).max(MAX_JOURNAL_ENTRIES)}),
]);
export type StudioReferenceIntentData = z.infer<typeof StudioReferenceIntentDataSchema>;
