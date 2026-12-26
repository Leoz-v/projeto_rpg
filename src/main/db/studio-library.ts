import { journalDrafts, referenceTable, actorNotes } from '../compendium-studio/references';
import type { StudioReferenceIntentData } from '../../shared/protocol/studio-references';
import { StudioExternalReferenceSchema, type StudioReview, type StudioExternalReference, type StudioReferenceRequest, type StudioReferenceCapability } from '../../shared/compendium-studio';
import { studioDefinitionId } from '../compendium-studio/mapping';
import { StudioDependencyLocksSchema, type StudioArtwork } from '../../shared/protocol/studio-packages';
import { z } from 'zod';
import { StoredContentPayloadSchema, MAX_CONTENT_ENTRIES, MAX_CONTENT_TOTAL_SIZE, type ContentPayload } from '../../shared/protocol/content';
import { STUDIO_LIBRARY_PAGE_SIZE, StudioAssetPathSchema, StudioLibraryStatusSchema, type StudioInstalledPackage, type StudioLibraryPage, type StudioLibraryQuery, type StudioLibrarySelection, type StudioLibraryDetail, type StudioLibraryDetailQuery } from '../../shared/compendium-studio';
import type { StudioLibraryPackage, StudioLibraryAsset } from '../compendium-studio/library-data';
import { openDatabase, transaction, type Database } from './sqlite';
import { migrate } from './migrate';
import type { CampaignLibrary } from './library';
import { StudioSpellReviewSchema } from '../../shared/compendium-studio';
import { nativeSpellReview, studioSpellMechanics } from '../compendium-studio/automation';

const MIGRATIONS = [
  'CREATE TABLE studio_packages (revision TEXT PRIMARY KEY, namespace TEXT NOT NULL, title TEXT NOT NULL, version TEXT NOT NULL, source TEXT, records INTEGER NOT NULL, ready INTEGER NOT NULL, installed_at INTEGER NOT NULL, collections TEXT NOT NULL) STRICT;' +
  'CREATE INDEX studio_namespace ON studio_packages(namespace, installed_at DESC);' +
  'CREATE TABLE studio_records (revision TEXT NOT NULL REFERENCES studio_packages(revision) ON DELETE CASCADE, id TEXT NOT NULL, name TEXT NOT NULL, normalized_name TEXT NOT NULL, collection TEXT NOT NULL, source_pack TEXT NOT NULL, source_id TEXT NOT NULL, status TEXT NOT NULL, metadata TEXT NOT NULL, reference TEXT, automation TEXT, payload TEXT, dependencies TEXT NOT NULL, dependency_count INTEGER NOT NULL, PRIMARY KEY(revision,id)) STRICT;' +
  'CREATE INDEX studio_browse ON studio_records(revision, normalized_name, id);' +
  'CREATE INDEX studio_collection ON studio_records(revision, collection, normalized_name, id);',
  'ALTER TABLE studio_packages ADD COLUMN installed_assets INTEGER NOT NULL DEFAULT 0;' +
  'ALTER TABLE studio_packages ADD COLUMN unsupported_assets INTEGER NOT NULL DEFAULT 0;' +
  'CREATE TABLE studio_assets (revision TEXT NOT NULL REFERENCES studio_packages(revision) ON DELETE CASCADE, path TEXT NOT NULL, status TEXT NOT NULL, sha256 TEXT, PRIMARY KEY(revision,path)) STRICT;',
  "CREATE INDEX studio_folder ON studio_records(revision, json_extract(metadata, '$.folder'), normalized_name, id);",
  "ALTER TABLE studio_packages ADD COLUMN external_dependencies TEXT NOT NULL DEFAULT '[]';" +
  'ALTER TABLE studio_records ADD COLUMN requires_external INTEGER NOT NULL DEFAULT 0;',
] as const;
export const STUDIO_DB_SCHEMA_VERSION = MIGRATIONS.length;
const PackageRow = z.object({
  revision: z.string(), namespace: z.string(), title: z.string(), version: z.string(), source: z.string().nullable(),
  records: z.number(), ready: z.number(), installed_at: z.number(), collections: z.string(), installed_assets: z.number(), unsupported_assets: z.number(), external_dependencies: z.string(),
});
const CollectionList = z.array(z.object({ id: z.string(), title: z.string(), count: z.number() }));
const RecordRow = z.object({
  id: z.string(), name: z.string(), collection: z.string(), source_pack: z.string(), status: StudioLibraryStatusSchema,
  metadata: z.string(), dependency_count: z.number(), requires_external: z.number(),
});
const RecordArtMetadata = z.object({
  image: z.string().optional(),
  token: z.string().optional(),
  tokenVariants: z.array(z.string()).optional(),
});

