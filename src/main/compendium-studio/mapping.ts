import { createHash } from 'node:crypto';
import { loadSrdCompendium } from 'rules-engine';
import { COMPENDIUM_LIST } from '../campaign-compendium';
import { CONTENT_KINDS, ContentKindSchema, ContentPayloadSchema, type ContentKind, type ContentPayload } from '../../shared/protocol/content';
import { STUDIO_COLLECTIONS, type StudioManifest, type StudioExternalReference } from '../../shared/compendium-studio';
import type { StudioDependencyLock } from '../../shared/protocol/studio-packages';

export interface StudioSourceEntry {
  exportId: string;
  collection: string;
  sourcePack: string;
  sourceId: string;
}
export interface StudioNativeRecord extends StudioSourceEntry {
  payload: ContentPayload;
}
export interface StudioReferenceProblem { kind: ContentKind; id: string; path: string; reason: 'missing' | 'wrong_kind' | 'unavailable' }
export interface StudioMappedRecord {
  source: StudioNativeRecord;
  payload: ContentPayload;
  dependencies: string[];
  externalDependencies?: StudioDependencyLock[];
  problems: StudioReferenceProblem[];
}

/** Identidade de origem, não nome, versão ou ID de exportação (que pode mudar). */
export function studioPackageKey(manifest: Pick<StudioManifest, 'source' | 'id'>): string {
  // Exportações soltas ainda não fornecem uma identidade independente do nome.
  return manifest.source ? 'module:' + manifest.source : 'loose:' + manifest.id;
}
export function studioDefinitionId(namespace: string, source: Pick<StudioSourceEntry, 'sourcePack' | 'sourceId'>): string {
  return 'homebrew_cst_' + createHash('sha256').update(JSON.stringify([namespace, source.sourcePack, source.sourceId])).digest('hex');
}

type KnownIds = ReadonlyMap<ContentKind, ReadonlySet<string>>;
let srdIds: KnownIds | undefined;
export function studioSrdIds(): KnownIds {
  if (!srdIds) {
    const catalog = loadSrdCompendium();
    srdIds = new Map(CONTENT_KINDS.map(kind => [kind, new Set(catalog[COMPENDIUM_LIST[kind]].map(record => record.id))]));
  }
  return srdIds;
}

type ResolveReference = (kind: ContentKind, id: string, path: string) => string;

// Campos de referência dos schemas validados do motor. IDs de ações,
// recursos, opções de escolha, variantes e marcas são locais e não entram.
const SINGLE_REFS = new Map<string, ContentKind>([
  ['classId', 'class'], ['spellId', 'spell'], ['featId', 'feat'], ['itemId', 'item'],
  ['weaponId', 'item'], ['toolId', 'item'], ['monsterId', 'creature'], ['ammunition', 'item'],
  ['species', 'species'],
]);
const ARRAY_REFS = new Map<string, ContentKind>([
  ['classes', 'class'], ['spellIds', 'spell'], ['negates', 'spell'], ['itemIds', 'item'],
  ['proficiencyWith', 'item'],
]);

/** Percorre apenas definições já validadas; não substitui texto ou IDs locais. */
function rewriteReferences(value: unknown, resolve: ResolveReference, path = '', parent = ''): unknown {
  if (Array.isArray(value)) return value.map((child, index) => rewriteReferences(child, resolve, path + '/' + String(index), parent));
  if (value === null || typeof value !== 'object') return value;
  const object = value as Record<string, unknown>;
  return Object.fromEntries(Object.entries(object).map(([key, child]) => {
    const field = path + '/' + key;
    let single = SINGLE_REFS.get(key);
    let multiple = ARRAY_REFS.get(key);
    if (key === 'id' && object.type === 'grant_proficiency' &&
      (object.category === 'tool' || (object.category === 'weapon' && child !== 'simple' && child !== 'martial'))) single = 'item';
    if (key === 'lists' && object.pick === 'spell') multiple = 'class';
    if (key === 'from' && object.pick === 'proficiency' && Array.isArray(object.categories) &&
        object.categories.every(category => category === 'tool' || category === 'weapon')) {
      multiple = 'item';
    }
    if (key === 'ids' && parent === 'base') multiple = 'item';
    if (single && typeof child === 'string') return [key, resolve(single, child, field)];
    if (multiple && Array.isArray(child)) return [key, child.map((id: unknown, index) =>
      typeof id === 'string' ? resolve(multiple, id, field + '/' + String(index)) : id)];
    return [key, rewriteReferences(child, resolve, field, key)];
  }));
}

export function studioDefinitionReferences(payload: ContentPayload): { kind: ContentKind; id: string }[] {
  const references: { kind: ContentKind; id: string }[] = [];
  rewriteReferences(payload.definition, (kind, id) => { references.push({ kind, id }); return id; });
  return references;
}

