import { z } from 'zod';
import { STUDIO_FORMAT_VERSION, STUDIO_RULESET, StudioContractHeaderSchema, StudioContractSchema } from './studio-contract';
import { StudioReferenceTargetSchema } from './protocol/studio-references';
import { Sha256Schema, UuidSchema } from './protocol/common';
import { ContentKindSchema, type ContentPayload } from './protocol/content';
import { MAX_STUDIO_DEPENDENCIES, type StudioDependencyLock } from './protocol/studio-packages';

/** Contrato v2 do Compendium Studio. Não é um arquivo de homebrew. */
export { STUDIO_FORMAT_VERSION, STUDIO_RULESET };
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
export const StudioAssetPathSchema = z.string().regex(/^assets\/[a-f0-9]{64}\.(?:webp|png|gif|jpe?g|avif|svg|bmp|webm|mp4)$/);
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
  count: z.int().nonnegative().max(STUDIO_MAX_RECORDS), path: PackagePath, supplement: PackagePath,
}).refine(pack => {
  const [type, format] = STUDIO_COLLECTIONS[pack.id];
  return type === pack.type && format === pack.format;
}, 'Tipo ou formato incompatível com a coleção');

export const StudioExternalReferenceSchema = z.strictObject({
  alias: Id, kind: ContentKindSchema, namespace: z.string().min(1).max(600),
  sourcePack: SourceId, sourceId: SourceId, revision: Sha256Schema,
});
export type StudioExternalReference = z.infer<typeof StudioExternalReferenceSchema>;
export const StudioReviewSchema = z.strictObject({
  previewId: UuidSchema,
  links: z.array(z.strictObject({ alias: Id, kind: ContentKindSchema, revision: Sha256Schema, id: Id }))
    .max(STUDIO_MAX_DIAGNOSTICS),
});
export type StudioReview = z.infer<typeof StudioReviewSchema>;
export type StudioMissingReference = Pick<StudioExternalReference, 'alias' | 'kind'> & { label: string; path: string };
export const StudioManifestSchema = z.object({
  formatVersion: z.literal(STUDIO_FORMAT_VERSION),
  id: Id, title: Label, version: Label, ruleset: z.literal(STUDIO_RULESET),
  source: SourceId.optional(),
  producer: z.object({ version: Label, rulesSchema: Label.optional() }).optional(),
  contract: StudioContractSchema.optional(),
  contentDigest: Sha256Schema.optional(),
  catalog: PackagePath, assets: PackagePath, dependencies: PackagePath, report: PackagePath,
  packs: z.array(PackSchema).min(1).max(Object.keys(STUDIO_COLLECTIONS).length),
  externalReferences: z.array(StudioExternalReferenceSchema).max(MAX_STUDIO_DEPENDENCIES).optional(),
}).refine(manifest => (manifest.contract === undefined && manifest.contentDigest === undefined) ||
  StudioContractHeaderSchema.safeParse(manifest).success,
{ path: ['contract'], message: 'Contrato incompleto ou origem divergente' });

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
export const StudioAutomationSchema = z.strictObject({
  format: z.literal('compendium-studio/spell-automation'), version: z.literal(1),
  spells: z.record(Id, z.object({ version: z.literal(1), spellId: Id, trigger: JsonObject, steps: z.array(JsonObject).min(1).max(64) }).loose()),
});
export const StudioSpellReviewSchema = z.strictObject({
  mode: z.enum(['compiled', 'native', 'manual']),
  reason: z.string().max(300).optional(),
});
export type StudioSpellReview = z.infer<typeof StudioSpellReviewSchema>;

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
  spellRules?: Record<StudioSpellReview['mode'], number> & { unsupported: number };
  spellCapabilities?: { names: string[]; total: number; compiled: number }[];
  importable: number;
  importLimitExceeded: boolean;
  externalDependencies?: StudioDependencyLock[];
  review?: { namespace: string; missing: StudioMissingReference[]; limit: number };
  importId?: string;
  installId?: string;
  report: { skipped: number; review: number; fallback: number; missingDependencies: number; unresolvedLinks: number; missingImages: number };
  warningCount: number;
  warnings: { label: string; message: string }[];
}

