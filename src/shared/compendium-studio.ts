import { z } from 'zod';

/** Contrato v2 do Compendium Studio. Não é um arquivo de homebrew. */
export const STUDIO_FORMAT_VERSION = 2;
export const STUDIO_RULESET = 'dnd5e-2024';
export const STUDIO_MAX_RECORDS = 50_000;
export const STUDIO_MAX_DIAGNOSTICS = 100;

const Id = z.string().max(200).regex(/^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/);
const Label = z.string().min(1).max(500);
const SourceId = z.string().min(1).max(500);
const JsonObject = z.record(z.string(), z.unknown());

/** Caminhos portáteis: sem aliases do Windows, ADS ou percursos de diretório. */
export function isPackagePath(value: string): boolean {
  return value.length <= 512 && !/[\\:<>?"|*]/.test(value) &&
    !Array.from(value).some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127) &&
    value.split('/').every(part => part.length > 0 && part !== '.' && part !== '..' &&
      !/[. ]$/.test(part) && !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(part));
}

const PackagePath = z.string().refine(isPackagePath, 'Caminho de pacote inválido');
export const StudioAssetPathSchema = z.string().regex(/^assets\/[a-f0-9]{64}\.(?:webp|png|gif|jpe?g|avif|svg|bmp)$/);
export const STUDIO_COLLECTIONS = {
  classes: ['class', 'rules-engine'],
  subclasses: ['subclass', 'rules-engine'],
  backgrounds: ['background', 'rules-engine'],
  species: ['species', 'rules-engine'],
  feats: ['feat', 'rules-engine'],
  features: ['feature', 'rules-engine'],
  spells: ['spell', 'rules-engine'],
  equipment: ['item', 'rules-engine'],
  creatures: ['creature', 'rules-engine'],
  journals: ['journal', 'reference'],
  tables: ['rollTable', 'reference'],
  actors: ['actorTemplate', 'reference'],
  folders: ['folder', 'reference'],
  references: ['reference', 'reference'],
} as const;

const PackSchema = z.object({
  id: z.enum(Object.keys(STUDIO_COLLECTIONS) as [keyof typeof STUDIO_COLLECTIONS, ...(keyof typeof STUDIO_COLLECTIONS)[]]),
  title: Label, type: z.string(), format: z.enum(['rules-engine', 'reference']),
  count: z.int().positive().max(STUDIO_MAX_RECORDS), path: PackagePath, supplement: PackagePath,
}).refine(pack => {
  const [type, format] = STUDIO_COLLECTIONS[pack.id];
  return type === pack.type && format === pack.format;
}, 'Tipo ou formato incompatível com a coleção');

export const StudioManifestSchema = z.object({
  formatVersion: z.literal(STUDIO_FORMAT_VERSION),
  id: Id, title: Label, version: Label, ruleset: z.literal(STUDIO_RULESET),
  source: SourceId.optional(),
  producer: z.object({ version: Label, rulesSchema: Label.optional() }).optional(),
  catalog: PackagePath, assets: PackagePath, dependencies: PackagePath, report: PackagePath,
  packs: z.array(PackSchema).min(1).max(Object.keys(STUDIO_COLLECTIONS).length),
});

export const StudioCatalogSchema = z.record(Id, z.object({
  name: Label, collection: Id, sourcePack: SourceId, sourceId: SourceId,
  folder: Id.optional(), image: z.string().max(4000).optional(), token: z.string().max(4000).optional(),
  tokenVariants: z.array(StudioAssetPathSchema).min(1).max(1000).optional(),
  links: z.record(SourceId, Id),
}));

export const StudioPackRecordsSchema = z.array(z.object({ id: Id, name: Label }).loose()).max(STUDIO_MAX_RECORDS);
export const StudioAssetIndexSchema = z.record(SourceId, z.union([
  StudioAssetPathSchema, z.array(StudioAssetPathSchema).min(1).max(1000),
]));
export const StudioSupplementsSchema = z.record(Id, JsonObject);
export const StudioDependenciesSchema = z.record(SourceId, JsonObject);
export const StudioReportSchema = z.object({
  converted: z.record(Id, z.int().nonnegative().max(STUDIO_MAX_RECORDS)),
  skipped: z.array(z.unknown()).optional(), review: z.array(z.unknown()).optional(),
  fallback: z.array(z.unknown()).optional(), missingDependencies: z.array(z.unknown()).optional(),
  unresolvedLinks: z.array(z.unknown()).optional(),
  images: z.object({ missing: z.array(z.unknown()).optional() }).optional(),
  spellAutomation: z.object({ path: PackagePath, version: z.literal(1), count: z.int().nonnegative().max(STUDIO_MAX_RECORDS) }).optional(),
});
export const StudioAutomationSchema = z.object({
  format: z.literal('compendium-studio/spell-automation'), version: z.literal(1),
  spells: z.record(Id, z.object({ version: z.literal(1), spellId: Id, trigger: JsonObject, steps: z.array(JsonObject).min(1) }).loose()),
});

export type StudioManifest = z.infer<typeof StudioManifestSchema>;
export interface StudioPackPreview {
  id: string;
  title: string;
  type: string;
  total: number;
  schemaCompatible: number;
  referenceReady: number;
  unresolvedRecords: number;
  invalid: number;
  referenceOnly: number;
}
export interface StudioPreview {
  id: string;
  title: string;
  version: string;
  source?: string;
  producer?: StudioManifest['producer'];
  packs: StudioPackPreview[];
  records: number;
  assets: number;
  dependencies: number;
  automation: number;
  importable: number;
  importLimitExceeded: boolean;
  importId?: string;
  report: { skipped: number; review: number; fallback: number; missingDependencies: number; unresolvedLinks: number; missingImages: number };
  warningCount: number;
  warnings: { label: string; message: string }[];
}

export interface StudioImportResult { created: number; unchanged: number }
