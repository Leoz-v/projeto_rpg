import type { ContentKind } from './protocol/content';
import { CreatureTypeSchema, ConsumableTypeSchema, ConsumableSubtypeSchema, LootTypeSchema, RaritySchema, SizeSchema, type Size } from 'rules-engine/schemas';
import { z } from 'zod';
import { Sha256Schema } from './protocol/common';

export const COMPENDIUM_CATEGORIES = ['items', 'spells', 'creatures', 'character', 'rules'] as const;
export const COMPENDIUM_SOURCES = ['srd', 'campaign'] as const;
export const COMPENDIUM_PACK_IDS = [
  'equipment', 'magic-items', 'spells', 'bestiary', 'origins', 'progression', 'hazards', 'published-items',
  'campaign-spells', 'campaign-bestiary', 'campaign-origins', 'campaign-progression', 'campaign-hazards',
] as const;
export type CompendiumPackId = typeof COMPENDIUM_PACK_IDS[number];
/** Os pacotes com o conteúdo publicado da campanha (notas 0221 e 0232). */
export const isCampaignPack = (pack: CompendiumPackId): boolean => pack === 'published-items' || pack.startsWith('campaign-');
export const COMPENDIUM_PAGE_SIZE = 24;
export const COMPENDIUM_QUERY_LIMIT = 100;

export const COMPENDIUM_SORTS = ['name_asc', 'name_desc', 'cr_asc', 'cr_desc', 'level_asc', 'level_desc'] as const;
export type CompendiumSort = typeof COMPENDIUM_SORTS[number];

export const COMPENDIUM_CR_BUCKETS = ['0-0.5', '1-4', '5-10', '11-16', '17+'] as const;
export type CompendiumCrBucket = typeof COMPENDIUM_CR_BUCKETS[number];

export const COMPENDIUM_SPELL_SCHOOLS = [
  'abjuration', 'conjuration', 'divination', 'enchantment', 'evocation', 'illusion', 'necromancy', 'transmutation',
] as const;
export type CompendiumSpellSchool = typeof COMPENDIUM_SPELL_SCHOOLS[number];

export const COMPENDIUM_ITEM_KINDS = ['weapon', 'armor', 'gear', 'tool', 'magic_item', 'loot', 'consumable'] as const;
export type CompendiumItemKind = typeof COMPENDIUM_ITEM_KINDS[number];

export const CompendiumQuerySchema = z.strictObject({
  query: z.string().max(COMPENDIUM_QUERY_LIMIT),
  category: z.enum(['all', ...COMPENDIUM_CATEGORIES]),
  source: z.enum(['all', ...COMPENDIUM_SOURCES, 'homebrew', 'studio']),
  studioRevision: Sha256Schema.optional(),
  page: z.int().nonnegative(),
  pack: z.enum(COMPENDIUM_PACK_IDS).optional(),
  sort: z.enum(COMPENDIUM_SORTS).optional(),
  spellLevel: z.int().min(0).max(9).optional(),
  spellSchool: z.enum(COMPENDIUM_SPELL_SCHOOLS).optional(),
  spellClass: z.string().max(100).optional(),
  spellConcentration: z.boolean().optional(),
  spellRitual: z.boolean().optional(),
  creatureType: CreatureTypeSchema.optional(),
  creatureSize: SizeSchema.optional(),
  crBucket: z.enum(COMPENDIUM_CR_BUCKETS).optional(),
  itemKind: z.enum(COMPENDIUM_ITEM_KINDS).optional(),
  itemRarity: RaritySchema.optional(),
  itemLootType: LootTypeSchema.optional(),
  itemConsumableType: ConsumableTypeSchema.optional(),
  itemConsumableSubtype: ConsumableSubtypeSchema.optional(),
  itemAttunement: z.boolean().optional(),
}).refine(query => !query.studioRevision || query.source === 'studio', 'Escolha uma fonte de pacote ativo.');
export type CompendiumQuery = z.infer<typeof CompendiumQuerySchema>;

export interface CompendiumEntry {
  studioRevision?: string;
  imported?: boolean;
  campaignEdited?: boolean;
  sourceTitle?: string;
  contentKind?: ContentKind;
  image?: string;
  tokenImage?: string;
  creatureSize?: Size;
  cr?: number;
  id: string;
  name: string;
  category: typeof COMPENDIUM_CATEGORIES[number];
  source: typeof COMPENDIUM_SOURCES[number];
  kind: string;
  pack: CompendiumPackId;
  facts: string[];
  /** Círculo para conceder uma magia a partir da biblioteca. */
  spellLevel?: number;
  spellSchool?: CompendiumSpellSchool;
  spellRitual?: boolean;
  spellConcentration?: boolean;
  description?: string;
  notes?: { title: string; text: string }[];
}

export interface CompendiumPage {
  entries: CompendiumEntry[];
  total: number;
  packCounts: Partial<Record<CompendiumPackId, number>>;
  page: number;
}
