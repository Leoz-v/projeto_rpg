import { z } from 'zod';

export const COMPENDIUM_CATEGORIES = ['items', 'spells', 'creatures', 'character', 'rules'] as const;
export const COMPENDIUM_SOURCES = ['srd', 'campaign'] as const;
export const COMPENDIUM_PACK_IDS = [
  'equipment', 'magic-items', 'spells', 'bestiary', 'origins', 'progression', 'hazards', 'published-items',
] as const;
export type CompendiumPackId = typeof COMPENDIUM_PACK_IDS[number];
export const COMPENDIUM_PAGE_SIZE = 24;
export const COMPENDIUM_QUERY_LIMIT = 100;

export const CompendiumQuerySchema = z.strictObject({
  query: z.string().max(COMPENDIUM_QUERY_LIMIT),
  category: z.enum(['all', ...COMPENDIUM_CATEGORIES]),
  source: z.enum(['all', ...COMPENDIUM_SOURCES]),
  page: z.int().nonnegative(),
  pack: z.enum(COMPENDIUM_PACK_IDS).optional(),
});
export type CompendiumQuery = z.infer<typeof CompendiumQuerySchema>;

export interface CompendiumEntry {
  id: string;
  name: string;
  category: typeof COMPENDIUM_CATEGORIES[number];
  source: typeof COMPENDIUM_SOURCES[number];
  kind: string;
  pack: CompendiumPackId;
  facts: string[];
  description?: string;
  notes?: { title: string; text: string }[];
}

export interface CompendiumPage {
  entries: CompendiumEntry[];
  total: number;
  packCounts: Partial<Record<CompendiumPackId, number>>;
  page: number;
}
