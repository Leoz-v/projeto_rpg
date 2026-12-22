import { lstat, open, realpath } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path';
import type { z } from 'zod';
import { ContentKindSchema, ContentPayloadSchema, MAX_CONTENT_ENTRIES, MAX_CONTENT_TOTAL_SIZE, type ContentPayload } from '../../shared/protocol/content';
import { blockedStudioRecords, mapStudioRecords, studioDefinitionId, studioPackageKey, studioSrdIds, type StudioNativeRecord } from './mapping';
import {
  isPackagePath, STUDIO_MAX_DIAGNOSTICS, STUDIO_MAX_RECORDS, StudioAssetIndexSchema, StudioAutomationSchema,
  StudioCatalogSchema, StudioDependenciesSchema, StudioManifestSchema, StudioPackRecordsSchema,
  StudioReportSchema, StudioSupplementsSchema, type StudioPreview,
} from '../../shared/compendium-studio';

const MAX_JSON_BYTES = 16_000_000;
const MAX_PACKAGE_JSON_BYTES = 64_000_000;
const MAX_JSON_DEPTH = 64;
const MAX_ASSET_FILES = 50_000;
const MAX_ASSET_BYTES = 32_000_000;

export class StudioPackageError extends Error {}

function reject(message: string): never { throw new StudioPackageError(message); }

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
export interface StudioInspection { preview: StudioPreview; entries: ContentPayload[] }
export async function readStudioPackage(manifestFile: string): Promise<StudioInspection> {
  if (basename(manifestFile) !== 'manifest.json') reject('Escolha o manifest.json exportado pelo Compendium Studio.');
  const root = await realpath(dirname(manifestFile));
  const claimed = new Set<string>();
  let bytes = 0;
  async function json<T>(path: string, schema: z.ZodType<T>): Promise<T> {
    const key = path.toLowerCase();
    if (claimed.has(key)) reject('Arquivo de pacote repetido: ' + path);
    claimed.add(key);
    const buffer = await readBounded(await packageFile(root, path), Math.min(MAX_JSON_BYTES, MAX_PACKAGE_JSON_BYTES - bytes));
    bytes += buffer.length;
    let source: unknown;
    try { source = JSON.parse(buffer.toString('utf8').replace(/^\uFEFF/, '')); }
    catch { return reject('JSON de pacote inválido: ' + path); }
    checkDepth(source);
    const parsed = schema.safeParse(source);
    if (!parsed.success) reject('Estrutura de pacote inválida: ' + path + ' (' + (parsed.error.issues[0]?.path.join('.') ?? '') + ')');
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
      if (pack.format !== 'rules-engine' || !kind.success) {
        summary.referenceOnly++;
        continue;
      }
      // Nenhuma definição convertida sai do worker nesta prévia.
      const source = { exportId: record.id, collection: pack.id, sourcePack: entry.sourcePack, sourceId: entry.sourceId };
      const parsed = ContentPayloadSchema.safeParse({ kind: kind.data, definition: { ...record, id: studioDefinitionId(namespace, source) } });
      if (parsed.success) {
        summary.schemaCompatible++;
        native.push({ ...source, payload: parsed.data });
      }
      else {
        summary.invalid++;
        warn(record.name, parsed.error.issues[0]?.message ?? 'Definição incompatível com o motor de regras.');
      }
    }
    preview.packs.push(summary);
  }
  if (Object.keys(report.converted).some(id => !packs.has(id))) reject('Relatório contém coleção inexistente.');
  for (const [id, entry] of Object.entries(catalog)) {
    if (!ids.has(id)) reject('Entrada de catálogo sem registro: ' + id);
    for (const target of Object.values(entry.links)) if (!ids.has(target)) reject('Vínculo interno sem destino: ' + id);
    if (entry.folder && ids.get(entry.folder) !== 'folders') warn(entry.name, 'Pasta de origem não encontrada.');
    for (const target of [entry.image, entry.token, ...(entry.tokenVariants ?? [])]) {
      if (target?.startsWith('assets/') && !assets.has(target)) warn(entry.name, 'Imagem não indexada: ' + target);
    }
  }
  for (const [id, program] of programs) {
    if (ids.get(id) !== 'spells' || program.spellId !== id) reject('Automação sem magia correspondente: ' + id);
  }
  for (const asset of assets) {
    if (claimed.has(asset.toLowerCase())) reject('Imagem também referenciada como JSON: ' + asset);
    const file = await packageFile(root, asset);
    if ((await lstat(file)).size > MAX_ASSET_BYTES) reject('Imagem de pacote acima do limite: ' + asset);
  }
  const mapped = mapStudioRecords(namespace, sources, native, studioSrdIds());
  const blocked = blockedStudioRecords(mapped);
  const packPreviews = new Map(preview.packs.map(pack => [pack.id, pack]));
  for (const record of mapped) {
    const summary = packPreviews.get(record.source.collection);
    if (!summary) continue;
    const issue = record.problems[0];
    if (blocked.has(record.source.exportId)) {
      summary.unresolvedRecords++;
      warn(record.payload.definition.name, issue
        ? 'Referência não resolvida: ' + issue.kind + '/' + issue.id + ' (' + issue.path + ')'
        : 'Depende de outra entrada incompatível ou não resolvida.');
    } else summary.referenceReady++;
  }

  const entries = mapped.filter(record => !blocked.has(record.source.exportId)).map(record => record.payload);
  preview.importable = entries.length;
  preview.importLimitExceeded = entries.length > MAX_CONTENT_ENTRIES ||
    entries.reduce((size, entry) => size + JSON.stringify(entry.definition).length, 0) > MAX_CONTENT_TOTAL_SIZE;
  return { preview, entries: preview.importLimitExceeded ? [] : entries };
}

export async function inspectStudioPackage(manifestFile: string): Promise<StudioPreview> {
  return (await readStudioPackage(manifestFile)).preview;
}
