import type { ContentKind } from './protocol/content';
import type { Size } from 'rules-engine/schemas';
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

export const CompendiumQuerySchema = z.strictObject({
  query: z.string().max(COMPENDIUM_QUERY_LIMIT),
  category: z.enum(['all', ...COMPENDIUM_CATEGORIES]),
  source: z.enum(['all', ...COMPENDIUM_SOURCES, 'homebrew', 'studio']),
  studioRevision: Sha256Schema.optional(),
  page: z.int().nonnegative(),
  pack: z.enum(COMPENDIUM_PACK_IDS).optional(),
}).refine(query => !query.studioRevision || query.source === 'studio', 'Escolha uma fonte de pacote ativo.');
export type CompendiumQuery = z.infer<typeof CompendiumQuerySchema>;

export interface CompendiumEntry {
  studioRevision?: string;
  contentKind?: ContentKind;
  image?: string;
  creatureSize?: Size;
  id: string;
  name: string;
  category: typeof COMPENDIUM_CATEGORIES[number];
  source: typeof COMPENDIUM_SOURCES[number];
  kind: string;
  pack: CompendiumPackId;
  facts: string[];
  /** Círculo para conceder uma magia a partir da biblioteca. */
  spellLevel?: number;
  description?: string;
  notes?: { title: string; text: string }[];
}

export interface CompendiumPage {
  entries: CompendiumEntry[];
  total: number;
  packCounts: Partial<Record<CompendiumPackId, number>>;
  page: number;
}
