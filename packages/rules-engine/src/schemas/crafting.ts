import { z } from 'zod';
import { IdSchema, TextSchema } from './common';
import { MagicItemCategorySchema } from './item';

/**
 * Fabricação (SRD 5.2.1, pp. 103 e 206-207; nota 0135): o que cada
 * ferramenta faz, a Potion of Healing, os Spell Scrolls e os itens mágicos,
 * com o tempo, o custo e a ferramenta; e o projeto no personagem.
 */

export const CraftingDataSchema = z.strictObject({
  /** Os itens comuns que alguma ferramenta faz ("Craft" de cada ferramenta). */
  nonmagical: z.array(z.strictObject({ itemId: IdSchema, tools: z.array(IdSchema).min(1) })),
  potionOfHealing: z.strictObject({ toolId: IdSchema, days: z.int().positive(), costGp: z.int().positive() }),
  scrollCosts: z.array(z.strictObject({ level: z.int().min(0).max(9), days: z.int().positive(), costGp: z.int().positive() })).length(10),
  magicItemCosts: z
    .array(z.strictObject({ rarity: z.enum(['common', 'uncommon', 'rare', 'very_rare', 'legendary']), days: z.int().positive(), costGp: z.int().positive() }))
    .length(5),
  /** A ferramenta de cada categoria de item mágico; `base`: também a do item em que ele se baseia. */
  magicItemTools: z.record(MagicItemCategorySchema, z.strictObject({ tools: z.array(IdSchema), base: z.literal(true).optional() })),
  description: z.strictObject({ nonmagical: TextSchema, potions: TextSchema, scrolls: TextSchema, magic: TextSchema }),
});
export type CraftingData = z.infer<typeof CraftingDataSchema>;

/** O que o personagem quer fazer. */
export const CraftChoiceSchema = z.discriminatedUnion('kind', [
  /** Um item comum do equipamento. */
  z.strictObject({ kind: z.literal('item'), itemId: IdSchema }),
  /** A Potion of Healing com o Herbalism Kit. */
  z.strictObject({ kind: z.literal('healing_potion') }),
  /** Um Spell Scroll de uma magia preparada. */
  z.strictObject({ kind: z.literal('scroll'), spellId: IdSchema }),
  /** Um item mágico: a variante e o item base, quando ele pede. */
  z.strictObject({ kind: z.literal('magic'), itemId: IdSchema, variantId: IdSchema.optional(), baseItemId: IdSchema.optional() }),
]);
export type CraftChoice = z.infer<typeof CraftChoiceSchema>;

/**
 * Os requisitos de quem faz e de quem ajuda: uma das ferramentas (com
 * proficiência, e na mochila de quem faz), o Arcanismo (`required` nos itens
 * mágicos; `or_tool` no pergaminho: o Arcanismo ou a proficiência com a
 * ferramenta, sem precisar dela na mochila) e as magias preparadas.
 */
export const CraftRequirementsSchema = z.strictObject({
  tools: z.array(IdSchema).max(20),
  arcana: z.enum(['no', 'required', 'or_tool']),
  spells: z.array(IdSchema).max(20),
});
export type CraftRequirements = z.infer<typeof CraftRequirementsSchema>;

/** Um projeto em andamento no personagem: os dias de trabalho somados (cada dia rende por quem trabalha). */
export const CraftingProjectSchema = z.strictObject({
  id: z.string().min(1).max(64),
  kind: z.enum(['item', 'healing_potion', 'scroll', 'magic']),
  name: z.string().min(1).max(200),
  itemId: IdSchema,
  variantId: IdSchema.optional(),
  baseItemId: IdSchema.optional(),
  spellId: IdSchema.optional(),
  quantity: z.int().positive().max(1000),
  daysTotal: z.int().positive().max(10000),
  daysDone: z.int().nonnegative().max(10000),
  /** O que foi pago ao começar, em peças de cobre. */
  paidCp: z.int().nonnegative(),
  requirements: CraftRequirementsSchema,
  /** O pergaminho usa a CD e o bônus de ataque de quem escreveu. */
  scribed: z.strictObject({ saveDc: z.int().min(1).max(40), attackBonus: z.int().min(-5).max(30) }).optional(),
  /** O mestre liberou os requisitos. */
  override: z.literal(true).optional(),
});
export type CraftingProject = z.infer<typeof CraftingProjectSchema>;