const ITEM_KIND_PT: Record<string, string> = {
  weapon: 'Arma', armor: 'Armadura ou escudo', gear: 'Equipamento', tool: 'Ferramenta', magic_item: 'Item mágico',
};
const RARITY_PT: Record<string, string> = {
  common: 'Comum', uncommon: 'Incomum', rare: 'Raro', very_rare: 'Muito raro', legendary: 'Lendário', artifact: 'Artefato',
};
const SCHOOL_PT: Record<string, string> = {
  abjuration: 'Abjuração', conjuration: 'Conjuração', divination: 'Adivinhação', enchantment: 'Encantamento',
  evocation: 'Evocação', illusion: 'Ilusão', necromancy: 'Necromancia', transmutation: 'Transmutação',
};

function payloadFacts(payload: ContentPayload): string[] {
  switch (payload.kind) {
    case 'creature': {
      const c = payload.definition;
      return [`ND ${c.cr}`, `CA ${c.ac}`, `PV ${c.hp.average}`, `${c.xp.toLocaleString('pt-BR')} XP`];
    }
    case 'spell': {
      const s = payload.definition;
      const facts = [
        s.level === 0 ? 'Truque' : `${s.level}º círculo`,
        SCHOOL_PT[s.school] ?? s.school,
        s.castingTime,
        s.range,
        s.duration,
      ];
      if (s.concentration) facts.push('Concentração');
      if (s.ritual) facts.push('Ritual');
      return facts;
    }
    case 'item': {
      const i = payload.definition;
      const facts = [ITEM_KIND_PT[i.kind] ?? i.kind];
      if (i.kind === 'weapon') facts.push(i.damage.dice);
      if (i.kind === 'magic_item') {
        if (i.rarity) facts.push(RARITY_PT[i.rarity] ?? i.rarity);
        if (i.attunement) facts.push('Requer sintonização');
      }
      if (i.weight !== undefined) facts.push(`${i.weight.toLocaleString('pt-BR')} lb`);
      return facts;
    }
    case 'class': return [`Dado de Vida: d${payload.definition.hitDie}`];
    case 'species': return [`Deslocamento: ${payload.definition.speed} ft`];
    case 'trap': return [`Níveis ${payload.definition.levels}`, payload.definition.severity];
    case 'feat': return [payload.definition.category];
    default: return [];
  }
}

function readableRefText(value: unknown): string | undefined {
  if (typeof value === 'string') return value.trim() || undefined;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return undefined;
}
const PlanRow = z.object({ status: StudioLibraryStatusSchema, payload: z.string().nullable(), dependencies: z.string(), requires_external: z.number() });

function searchKey(value: string): string {
  return value.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().trim();
}
function packageSummary(row: z.infer<typeof PackageRow>): StudioInstalledPackage {
  const externalDependencies = StudioDependencyLocksSchema.parse(JSON.parse(row.external_dependencies));
  return {
    ...(externalDependencies.length ? { externalDependencies } : {}),
    revision: row.revision, namespace: row.namespace, title: row.title, version: row.version,
    ...(row.source === null ? {} : { source: row.source }), records: row.records, ready: row.ready,
    installedAt: row.installed_at, installedAssets: row.installed_assets, unsupportedAssets: row.unsupported_assets, collections: CollectionList.parse(JSON.parse(row.collections)),
  };
}

