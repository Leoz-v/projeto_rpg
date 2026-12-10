import { ItemSchema } from 'rules-engine/schemas';
import { z } from 'zod';
import { UuidSchema } from './common';

export const MAX_ITEM_DEFINITION_DRAFTS = 40;
export const MAX_ITEM_DEFINITION_SIZE = 16000;

/** Rascunhos não são entradas do compêndio; a publicação será uma operação separada. */
export const DraftItemDefinitionSchema = ItemSchema.refine(
  (item) => item.id.startsWith('homebrew_') && JSON.stringify(item).length <= MAX_ITEM_DEFINITION_SIZE,
  { message: 'Definição homebrew inválida ou acima do limite' },
);
export const ItemDefinitionDraftSchema = z.strictObject({
  id: UuidSchema,
  revision: z.int().positive().max(1000000),
  definition: DraftItemDefinitionSchema,
});
export type ItemDefinitionDraft = z.infer<typeof ItemDefinitionDraftSchema>;
export const ItemDefinitionDraftsSchema = z.record(UuidSchema, ItemDefinitionDraftSchema).refine(
  (drafts) => Object.keys(drafts).length <= MAX_ITEM_DEFINITION_DRAFTS &&
    Object.entries(drafts).every(([id, draft]) => draft.id === id) &&
    new Set(Object.values(drafts).map(draft => draft.definition.id)).size === Object.keys(drafts).length,
  { message: 'Catálogo de rascunhos inválido' },
);

/** Primeiro subconjunto da tradução Tidy: texto, metadados e campos nativos de armas.
 * Campos não mapeados são recusados, nunca descartados silenciosamente. */
export const ItemDefinitionPatchSchema = z.strictObject({
  name: z.string().trim().min(1).max(200).optional(),
  description: z.string().max(12000).optional(),
  details: z.strictObject({
    weaponType: z.enum(['simpleM', 'simpleR', 'martialM', 'martialR']).optional(),
    damage: z.string().max(100).optional(),
    damageType: z.string().max(40).optional(),
    versatile: z.string().max(100).optional(),
    rangeNormal: z.number().optional(),
    rangeLong: z.number().optional(),
    mastery: z.string().max(40).optional(),
  }).optional(),
}).refine(patch => patch.name !== undefined || patch.description !== undefined ||
  (patch.details !== undefined && Object.keys(patch.details).length > 0), { message: 'Nada para alterar' });
export type ItemDefinitionPatch = z.infer<typeof ItemDefinitionPatchSchema>;
