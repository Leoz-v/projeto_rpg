import { createHash } from 'node:crypto';
import { STUDIO_TARGET_SCHEMA, studioContentDigest, studioFileDigest } from '../../shared/studio-contract';
import { isSafeSvg } from '../assets/svg';
import { AssetStore, sha256Hex, sniffImageMime } from '../assets/store';
import { lstat, open, realpath } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path';
import type { z } from 'zod';
import type { StudioLibraryPackage, StudioLibraryRecord, StudioLibraryAsset } from './library-data';
import { ContentKindSchema, ContentPayloadSchema, MAX_CONTENT_ENTRIES, MAX_CONTENT_TOTAL_SIZE, type ContentPayload } from '../../shared/protocol/content';
import { blockedStudioRecords, mapStudioRecords, studioDefinitionId, studioPackageKey, studioSrdIds, type StudioNativeRecord } from './mapping';
import {
  isPackagePath, STUDIO_MAX_DIAGNOSTICS, STUDIO_MAX_RECORDS, StudioAssetIndexSchema, StudioAutomationSchema,
  StudioCatalogSchema, StudioDependenciesSchema, StudioManifestSchema, StudioPackRecordsSchema,
  StudioReportSchema, StudioSupplementsSchema, StudioExternalReferenceSchema, type StudioPreview, type StudioExternalReference, type StudioMissingReference,
} from '../../shared/compendium-studio';
import { MAX_STUDIO_DEPENDENCIES } from '../../shared/protocol/studio-packages';
import { compileStudioSpell } from './automation';

const MAX_JSON_BYTES = 16_000_000;
const MAX_PACKAGE_JSON_BYTES = 64_000_000;
const MAX_JSON_DEPTH = 64;
const MAX_ASSET_FILES = 50_000;
const MAX_ASSET_BYTES = 32_000_000;

export class StudioPackageError extends Error {}

function reject(message: string): never { throw new StudioPackageError(message); }

/** O seletor aceita apenas a raiz ou seu pai imediato. Não percorre backups
 * do Foundry, outras subpastas ou atalhos encontrados na seleção. */
export async function resolveStudioManifest(selection: string): Promise<string> {
  const selected = await lstat(selection);
  if (selected.isSymbolicLink()) reject('Escolha a pasta ou o arquivo original do pacote.');
  if (selected.isFile() && basename(selection) === 'manifest.json') return selection;
  if (!selected.isDirectory()) reject('Escolha o manifest.json ou a pasta da exportação.');
  const root = await realpath(selection);
  async function candidate(path: string): Promise<string | undefined> {
    try { return await packageFile(root, path); }
    catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined;
      throw error;
    }
  }
  const direct = await candidate('manifest.json');
  const nested = await candidate('projeto_rpg/manifest.json');
  if (direct && nested) reject('Há dois manifestos. Escolha o arquivo manifest.json desejado.');
  return direct ?? nested ?? reject('A pasta não contém manifest.json nem projeto_rpg/manifest.json.');
}

function inside(root: string, path: string): boolean {
  const rest = relative(root, path);
  return Boolean(rest) && !isAbsolute(rest) && rest !== '..' && !rest.startsWith('..' + sep);
}

/** Somente arquivos regulares sob a raiz escolhida; não segue links/junctions internos. */
async function packageFile(root: string, path: string): Promise<string> {
  if (!isPackagePath(path)) reject('Caminho de pacote inválido.');
  let current = root;
  const parts = path.split('/');
  for (const [index, part] of parts.entries()) {
    current = join(current, part);
    const info = await lstat(current);
    if (info.isSymbolicLink() || (index === parts.length - 1 ? !info.isFile() : !info.isDirectory())) {
      reject('Arquivo ou diretório de pacote inválido: ' + path);
    }
  }
  const resolved = await realpath(current);
  if (!inside(root, resolved)) reject('Arquivo fora da pasta do pacote: ' + path);
  return resolved;
}

function checkDepth(value: unknown): void {
  const stack: { value: unknown; depth: number }[] = [{ value, depth: 0 }];
  while (stack.length) {
    const node = stack.pop();
    if (!node) break;
    if (node.depth > MAX_JSON_DEPTH) reject('JSON de pacote com estrutura profunda demais.');
    if (node.value !== null && typeof node.value === 'object') {
      for (const child of Object.values(node.value)) stack.push({ value: child, depth: node.depth + 1 });
    }
  }
}