function collectionKind(collection: string): ContentKind | undefined {
  const descriptor = Object.hasOwn(STUDIO_COLLECTIONS, collection)
    ? STUDIO_COLLECTIONS[collection as keyof typeof STUDIO_COLLECTIONS] : undefined;
  const result = ContentKindSchema.safeParse(descriptor?.[0]);
  return result.success ? result.data : undefined;
}

/** Dois passes: identidade para todo registro antes de resolver qualquer vínculo.
 * Registros incompatíveis/referências não viram conteúdo jogável silenciosamente.
 * Ainda não publica: a transação e a validação do catálogo prospectivo vêm depois.
 */
export function mapStudioRecords(namespace: string, sources: readonly StudioSourceEntry[],
  records: readonly StudioNativeRecord[], known: KnownIds, external: readonly StudioExternalReference[] = []): StudioMappedRecord[] {
  const sourceKeys = new Set<string>();
  const byExport = new Map<string, { kind: ContentKind | undefined; id: string }>();
  for (const source of sources) {
    const id = studioDefinitionId(namespace, source);
    if (sourceKeys.has(id) || byExport.has(source.exportId)) throw new Error('Identidade de origem repetida no pacote: ' + source.exportId);
    sourceKeys.add(id);
    byExport.set(source.exportId, { kind: collectionKind(source.collection), id });
  }
  const aliases = new Map<string, StudioDependencyLock>();
  const targets = new Map<string, string>();
  for (const link of external) {
    const id = studioDefinitionId(link.namespace, link);
    if (link.namespace === namespace || aliases.has(link.alias) || byExport.has(link.alias) ||
        [...known.values()].some(knownIds => knownIds.has(link.alias))) {
      throw new Error('Alias de dependência externo em conflito: ' + link.alias);
    }
    const targetKey = link.kind + ':' + id;
    const previous = targets.get(targetKey);
    if (previous !== undefined && previous !== link.revision) throw new Error('Revisões externas conflitantes: ' + link.alias);
    targets.set(targetKey, link.revision);
    aliases.set(link.alias, { namespace: link.namespace, revision: link.revision, kind: link.kind, id });
  }
  const available = new Set(records.map(record => record.exportId));
  return records.map(source => {
    const id = byExport.get(source.exportId)?.id;
    if (!id) throw new Error('Registro sem identidade de origem: ' + source.exportId);
    const problems: StudioReferenceProblem[] = [];
    const dependencies = new Set<string>();
    const externalDependencies = new Map<string, StudioDependencyLock>();
    const resolve: ResolveReference = (kind, target, path) => {
      const linked = byExport.get(target);
      if (linked) {
        if (linked.kind !== kind) problems.push({ kind, id: target, path, reason: 'wrong_kind' });
        else {
          dependencies.add(target);
          if (!available.has(target)) problems.push({ kind, id: target, path, reason: 'unavailable' });
          return linked.id;
        }
      } else {
        const dependency = aliases.get(target);
        if (dependency) {
          if (dependency.kind !== kind) problems.push({ kind, id: target, path, reason: 'wrong_kind' });
          else { externalDependencies.set(kind + ':' + dependency.id, dependency); return dependency.id; }
        } else if (!known.get(kind)?.has(target)) problems.push({ kind, id: target, path, reason: 'missing' });
      }
      return target;
    };
    const result = ContentPayloadSchema.safeParse({
      kind: source.payload.kind, definition: rewriteReferences({ ...source.payload.definition, id }, resolve),
    });
    if (!result.success) throw new Error('Mapeamento incompatível: ' + source.exportId);
    return { source, payload: result.data, dependencies: [...dependencies], problems,
      ...(externalDependencies.size ? { externalDependencies: [...externalDependencies.values()] } : {}) };
  });
}

/** Propaga falhas pelo grafo de dependências, sem recusar ciclos válidos. */
export function blockedStudioRecords(records: readonly StudioMappedRecord[]): Set<string> {
  const reverse = new Map<string, string[]>();
  const blocked = new Set(records.filter(record => record.problems.length > 0).map(record => record.source.exportId));
  for (const record of records) {
    for (const dependency of record.dependencies) {
      const list = reverse.get(dependency) ?? [];
      list.push(record.source.exportId);
      reverse.set(dependency, list);
    }
  }
  const pending = [...blocked];
  for (let i = 0; i < pending.length; i++) {
    const id = pending[i];
    if (id === undefined) continue;
    for (const dependent of reverse.get(id) ?? []) {
      if (blocked.has(dependent)) continue;
      blocked.add(dependent);
      pending.push(dependent);
    }
  }
  return blocked;
}