/** Biblioteca da instalação. Nenhum registro completo trafega até o renderer ou a mesa. */
export class StudioLibrary {
  private constructor(private readonly db: Database) {}
  static open(path: string): StudioLibrary {
    const db = openDatabase(path);
    try {
      migrate(db, MIGRATIONS, path === ':memory:' ? undefined : path);
      return new StudioLibrary(db);
    } catch (error) { db.close(); throw error; }
  }
  close(): void { this.db.close(); }

  resolveProviders(links: StudioReview['links']): StudioExternalReference[] {
    const read = this.db.prepare(
      "SELECT p.namespace, r.source_pack, r.source_id, r.payload FROM studio_records r JOIN studio_packages p USING(revision) WHERE r.revision=? AND r.id=? AND r.status='ready'"
    );
    const provider = z.object({ namespace: z.string(), source_pack: z.string(), source_id: z.string(), payload: z.string() });
    return links.map(({ alias, kind, revision, id }) => {
      const row = provider.safeParse(read.get(revision, id));
      if (!row.success) throw new Error('Entrada indisponível na revisão selecionada.');
      const { namespace, source_pack: sourcePack, source_id: sourceId, payload } = row.data;
      const link = StudioExternalReferenceSchema.parse({ alias, kind, revision, namespace, sourcePack, sourceId });
      const content = StoredContentPayloadSchema.parse(JSON.parse(payload));
      if (content.kind !== kind || content.definition.id !== studioDefinitionId(namespace, link)) {
        throw new Error('Tipo ou identidade incompatível com o vínculo.');
      }
      return link;
    });
  }

  list(): StudioInstalledPackage[] {
    return this.db.prepare('SELECT * FROM studio_packages ORDER BY title, installed_at DESC, revision').all()
      .map(row => packageSummary(PackageRow.parse(row)));
  }

  removeRevision(revision: string, campaigns: Pick<CampaignLibrary, 'assertStudioRevisionUnused'>): StudioInstalledPackage[] {
    return transaction(this.db, () => {
      const installed = this.list();
      if (!installed.some(pkg => pkg.revision === revision)) throw new Error('Revisão não instalada.');
      const dependent = installed.find(pkg => pkg.externalDependencies?.some(lock => lock.revision === revision));
      if (dependent) {
        throw new Error('A revisão é necessária para ' + dependent.title + ' (' + dependent.revision.slice(0, 12) + '). Remova a dependente primeiro.');
      }
      campaigns.assertStudioRevisionUnused(revision);
      // A cascata apaga registros e índices locais. O AssetStore também atende outras revisões e campanhas.
      this.db.prepare('DELETE FROM studio_packages WHERE revision=?').run(revision);
      return installed.filter(pkg => pkg.revision !== revision);
    });
  }