async function readBounded(path: string, limit: number): Promise<Buffer> {
  const handle = await open(path, 'r');
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size > limit) reject('Arquivo JSON de pacote acima do limite.');
    const buffer = Buffer.alloc(info.size + 1);
    let count = 0;
    while (count < buffer.length) {
      const { bytesRead } = await handle.read(buffer, count, buffer.length - count, count);
      if (bytesRead === 0) break;
      count += bytesRead;
    }
    if (count !== info.size) reject('Arquivo de pacote alterado durante a leitura.');
    return buffer.subarray(0, count);
  } finally { await handle.close(); }
}

/** Prévia sem efeitos colaterais: não grava, não baixa, não executa automações. */
export interface StudioPreviewInspection { preview: StudioPreview; entries: ContentPayload[]; revision: string; sourceDigest: string }
export interface StudioInspection extends StudioPreviewInspection { library: StudioLibraryPackage }
export async function readStudioPackage(manifestFile: string, reviewed: readonly StudioExternalReference[] = []): Promise<StudioInspection> {
  if (basename(manifestFile) !== 'manifest.json') reject('Escolha o manifest.json exportado pelo Compendium Studio.');
  const root = await realpath(dirname(manifestFile));
  const claimed = new Set<string>();
  let bytes = 0;
  const fingerprint = createHash('sha256');
  const digestFiles = new Map<string, string>();
  const hash = (text: string) => createHash('sha256').update(text).digest('hex');
  let header: Record<string, unknown> | undefined;
  async function json<T>(path: string, schema: z.ZodType<T>): Promise<T> {
    const key = path.toLowerCase();
    if (claimed.has(key)) reject('Arquivo de pacote repetido: ' + path);
    claimed.add(key);
    const buffer = await readBounded(await packageFile(root, path), Math.min(MAX_JSON_BYTES, MAX_PACKAGE_JSON_BYTES - bytes));
    bytes += buffer.length;
    fingerprint.update(JSON.stringify([path, buffer.length])).update(buffer);
    let source: unknown;
    try { source = JSON.parse(buffer.toString('utf8').replace(/^\uFEFF/, '')); }
    catch { return reject('JSON de pacote inválido: ' + path); }
    checkDepth(source);
    const parsed = schema.safeParse(source);
    if (!parsed.success) {
      if (parsed.error.issues.some(issue => issue.path[0] === 'contract')) {
        reject('Contrato de pacote incompatível ou incompleto. Use a versão 1 com o esquema ' + STUDIO_TARGET_SCHEMA + '.');
      }
      reject('Estrutura de pacote inválida: ' + path + ' (' + (parsed.error.issues[0]?.path.join('.') ?? '') + ')');
    }
    if (path === 'manifest.json') header = source as Record<string, unknown>;
    else if (header?.contract) digestFiles.set(path, studioFileDigest(source, path === header.report, hash));
    return parsed.data;
  }
  const manifest = await json('manifest.json', StudioManifestSchema);
  const expected = manifest.packs.reduce((sum, pack) => sum + pack.count, 0);
  if (expected > STUDIO_MAX_RECORDS) reject('Pacote com entradas demais para a prévia.');
  const catalog = await json(manifest.catalog, StudioCatalogSchema);
  if (Object.keys(catalog).length !== expected) reject('Quantidade de entradas do catálogo incompatível.');
  const index = await json(manifest.assets, StudioAssetIndexSchema);
  const assets = new Set(Object.values(index).flat());
  if (assets.size > MAX_ASSET_FILES) reject('Pacote com imagens demais.');
  const report = await json(manifest.report, StudioReportSchema);
  const dependencies = await json(manifest.dependencies, StudioDependenciesSchema);
  const automation = report.spellAutomation ? await json(report.spellAutomation.path, StudioAutomationSchema) : undefined;
  const programs = Object.entries(automation?.spells ?? {});
  const compiled = new Set<string>();
  if (report.spellAutomation && programs.length !== report.spellAutomation.count) reject('Quantidade de automações incompatível.');
  const preview: StudioPreview = {
    id: manifest.id, title: manifest.title, version: manifest.version,
    ...(manifest.source ? { source: manifest.source } : {}),
    ...(manifest.producer ? { producer: manifest.producer } : {}),
    packs: [], records: expected, assets: assets.size, dependencies: Object.keys(dependencies).length, automation: programs.length,
    report: {
      skipped: report.skipped?.length ?? 0, review: report.review?.length ?? 0,
      fallback: report.fallback?.length ?? 0, missingDependencies: report.missingDependencies?.length ?? 0,
      unresolvedLinks: report.unresolvedLinks?.length ?? 0, missingImages: report.images?.missing?.length ?? 0,
    },
    warningCount: 0, warnings: [], importable: 0, importLimitExceeded: false,
  };
  function warn(label: string, message: string): void {
    preview.warningCount++;
    if (preview.warnings.length < STUDIO_MAX_DIAGNOSTICS) preview.warnings.push({ label, message: message.slice(0, 500) });
  }
  const sources = Object.entries(catalog).map(([exportId, entry]) => ({
    exportId, collection: entry.collection, sourcePack: entry.sourcePack, sourceId: entry.sourceId,
  }));
  const namespace = studioPackageKey(manifest);
  const native: StudioNativeRecord[] = [];
  const libraryRecords = new Map<string, StudioLibraryRecord>();
  const ids = new Map<string, string>();
  const packs = new Set<string>();
  for (const pack of manifest.packs) {
    if (packs.has(pack.id)) reject('Coleção repetida: ' + pack.id);
    packs.add(pack.id);
    const records = await json(pack.path, StudioPackRecordsSchema);
    const supplements = await json(pack.supplement, StudioSupplementsSchema);
    if (records.length !== pack.count || report.converted[pack.id] !== pack.count ||
        Object.keys(supplements).length !== pack.count) reject('Quantidade incompatível na coleção: ' + pack.id);
    const summary = { id: pack.id, title: pack.title, type: pack.type, total: pack.count, schemaCompatible: 0, referenceReady: 0, unresolvedRecords: 0, invalid: 0, referenceOnly: 0 };
    const kind = ContentKindSchema.safeParse(pack.type);
    for (const record of records) {
      if (ids.has(record.id)) reject('Identificador repetido: ' + record.id);
      ids.set(record.id, pack.id);
      const entry = catalog[record.id];
      if (!Object.hasOwn(catalog, record.id) || entry?.collection !== pack.id ||
          !Object.hasOwn(supplements, record.id) || supplements[record.id]?._id !== entry.sourceId) {
        reject('Catálogo ou suplemento incompatível: ' + record.id);
      }
      const libraryRecord: StudioLibraryRecord = {
        id: record.id, name: record.name, collection: pack.id, sourcePack: entry.sourcePack, sourceId: entry.sourceId,
        status: 'reference', metadata: entry, reference: record, dependencies: [],
        ...(automation?.spells[record.id] ? { automation: automation.spells[record.id] } : {}),
      };
      libraryRecords.set(record.id, libraryRecord);
      if (pack.format !== 'rules-engine' || !kind.success) {
        summary.referenceOnly++;
        continue;
      }
      // Nenhuma definição convertida sai do worker nesta prévia.
      const source = { exportId: record.id, collection: pack.id, sourcePack: entry.sourcePack, sourceId: entry.sourceId };
      const parsed = ContentPayloadSchema.safeParse({ kind: kind.data, definition: { ...record, id: studioDefinitionId(namespace, source) } });
      if (parsed.success) {
        summary.schemaCompatible++;
        if (parsed.data.kind === 'spell') {
          const { spell, review } = compileStudioSpell(parsed.data.definition, record.id, libraryRecord.automation, supplements[record.id] ?? {});
          const counts = preview.spellRules ??= { compiled: 0, native: 0, manual: 0, unsupported: 0 };
          counts[review.mode]++;
          if (review.mode === 'compiled') compiled.add(record.id);
          if (review.reason) {
            counts.unsupported++;
            warn(record.name, review.reason + (review.mode === 'native' ? ' Usando a regra nativa.' : ' Resolva manualmente.'));
          }
          if (libraryRecord.automation || review.reason) libraryRecord.metadata = { ...entry, spellReview: review };
          native.push({ ...source, payload: { kind: 'spell', definition: spell } });
        } else native.push({ ...source, payload: parsed.data });
      }
      else {
        libraryRecord.status = 'invalid';
        summary.invalid++;
        warn(record.name, parsed.error.issues[0]?.message ?? 'Definição incompatível com o motor de regras.');
      }
    }
    preview.packs.push(summary);
  }
  if (Object.keys(report.converted).some(id => !packs.has(id))) reject('Relatório contém coleção inexistente.');
  if (manifest.contract && (!header || studioContentDigest(header, digestFiles, hash) !== manifest.contentDigest)) {
    reject('O conteúdo do pacote não confere com o resumo SHA-256 do manifesto.');
  }
  for (const [id, entry] of Object.entries(catalog)) {
    if (!ids.has(id)) reject('Entrada de catálogo sem registro: ' + id);
    for (const target of Object.values(entry.links)) if (!ids.has(target)) reject('Vínculo interno sem destino: ' + id);
    if (entry.folder && ids.get(entry.folder) !== 'folders') warn(entry.name, 'Pasta de origem não encontrada.');
    for (const target of [entry.image, entry.token, ...(entry.tokenVariants ?? [])]) {
      if (target?.startsWith('assets/') && !assets.has(target)) warn(entry.name, 'Imagem não indexada: ' + target);
    }
  }
  // Agrupe o programa inteiro. Uma capacidade isolada pode ser aceita
  // num perfil e não ter a mesma semântica em outro.
  const coverage = new Map<string, { names: string[]; total: number; compiled: number }>();
  for (const [id, program] of programs) {
    if (ids.get(id) !== 'spells' || program.spellId !== id) reject('Automação sem magia correspondente: ' + id);
    const labels = program.capabilities;
    const names = Array.isArray(labels) && labels.length > 0 && labels.length <= 16 &&
        labels.every((name: unknown): name is string => typeof name === 'string' && /^[a-z][a-z0-9_]{0,63}$/.test(name))
      ? [...new Set(labels)].sort() : [];
    const key = names.join(',');
    const row = coverage.get(key) ?? { names, total: 0, compiled: 0 };
    row.total++;
    if (compiled.has(id)) row.compiled++;
    coverage.set(key, row);
  }
  if (coverage.size) preview.spellCapabilities = [...coverage.values()]
    .sort((a, b) => (b.total - b.compiled) - (a.total - a.compiled) || b.total - a.total)
    .slice(0, STUDIO_MAX_DIAGNOSTICS);
  for (const asset of assets) {
    if (claimed.has(asset.toLowerCase())) reject('Imagem também referenciada como JSON: ' + asset);
    const file = await packageFile(root, asset);
    if ((await lstat(file)).size > MAX_ASSET_BYTES) reject('Imagem de pacote acima do limite: ' + asset);
  }
  const sourceDigest = fingerprint.copy().digest('hex');
  const declared = manifest.externalReferences ?? [];
  const known = studioSrdIds();
  let mapped = mapStudioRecords(namespace, sources, native, known, declared);
  const missing = new Map<string, StudioMissingReference>();
  const ambiguous = new Set<string>();
  for (const record of mapped) {
    for (const { id, kind, reason, path } of record.problems) {
      if (reason !== 'missing') continue;
      const previous = missing.get(id);
      if (previous && previous.kind !== kind) ambiguous.add(id);
      if (previous || missing.size >= STUDIO_MAX_DIAGNOSTICS || [...known.values()].some(ids => ids.has(id)) ||
          !StudioExternalReferenceSchema.shape.alias.safeParse(id).success) continue;
      missing.set(id, { alias: id, kind, label: record.payload.definition.name, path });
    }
  }
  for (const id of ambiguous) missing.delete(id);
  const limit = Math.min(missing.size, MAX_STUDIO_DEPENDENCIES - declared.length);
  if (limit) preview.review = { namespace, missing: [...missing.values()], limit };
  if (reviewed.length) {
    if (reviewed.length > limit) reject('Limite de vínculos externos excedido.');
    const providers = new Map(declared.map(link => [link.namespace, link.revision]));
    const aliases = new Set<string>();
    const sorted = [...reviewed].sort((a, b) => a.alias < b.alias ? -1 : a.alias > b.alias ? 1 : 0);
    for (const link of sorted) {
      if (missing.get(link.alias)?.kind !== link.kind || aliases.has(link.alias) || link.namespace === namespace) {
        reject('Vínculo inválido para esta prévia.');
      }
      const previous = providers.get(link.namespace);
      if (previous && previous !== link.revision) reject('Escolha uma única revisão de cada pacote provedor.');
      aliases.add(link.alias);
      providers.set(link.namespace, link.revision);
    }
    mapped = mapStudioRecords(namespace, sources, native, known, [...declared, ...sorted]);
    fingerprint.update(JSON.stringify(sorted));
  }
  const blocked = blockedStudioRecords(mapped);
  // Rascunhos não carregam travas de pacote. Não ofereça importar uma
  // entrada externa ou outra que dependa dela pela cadeia interna.
  const draftBlocked = blockedStudioRecords(mapped.map(record => record.externalDependencies?.length
    ? { ...record, problems: [...record.problems, { kind: record.payload.kind, id: record.source.exportId, path: '', reason: 'unavailable' as const }] }
    : record));
  const locks = new Map<string, NonNullable<StudioPreview['externalDependencies']>[number]>();
  const packPreviews = new Map(preview.packs.map(pack => [pack.id, pack]));
  for (const record of mapped) {
    const summary = packPreviews.get(record.source.collection);
    if (!summary) continue;
    const stored = libraryRecords.get(record.source.exportId);
    if (!stored) reject('Entrada sem registro de biblioteca.');
    stored.payload = record.payload;
    stored.dependencies = record.dependencies;
    const issue = record.problems[0];
    if (blocked.has(record.source.exportId)) {
      stored.status = 'blocked';
      summary.unresolvedRecords++;
      warn(record.payload.definition.name, issue
        ? 'Referência não resolvida: ' + issue.kind + '/' + issue.id + ' (' + issue.path + ')'
        : 'Depende de outra entrada incompatível ou não resolvida.');
    } else {
      stored.status = 'ready';
      if (record.externalDependencies?.length) {
        stored.requiresExternalPackage = true;
        for (const lock of record.externalDependencies) {
          const key = lock.kind + ':' + lock.id;
          const previous = locks.get(key);
          if (previous && previous.revision !== lock.revision) reject('Revisões externas conflitantes para ' + lock.id);
          locks.set(key, lock);
        }
      }
      delete stored.reference;
      summary.referenceReady++;
    }
  }

  if (locks.size) preview.externalDependencies = [...locks.values()];
  for (const record of mapped) {
    // Marcar também dependências transitivas para a seleção na biblioteca.
    const stored = libraryRecords.get(record.source.exportId);
    if (stored?.status === 'ready' && draftBlocked.has(record.source.exportId)) stored.requiresExternalPackage = true;
  }
  const entries = mapped.filter(record => !draftBlocked.has(record.source.exportId)).map(record => record.payload);
  preview.importable = entries.length;
  preview.importLimitExceeded = entries.length > MAX_CONTENT_ENTRIES ||
    entries.reduce((size, entry) => size + JSON.stringify(entry.definition).length, 0) > MAX_CONTENT_TOTAL_SIZE;
  const records = [...libraryRecords.values()];
  for (const row of records.slice().sort((a, b) => a.id.localeCompare(b.id))) fingerprint.update(JSON.stringify(row));
  const revision = fingerprint.digest('hex');
  return { preview, entries: preview.importLimitExceeded ? [] : entries, revision, sourceDigest,
    library: { revision, namespace, preview, records, assetPaths: [...assets], ...(locks.size ? { externalDependencies: [...locks.values()] } : {}) } };
}