export interface StudioImportResult { created: number; unchanged: number }

/** Revisões instaladas localmente; não entram no snapshot da campanha. */
export const StudioRevisionSchema = z.string().regex(/^[a-f0-9]{64}$/);
export const StudioActivationSchema = z.strictObject({ revision: StudioRevisionSchema, expectedRevision: StudioRevisionSchema.optional(), migrationDigest: Sha256Schema.optional() });
export type StudioActivation = z.infer<typeof StudioActivationSchema>;
export interface StudioMigrationPreview {
  digest: string;
  items: { id: string; name: string; copies: number; changes: string[] }[];
  creatures: { id: string; name: string; tokens: number; encounters: number; changes: string[] }[];
  characters: { id: string; name: string; rules: number; changes: string[] }[];
}
export interface StudioRevisionPreview { added: number; removed: number; changed: number; unchanged: number; problem?: string; migration?: StudioMigrationPreview }
export const STUDIO_LIBRARY_PAGE_SIZE = 30;
export const StudioLibraryQuerySchema = z.strictObject({
  revision: StudioRevisionSchema,
  query: z.string().max(120),
  collection: z.string().max(50).optional(),
  folder: Id.optional(),
  page: z.int().min(0).max(2000),
});
export type StudioLibraryQuery = z.infer<typeof StudioLibraryQuerySchema>;
export const StudioLibrarySelectionSchema = z.strictObject({
  revision: StudioRevisionSchema,
  ids: z.array(Id).min(1).max(1000),
});
export type StudioLibrarySelection = z.infer<typeof StudioLibrarySelectionSchema>;
export const StudioLibraryStatusSchema = z.enum(['ready', 'reference', 'blocked', 'invalid']);
export type StudioLibraryStatus = z.infer<typeof StudioLibraryStatusSchema>;
export interface StudioInstalledPackage {
  revision: string;
  namespace: string;
  title: string;
  version: string;
  source?: string;
  records: number;
  ready: number;
  installedAt: number;
  installedAssets: number;
  unsupportedAssets: number;
  externalDependencies?: StudioDependencyLock[];
  collections: { id: string; title: string; count: number }[];
}
export interface StudioLibraryEntry {
  id: string;
  name: string;
  collection: string;
  sourcePack: string;
  status: StudioLibraryStatus;
  dependencyCount: number;
  requiresExternalPackage?: boolean;
  image?: string;
  token?: string;
}
export interface StudioLibraryPage {
  entries: StudioLibraryEntry[];
  folderTrail?: {id:string;name:string}[];
  total: number;
  page: number;
}

export const StudioLibraryDetailQuerySchema = z.strictObject({ revision: StudioRevisionSchema, id: Id });
export type StudioLibraryDetailQuery = z.infer<typeof StudioLibraryDetailQuerySchema>;
export interface StudioLibraryDetail {
  id: string;
  name: string;
  collection: string;
  status: StudioLibraryStatus;
  sourceId: string;
  sourcePack: string;
  folder?: string;
  hasAutomation: boolean;
  spellRules?: StudioSpellReview;
  mechanics?: string[];
  facts: string[];
  payload?: ContentPayload;
  nativeAction?: StudioReferenceCapability;
  artwork?: string;
  token?: string;
  sections: { title: string; text: string; image?: string; missingImage?: boolean }[];
  referenceNote?: string;
  truncated?: boolean;
  missingLinks?: number;
  links: { id: string; name: string }[];
}

export const StudioReferenceRequestSchema = StudioLibraryDetailQuerySchema.extend({
  action: z.discriminatedUnion('kind', [
    z.strictObject({kind:z.literal('journal'),target:StudioReferenceTargetSchema,visibility:z.enum(['private','shared'])}),
    z.strictObject({kind:z.literal('table'),visibility:z.enum(['public','gm'])}),
    z.strictObject({kind:z.literal('actor'),ownerId:UuidSchema.optional()}),
  ]),
});
export type StudioReferenceRequest = z.infer<typeof StudioReferenceRequestSchema>;
export type StudioReferenceCapability =
  | {kind:'journal'; pages:number}
  | {kind:'table'; formula:string; rows:number}
  | {kind:'actor'}
  | {kind:'unsupported'; reason:string};