  install(pkg: StudioLibraryPackage, now: number, assets: readonly StudioLibraryAsset[] = []): StudioInstalledPackage {
    return transaction(this.db, () => {
      const existing = this.db.prepare('SELECT * FROM studio_packages WHERE revision=?').get(pkg.revision);
      if (existing) {
        // A revisão é imutável, mas um formato de imagem antes incompatível
        // pode ganhar representação nativa validada no cache. Nunca rebaixa
        // uma imagem existente nem altera as regras da revisão.
        const upsert = this.db.prepare(
          "INSERT INTO studio_assets VALUES (?, ?, ?, ?) ON CONFLICT(revision,path) DO UPDATE SET status=excluded.status,sha256=excluded.sha256 WHERE excluded.status='ready'"
        );
        for (const asset of assets) upsert.run(pkg.revision, asset.path, asset.status, asset.sha256 ?? null);
        this.db.prepare("UPDATE studio_packages SET installed_assets=(SELECT count(*) FROM studio_assets WHERE revision=? AND status='ready'),unsupported_assets=(SELECT count(*) FROM studio_assets WHERE revision=? AND status='unsupported') WHERE revision=?")
          .run(pkg.revision,pkg.revision,pkg.revision);
        return packageSummary(PackageRow.parse(this.db.prepare('SELECT * FROM studio_packages WHERE revision=?').get(pkg.revision)));
      }
      const collections = pkg.preview.packs.map(pack => ({ id: pack.id, title: pack.title, count: pack.total }));
      const summary: StudioInstalledPackage = {
        revision: pkg.revision, namespace: pkg.namespace, title: pkg.preview.title, version: pkg.preview.version,
        ...(pkg.preview.source ? { source: pkg.preview.source } : {}),
        records: pkg.records.length, ready: pkg.records.filter(record => record.status === 'ready').length,
        installedAt: now, collections, installedAssets: assets.filter(asset => asset.status === 'ready').length,
        unsupportedAssets: assets.filter(asset => asset.status === 'unsupported').length,
        ...(pkg.externalDependencies?.length ? { externalDependencies: StudioDependencyLocksSchema.parse(pkg.externalDependencies) } : {}),
      };
      this.db.prepare('INSERT INTO studio_packages VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
        summary.revision, summary.namespace, summary.title, summary.version, summary.source ?? null,
        summary.records, summary.ready, summary.installedAt, JSON.stringify(collections), summary.installedAssets, summary.unsupportedAssets, JSON.stringify(summary.externalDependencies ?? []),
      );
      const insert = this.db.prepare('INSERT INTO studio_records VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
      for (const record of pkg.records) {
        insert.run(pkg.revision, record.id, record.name, searchKey(record.name), record.collection, record.sourcePack,
          record.sourceId, record.status, JSON.stringify(record.metadata), record.reference === undefined ? null : JSON.stringify(record.reference),
          record.automation === undefined ? null : JSON.stringify(record.automation),
          record.payload === undefined ? null : JSON.stringify(record.payload), JSON.stringify(record.dependencies), record.dependencies.length, Number(record.requiresExternalPackage === true));
      }
      const insertAsset = this.db.prepare('INSERT INTO studio_assets VALUES (?, ?, ?, ?)');
      for (const asset of assets) insertAsset.run(pkg.revision, asset.path, asset.status, asset.sha256 ?? null);
      return summary;
    });
  }

  browse(query: StudioLibraryQuery): StudioLibraryPage {
    const key = searchKey(query.query);
    const params = [query.revision, key];
    const filter = 'revision = ? AND instr(normalized_name, ?) > 0' + (query.collection ? ' AND collection = ?' : '') +
      (query.folder ? " AND json_extract(metadata, '$.folder') = ?" : '');
    if (query.collection) params.push(query.collection);
    if (query.folder) params.push(query.folder);
    const total = z.object({ total: z.number() }).parse(this.db.prepare('SELECT count(*) AS total FROM studio_records WHERE ' + filter).get(...params)).total;
    const page = Math.min(query.page, Math.max(0, Math.ceil(total / STUDIO_LIBRARY_PAGE_SIZE) - 1));
    const readyAsset = this.db.prepare("SELECT sha256 FROM studio_assets WHERE revision=? AND path=? AND status='ready'");
    const resolveHash = (path: unknown): string | undefined => {
      const file = StudioAssetPathSchema.safeParse(path);
      if (!file.success) return undefined;
      const match = z.object({ sha256: z.string().regex(/^[a-f0-9]{64}$/) }).safeParse(readyAsset.get(query.revision, file.data));
      return match.success ? match.data.sha256 : undefined;
    };
    const entries = this.db.prepare('SELECT id,name,collection,source_pack,status,metadata,dependency_count,requires_external FROM studio_records WHERE ' + filter +
      ' ORDER BY normalized_name, id LIMIT ? OFFSET ?').all(...params, STUDIO_LIBRARY_PAGE_SIZE, page * STUDIO_LIBRARY_PAGE_SIZE)
      .map(raw => {
        const row = RecordRow.parse(raw);
        const art = RecordArtMetadata.safeParse(JSON.parse(row.metadata));
        const image = art.success ? resolveHash(art.data.image) : undefined;
        const token = art.success ? (resolveHash(art.data.token) ?? art.data.tokenVariants?.map(resolveHash).find(v => v !== undefined)) : undefined;
        return {
          id: row.id, name: row.name, collection: row.collection, sourcePack: row.source_pack, status: row.status,
          dependencyCount: row.dependency_count,
          ...(row.requires_external ? { requiresExternalPackage: true } : {}),
          ...(image ? { image } : {}),
          ...(token ? { token } : {}),
        };
      });
    const folderTrail = query.folder ? this.folderTrail(query.revision, query.folder) : undefined;
    return { total, page, entries, ...(folderTrail ? {folderTrail} : {}) };
  }


  private folderTrail(revision:string,id:string):{id:string;name:string}[] {
    const read=this.db.prepare("SELECT name, json_extract(metadata,'$.folder') AS parent FROM studio_records WHERE revision=? AND id=? AND collection='folders'");
    const trail:{id:string;name:string}[]=[];
    const visited=new Set<string>();
    let current:string|undefined=id;
    while(current && !visited.has(current) && trail.length<32) {
      visited.add(current);
      const row=z.object({name:z.string(),parent:z.string().nullable()}).safeParse(read.get(revision,current));
      if(!row.success) {
        if(!trail.length) throw new Error('Pasta não encontrada na revisão.');
        break;
      }
      trail.unshift({id:current,name:row.data.name});
      current=row.data.parent??undefined;
    }
    return trail;
  }

  detail(query: StudioLibraryDetailQuery): StudioLibraryDetail {
    const raw = this.db.prepare('SELECT id,name,collection,status,source_id,source_pack,metadata,reference,payload,automation FROM studio_records WHERE revision=? AND id=?')
      .get(query.revision, query.id);
    const row = z.object({
      id: z.string(), name: z.string(), collection: z.string(), status: StudioLibraryStatusSchema, source_id: z.string(), source_pack: z.string(), metadata: z.string(),
      reference: z.string().nullable(), payload: z.string().nullable(), automation: z.string().nullable(),
    }).parse(raw);
    const metadata = z.object({ spellReview: StudioSpellReviewSchema.optional(), folder: z.string().optional(), image: z.string().optional(), token: z.string().optional(), tokenVariants: z.array(z.string()).optional(), links: z.record(z.string(), z.string()) }).parse(JSON.parse(row.metadata));
    const result: StudioLibraryDetail = {
      id: row.id, name: row.name, collection: row.collection, status: row.status, sourceId: row.source_id, sourcePack: row.source_pack,
      ...(metadata.folder ? { folder: metadata.folder } : {}),
      hasAutomation: row.automation !== null, facts: [], sections: [], links: [],
    };
    const readyAsset = this.db.prepare("SELECT sha256 FROM studio_assets WHERE revision=? AND path=? AND status='ready'");
    const hash = (path: unknown): string | undefined => {
      const file = StudioAssetPathSchema.safeParse(path);
      if (!file.success) return undefined;
      const match = z.object({ sha256: z.string().regex(/^[a-f0-9]{64}$/) }).safeParse(readyAsset.get(query.revision, file.data));
      return match.success ? match.data.sha256 : undefined;
    };
    const targets = new Set<string>();
    const include = (id: unknown) => {
      if (typeof id !== 'string' || !id || targets.has(id)) return;
      if (targets.size >= 50) { result.truncated = true; return; }
      targets.add(id);
    };
    let budget = 32_000;
    const section = (title: string, text: unknown, path?: unknown): void => {
      const hasImage = typeof path === 'string' && path.length > 0;
      const content = typeof text === 'string' && text.trim() ? text : '';
      if (!content && !hasImage) return;
      if (budget <= 0 || result.sections.length >= 100) { result.truncated = true; return; }
      const value = content.slice(0, Math.min(budget, 8000));
      if (value.length < content.length) result.truncated = true;
      budget -= value.length;
      const image = hasImage ? hash(path) : undefined;
      result.sections.push({ title: title.slice(0, 300), text: value,
        ...(image ? { image } : hasImage ? { missingImage: true } : {}) });
    };
    // Texto inerte; o renderer nunca injeta HTML, flags ou macros de origem.
    if (row.payload) {
      const payload = StoredContentPayloadSchema.parse(JSON.parse(row.payload));
      result.payload = payload;
      result.facts.push(...payloadFacts(payload));
      if (payload.kind === 'spell') {
        result.spellRules = metadata.spellReview ?? nativeSpellReview(payload.definition,
          result.hasAutomation ? 'Revisão anterior ao compilador. Reinstale o pacote para avaliar o programa.' : undefined);
        result.mechanics = studioSpellMechanics(payload.definition);
      }
      if ('description' in payload.definition) section('Descrição', payload.definition.description);
      if (payload.kind === 'creature') {
        for (const trait of payload.definition.traits) section(trait.name, trait.description);
        for (const action of payload.definition.actions) section(action.name, action.description);
      }
    }
    if (row.reference) {
      const ref = z.record(z.string(), z.unknown()).parse(JSON.parse(row.reference));
      const refType = readableRefText(ref.type) ?? readableRefText(ref.kind) ?? readableRefText(ref.subtype);
      if (refType) result.facts.push(refType);
      const refCr = readableRefText(ref.cr);
      if (refCr) result.facts.push(`ND ${refCr}`);
      const refAc = readableRefText(ref.ac);
      if (refAc) result.facts.push(`CA ${refAc}`);
      const refHp = readableRefText(ref.hp);
      if (refHp) result.facts.push(`PV ${refHp}`);
      const refRarity = readableRefText(ref.rarity);
      if (refRarity) result.facts.push(RARITY_PT[refRarity] ?? refRarity);
      const refLevel = readableRefText(ref.level);
      if (refLevel) result.facts.push(`Nível ${refLevel}`);
      section('Descrição', ref.description);
      section('Resumo', ref.summary ?? ref.subtitle);
      section('Texto', ref.text ?? ref.content);
      if (Array.isArray(ref.notes)) {
        const lines = ref.notes.map(readableRefText).filter((line): line is string => Boolean(line));
        if (lines.length) section('Anotações', lines.join('\n'));
      } else if (typeof ref.notes === 'string') {
        section('Anotações', ref.notes);
      }
      const namedBlocks = (key: string) => {
        const list = z.array(z.object({ name: z.string().optional(), title: z.string().optional(), description: z.unknown().optional(), text: z.unknown().optional() })).safeParse(ref[key]);
        if (list.success) for (const item of list.data) section(item.name ?? item.title ?? key, item.description ?? item.text);
      };
      namedBlocks('traits');
      namedBlocks('actions');
      namedBlocks('entries');
      if (row.collection === 'features') {
        result.referenceNote = 'Característica de referência. Os benefícios incorporados a outras regras não são concedidos novamente.';
      } else if (row.collection === 'references') {
        result.referenceNote = 'Documento mantido para consulta. Este tipo não possui uma ação nativa.';
      }
      const pages = z.array(z.object({ name: z.string().optional(), text: z.unknown().optional(), image: z.unknown().optional(),
        spells: z.unknown().optional(), item: z.unknown().optional() })).safeParse(ref.pages);
      if (pages.success) for (const page of pages.data) {
        section(page.name ?? 'Página', page.text, page.image);
        include(page.item);
        if (Array.isArray(page.spells)) for (const spell of page.spells) include(spell);
      }
      section('Fórmula', ref.formula);
      const table = z.array(z.object({ text: z.string().optional(), range: z.array(z.number()).optional(),
        image: z.unknown().optional(), link: z.unknown().optional() })).safeParse(ref.results);
      if (table.success) for (const item of table.data) {
        section(item.range?.join('–') ?? 'Resultado', item.text, item.image);
        include(item.link);
      }
      const inventory = z.array(z.object({ name: z.string(), type: z.string().optional() })).safeParse(ref.inventory);
      if (inventory.success) section('Inventário de origem', inventory.data.slice(0, 100).map(item => item.name).join('\n'));
      if (result.sections.length === 0) {
        const skipped = new Set(['id', 'name', 'image', 'img', 'token', 'folder', 'links', 'pages', 'results', 'inventory', 'type', 'kind', 'subtype', 'cr', 'ac', 'hp', 'rarity', 'level']);
        const pairs = Object.entries(ref)
          .filter(([key, value]) => !skipped.has(key) && readableRefText(value) !== undefined)
          .slice(0, 16)
          .map(([key, value]) => `${key}: ${readableRefText(value)}`);
        if (pairs.length > 0) section('Propriedades', pairs.join('\n'));
      }
    }
    const lookup = this.db.prepare('SELECT name FROM studio_records WHERE revision=? AND id=?');
    for (const target of Object.values(metadata.links)) include(target);
    for (const id of targets) {
      const linked = z.object({ name: z.string() }).safeParse(lookup.get(query.revision, id));
      if (linked.success) result.links.push({ id, name: linked.data.name });
      else result.missingLinks = (result.missingLinks ?? 0) + 1;
    }
    const artwork = hash(metadata.image);
    const token = hash(metadata.token) ?? metadata.tokenVariants?.map(hash).find(value => value !== undefined);
    if (artwork) result.artwork = artwork;
    if (token) result.token = token;
    if (['journals','tables','actors'].includes(row.collection)) {
      result.nativeAction = this.referenceCapability(query, row.collection, row.name, row.reference);
    }
    return result;
  }

  private linkName(revision:string,id:string):string|undefined {
    const found=z.object({name:z.string()}).safeParse(this.db.prepare('SELECT name FROM studio_records WHERE revision=? AND id=?').get(revision,id));
    return found.success?found.data.name:undefined;
  }

  private referenceCapability(query:StudioLibraryDetailQuery,collection:string,name:string,raw:string|null):StudioReferenceCapability {
    try {
      const record=z.record(z.string(),z.unknown()).parse(JSON.parse(raw??'null'));
      if(collection==='journals') return {kind:'journal',pages:journalDrafts(record,name,id=>this.linkName(query.revision,id)).length};
      if(collection==='tables') {
        const table=referenceTable(record,name,id=>this.linkName(query.revision,id));
        return {kind:'table',formula:table.formula,rows:table.rows.length};
      }
      actorNotes(record,name);
      return {kind:'actor'};
    } catch(error) {
      return {kind:'unsupported',reason:error instanceof Error?error.message.slice(0,300):'Referência incompatível.'};
    }
  }

  prepareReference(request:StudioReferenceRequest):StudioReferenceIntentData {
    const raw=this.db.prepare('SELECT collection,name,reference FROM studio_records WHERE revision=? AND id=?').get(request.revision,request.id);
    const row=z.object({collection:z.string(),name:z.string(),reference:z.string()}).parse(raw);
    const record=z.record(z.string(),z.unknown()).parse(JSON.parse(row.reference));
    const action=request.action;
    if(action.kind==='journal' && row.collection==='journals') {
      return {action:'journal',target:action.target,entries:journalDrafts(record,row.name,id=>this.linkName(request.revision,id)).map(entry=>({...entry,visibility:action.visibility}))};
    }
    if(action.kind==='table' && row.collection==='tables') {
      return {action:'table',table:referenceTable(record,row.name,id=>this.linkName(request.revision,id)),visibility:action.visibility};
    }
    if(action.kind==='actor' && row.collection==='actors') {
      const portrait=this.detail(request).artwork;
      return {action:'actor',name:row.name.slice(0,100),notes:actorNotes(record,row.name),...(portrait?{portrait}:{}),...(action.ownerId?{ownerId:action.ownerId}:{})};
    }
    throw new Error('A operação não corresponde à coleção de origem.');
  }

  *readyEntriesWithArtwork(revision: string): Generator<{ payload: ContentPayload; artwork?: StudioArtwork }> {
    const hashes = new Map<string, string>();
    for (const raw of this.db.prepare("SELECT path, sha256 FROM studio_assets WHERE revision=? AND status='ready'").iterate(revision)) {
      const row = z.object({ path: z.string(), sha256: z.string().regex(/^[a-f0-9]{64}$/) }).parse(raw);
      hashes.set(row.path, row.sha256);
    }
    const imageMetadata = z.object({ image: z.string().optional(), token: z.string().optional(), tokenVariants: z.array(z.string()).optional() });
    for (const raw of this.db.prepare("SELECT payload, metadata FROM studio_records WHERE revision=? AND status='ready' ORDER BY id").iterate(revision)) {
      const row = z.object({ payload: z.string(), metadata: z.string() }).parse(raw);
      const payload = StoredContentPayloadSchema.parse(JSON.parse(row.payload));
      const meta = imageMetadata.parse(JSON.parse(row.metadata));
      const image = meta.image && hashes.get(meta.image);
      const token = meta.token && hashes.get(meta.token);
      const variants = (meta.tokenVariants ?? []).flatMap(path => { const hash = hashes.get(path); return hash ? [hash] : []; });
      const artwork = { ...(image ? { image } : {}), ...(token ? { token } : {}), ...(variants.length ? { variants } : {}) };
      yield { payload, ...(Object.keys(artwork).length ? { artwork } : {}) };
    }
  }
  *readyPayloads(revision: string): Generator<ContentPayload> {
    const rows = this.db.prepare("SELECT payload FROM studio_records WHERE revision=? AND status='ready' ORDER BY id").iterate(revision);
    for (const row of rows) {
      const payload = z.object({ payload: z.string() }).parse(row).payload;
      yield StoredContentPayloadSchema.parse(JSON.parse(payload));
    }
  }

  /** Busca fechamento transitivo dos vínculos sem carregar a biblioteca inteira. */
  resolveSelection(selection: StudioLibrarySelection): ContentPayload[] {
    const read = this.db.prepare('SELECT status,payload,dependencies,requires_external FROM studio_records WHERE revision=? AND id=?');
    const pending = [...new Set(selection.ids)];
    const queued = new Set(pending);
    const entries: ContentPayload[] = [];
    let size = 0;
    for (let i = 0; i < pending.length; i++) {
      const id = pending[i];
      if (id === undefined) continue;
      if (pending.length > MAX_CONTENT_ENTRIES) throw new Error('A seleção e suas dependências excedem o limite de conteúdo homebrew.');
      const raw = read.get(selection.revision, id);
      if (!raw) throw new Error('Entrada ou dependência não encontrada na revisão instalada: ' + id);
      const row = PlanRow.parse(raw);
      if (row.status !== 'ready' || row.payload === null) throw new Error('Entrada sem definição nativa compatível: ' + id);
      if (row.requires_external) throw new Error('A entrada depende de pacote externo; use a ativação da revisão, não a cópia como rascunho.');
      const payload = StoredContentPayloadSchema.parse(JSON.parse(row.payload));
      size += JSON.stringify(payload.definition).length;
      if (size > MAX_CONTENT_TOTAL_SIZE) throw new Error('A seleção e suas dependências excedem o tamanho máximo de homebrew.');
      entries.push(payload);
      for (const target of z.array(z.string()).parse(JSON.parse(row.dependencies))) {
        if (!queued.has(target)) { queued.add(target); pending.push(target); }
      }
    }
    return entries;
  }
}