export async function inspectStudioPackage(manifestFile: string): Promise<StudioPreview> {
  return (await readStudioPackage(manifestFile)).preview;
}

/** Instala somente bytes endereçados pelo hash e imagens suportadas pelo AssetStore.
 * Os formatos restantes permanecem como metadados, nunca são servidos como HTML/SVG. */
export async function installStudioAssets(manifestFile: string, paths: readonly string[], assetDirectory: string): Promise<StudioLibraryAsset[]> {
  const root = await realpath(dirname(manifestFile));
  const store = new AssetStore(assetDirectory);
  const results: StudioLibraryAsset[] = [];
  let total = 0;
  for (const path of paths) {
    const match = /^assets\/([a-f0-9]{64})\.(webp|png|gif|jpe?g|avif|svg|bmp)$/.exec(path);
    if (!match) reject('Caminho de imagem não indexado: ' + path);
    const expected = match[1];
    const ext = match[2];
    const bytes = await readBounded(await packageFile(root, path), MAX_ASSET_BYTES);
    total += bytes.length;
    if (total > 2_000_000_000) reject('As imagens do pacote excedem o limite de instalação de 2 GB.');
    if (sha256Hex(bytes) !== expected) reject('Hash da imagem não confere: ' + path);
    if (ext === 'svg') {
      if (!isSafeSvg(bytes)) { results.push({ path, status: 'unsupported' }); continue; }
      results.push({ path, status: 'ready', sha256: store.put(bytes).sha256 });
      continue;
    }
    const mime = sniffImageMime(bytes);
    const supportedMime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : undefined;
    if (supportedMime === undefined) { results.push({ path, status: 'unsupported' }); continue; }
    if (mime !== supportedMime) reject('Formato de imagem não confere: ' + path);
    const stored = store.put(bytes);
    results.push({ path, status: 'ready', sha256: stored.sha256 });
  }
  return results;
}
