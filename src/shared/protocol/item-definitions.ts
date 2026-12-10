import { ItemSchema, type Item } from 'rules-engine/schemas';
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
/** Uma fórmula limitada evita rolagens excessivas no processo principal. */
export const HomebrewHealingDiceSchema = z.string().regex(/^(?:[1-9]|1[0-9]|20)d(?:3|4|6|8|10|12|20|100)(?:\+(?:[1-9]|[1-4][0-9]|50))?$/);
export const HomebrewHealingSchema = z.strictObject({ dice: HomebrewHealingDiceSchema, temporary: z.boolean() });
export const HomebrewArmorBonusSchema = z.int().min(1).max(3);

export const ItemDefinitionPatchSchema = z.strictObject({
  healing: HomebrewHealingSchema.optional(),
  armorClassBonus: HomebrewArmorBonusSchema.optional(),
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
}).refine(patch => patch.name !== undefined || patch.description !== undefined || patch.healing !== undefined || patch.armorClassBonus !== undefined ||
  (patch.details !== undefined && Object.keys(patch.details).length > 0), { message: 'Nada para alterar' });
export type ItemDefinitionPatch = z.infer<typeof ItemDefinitionPatchSchema>;

export const MAX_PUBLISHED_ITEM_DEFINITIONS = 20;
const simpleDamage = /^(?:[1-9]|1[0-9]|20)d(?:3|4|6|8|10|12|20|100)$/;

/** Perfis executáveis deliberadamente limitados. Nenhum script ou referência cruzada. */
export function homebrewHealing(item: Item): { dice: string; temporary: boolean } | undefined {
  if ((item.kind !== 'gear' && item.kind !== 'magic_item') || !item.consumable ||
      item.effects.length !== 0 || item.activation === 'attuned') return undefined;
  const use = item.use;
  if (!use || use.targets !== 'one' || use.duration !== undefined || use.area !== undefined ||
      use.charges !== undefined || use.maxCharges !== undefined || use.parts.length !== 1) return undefined;
  const part = use.parts[0];
  if (part?.kind !== 'heal' || !HomebrewHealingDiceSchema.safeParse(part.dice).success) return undefined;
  return { dice: part.dice, temporary: part.temporary === true };
}

export function homebrewArmorBonus(item: Item): number | undefined {
  if (item.kind !== 'magic_item' || !['ring', 'wondrous'].includes(item.category) ||
      item.consumable || item.use !== undefined || item.activation === 'carried' || item.effects.length !== 1) return undefined;
  const effect = item.effects[0];
  if (effect?.type !== 'flat_bonus' || effect.target !== 'ac' || effect.when !== undefined || effect.note !== undefined ||
      typeof effect.value !== 'number' || !HomebrewArmorBonusSchema.safeParse(effect.value).success) return undefined;
  return effect.value;
}

/** Publicação conservadora: somente perfis implementados e sem referências cruzadas.
 * Limites também valem ao carregar o banco e receber snapshots. */
export const PublishedItemDefinitionSchema = DraftItemDefinitionSchema.refine(item => {
  if (JSON.stringify(item).length > 4000 || item.name.length > 200 || item.id.length > 100 ||
      (item.weight ?? 0) > 10000 || (item.cost?.amount ?? 0) > 1000000 ||
      (item.perPurchase ?? 0) > 10000) return false;
  if (item.kind === 'weapon') return item.effects.length === 0 && item.activation !== 'attuned' && simpleDamage.test(item.damage.dice) &&
    (item.versatileDice === undefined || simpleDamage.test(item.versatileDice)) &&
    item.ammunition === undefined && (item.range?.long ?? 0) <= 10000;
  if (item.kind === 'gear') return item.effects.length === 0 && item.activation !== 'attuned' &&
    item.contents.length === 0 && item.focus === undefined && item.mount === undefined &&
    item.vehicle === undefined && item.service === undefined && item.trinket === undefined &&
    ((!item.consumable && item.use === undefined) || homebrewHealing(item) !== undefined);
  if (item.kind === 'magic_item') {
    if (item.base !== undefined || item.variants.length !== 0 || item.charges !== undefined ||
        item.casting !== undefined || item.summon !== undefined || item.rarity === undefined ||
        item.perPurchase !== undefined) return false;
    if (item.attunement && (item.attunement.by !== undefined || item.attunement.classes.length > 0 || item.attunement.spellcaster)) return false;
    return (item.category === 'potion' && homebrewHealing(item) !== undefined) || homebrewArmorBonus(item) !== undefined;
  }
  return false;
}, { message: 'Publicação aceita armas, equipamento simples, cura consumível e bônus passivo de CA validados' });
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
