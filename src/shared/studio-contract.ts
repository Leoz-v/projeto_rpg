import { z } from 'zod';

/** Os perfis novos são extensões aditivas do motor. O leitor continua
 * aceitando as revisões anteriores dos programas v1. */
export const STUDIO_TARGET_SCHEMA = 'projeto-rpg/schemas@510d33377f0ad05dfe867b789141c4a6d64f7a77';
const PRE_ITEM_SHEETS_TARGET = 'projeto-rpg/schemas@bd0ff64dac0e7565e6cf3ad5a326c968b6299a12';
const REROLL_TARGET = 'projeto-rpg/schemas@2fc593dad64697d64b65d587510ad986e5fe29c6';
const ELEMENTAL_TARGET = 'projeto-rpg/schemas@05223b79d153c99d038a06279670f8b2bef59348';
const ORIGINAL_TARGET = 'projeto-rpg/schemas@f1d177e062030fc60a72dbf3d5c3271e6cfb858d';
export const STUDIO_CONTRACT_VERSION = 1;
export const STUDIO_RULESET = 'dnd5e-2024';
export const STUDIO_FORMAT_VERSION = 2;

export const StudioContractSchema = z.strictObject({
  version: z.literal(STUDIO_CONTRACT_VERSION),
  targetSchema: z.literal([STUDIO_TARGET_SCHEMA, PRE_ITEM_SHEETS_TARGET, REROLL_TARGET, ELEMENTAL_TARGET, ORIGINAL_TARGET]),
  namespace: z.string().min(1).max(600),
});

export function studioNamespace(id: string, source?: string): string {
  return source ? 'module:' + source : 'loose:' + id;
}

/** Cabeçalho obrigatório somente nos pacotes com a extensão. */
export const StudioContractHeaderSchema = z.object({
  formatVersion: z.literal(STUDIO_FORMAT_VERSION),
  ruleset: z.literal(STUDIO_RULESET),
  id: z.string().max(200).regex(/^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/),
  title: z.string().min(1).max(500),
  version: z.string().min(1).max(500),
  source: z.string().min(1).max(500).optional(),
  contract: StudioContractSchema,
  producer: z.object({ version: z.string().min(1).max(500), rulesSchema: z.string().regex(/^sha256:[a-f0-9]{64}$/) }),
  contentDigest: z.string().regex(/^[a-f0-9]{64}$/),
}).refine(header => header.contract.namespace === studioNamespace(header.id, header.source));

/** Cada arquivo JSON é resumido antes da validação por schema. Somente o
 * resultado da própria verificação é acrescentado após a exportação. */
export function studioFileDigest(value: unknown, report: boolean, hash: (text: string) => string): string {
  if (report && value && typeof value === 'object') {
    const copy = { ...value } as Record<string, unknown>;
    delete copy.integrity;
    return hash(JSON.stringify(copy));
  }
  return hash(JSON.stringify(value));
}

export function studioContentDigest(manifest: Record<string, unknown>, files: ReadonlyMap<string, string>,
  hash: (text: string) => string): string {
  const header = { ...manifest };
  delete header.contentDigest;
  const paths = [...files.keys()].sort();
  return hash(JSON.stringify([header, paths.map(path => [path, files.get(path)])]));
}
