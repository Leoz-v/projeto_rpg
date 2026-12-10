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

export const MAX_PUBLISHED_ITEM_DEFINITIONS = 20;
const simpleDamage = /^(?:[1-9]|1[0-9]|20)d(?:3|4|6|8|10|12|20|100)$/;

/** Publicação inicial conservadora: sem referências cruzadas ou novas automações.
 * Limites também valem ao carregar o banco e receber snapshots. */
export const PublishedItemDefinitionSchema = DraftItemDefinitionSchema.refine(item => {
  if (JSON.stringify(item).length > 4000 || item.name.length > 200 || item.id.length > 100 ||
      (item.weight ?? 0) > 10000 || (item.cost?.amount ?? 0) > 1000000 ||
      (item.perPurchase ?? 0) > 10000 || item.effects.length !== 0 || item.activation === 'attuned') return false;
  if (item.kind === 'weapon') return simpleDamage.test(item.damage.dice) &&
    (item.versatileDice === undefined || simpleDamage.test(item.versatileDice)) &&
    item.ammunition === undefined && (item.range?.long ?? 0) <= 10000;
  if (item.kind === 'gear') return !item.consumable && item.contents.length === 0 &&
    item.use === undefined && item.focus === undefined && item.mount === undefined &&
    item.vehicle === undefined && item.service === undefined && item.trinket === undefined;
  return false;
}, { message: 'Publicação aceita apenas armas mundanas e equipamentos simples sem automações adicionais' });
export const PublishedItemRecordSchema = z.strictObject({
  id: UuidSchema,
  revision: z.int().positive().max(1000000),
  definition: PublishedItemDefinitionSchema,
});
export const PublishedItemDefinitionsSchema = z.record(UuidSchema, PublishedItemRecordSchema).refine(
  records => Object.keys(records).length <= MAX_PUBLISHED_ITEM_DEFINITIONS &&
    Object.entries(records).every(([id, record]) => id === record.id) &&
    new Set(Object.values(records).map(record => record.definition.id)).size === Object.keys(records).length,
  { message: 'Catálogo publicado inválido' },
);
export type PublishedItemDefinitions = z.infer<typeof PublishedItemDefinitionsSchema>;
