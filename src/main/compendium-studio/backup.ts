import { open, rm, type FileHandle } from 'node:fs/promises';
import { loadSrdCompendium } from 'rules-engine';
import { MAX_ACTIVE_STUDIO_PACKAGES, MAX_ASSET_BYTES, MAX_STUDIO_SHARD_BYTES, type SessionState } from '../../shared/protocol';
import { type AssetStore, sha256Hex, sniffVisualMime } from '../assets/store';
import { campaignCompendium } from '../campaign-compendium';
import { readRecovery, recoveryDetails } from '../recovery';
import { studioCatalogProblem } from '../session/content';
import { TableError } from '../table/error';
import { studioDependencyProblem } from './dependency-locks';
import { StudioPackageResolver } from './resolver';

const MAGIC = Buffer.from('VTT-BACKUP-1\n');
const MAX_STATE = 128 * 1024 * 1024;
const MAX_BACKUP = 8 * 1024 ** 3;
const MAX_IMAGES = MAX_ACTIVE_STUDIO_PACKAGES * 50_000;

export interface BackupPreview {
  state: SessionState;
  details: string;
  digest: string;
}

function invalid(): never {
  throw new TableError('Cópia incompleta, alterada ou incompatível. Exporte novamente com os pacotes ativos.');
}

/** A ordem vem do estado e dos fragmentos verificados. O arquivo nunca fornece
 * caminhos, nomes ou uma lista arbitrária de assets para instalar. */
async function visitPackages(state: SessionState, transfer: (hash: string, limit: number) => Promise<Buffer>): Promise<Set<string>> {
  const packages = state.compendiumPackages ?? [];
  if (!packages.length) throw new TableError('A campanha não tem pacotes ativos.');
  const resolver = new StudioPackageResolver();
  await resolver.prepare(state, hash => transfer(hash, MAX_STUDIO_SHARD_BYTES));
  const entries = resolver.entries(state);
  const catalog = campaignCompendium(loadSrdCompendium(), state.content, entries);
  const problem = studioDependencyProblem(packages, pkg => resolver.entries({ compendiumPackages: [pkg] }))
    ?? studioCatalogProblem(state, catalog, entries);
  if (problem) throw new TableError(problem);
  const images = new Set(resolver.assetHashes(state));
  if (images.size > MAX_IMAGES) invalid();
  for (const hash of [...images].sort()) {
    const bytes = await transfer(hash, MAX_ASSET_BYTES);
    if (!sniffVisualMime(bytes)) invalid();
  }
  return images;
}

/** Um bloco por vez no worker, sem base64 ou aumento do limite do JSON. */
export async function writeStudioBackup(path: string, snapshot: string, store: AssetStore): Promise<void> {
  const bytes = Buffer.from(snapshot);
  if (bytes.length > MAX_STATE) throw new TableError('O estado da campanha excede 128 MiB.');
  const { state } = readRecovery(snapshot);
  const file = await open(path, 'wx', 0o600);
  try {
    try {
      let total = MAGIC.length + 32;
      const write = async (data: Buffer): Promise<void> => {
        total += 4 + data.length;
        if (total > MAX_BACKUP) throw new TableError('A cópia com pacotes excede 8 GiB.');
        const size = Buffer.alloc(4);
        size.writeUInt32BE(data.length);
        await file.writeFile(size);
        await file.writeFile(data);
      };
      await file.writeFile(MAGIC);
      await file.writeFile(Buffer.from(sha256Hex(bytes), 'hex'));
      await write(bytes);
      const signal = new AbortController().signal;
      await visitPackages(state, async (hash, limit) => {
        const asset = await store.openDownload(hash, signal);
        if (!asset) throw new TableError('Arquivo de pacote ausente. Reinstale a revisão e confira a arte.');
        try {
          if (asset.size > limit) invalid();
          const data = await asset.read(0, asset.size);
          if (sha256Hex(data) !== hash) invalid();
          await write(data);
          return data;
        } finally { await asset.close(); }
      });
      await file.sync();
    } finally { await file.close(); }
  } catch (error) {
    await rm(path, { force: true });
    throw error;
  }
}

async function readExactly(file: FileHandle, position: number, size: number): Promise<Buffer> {
  const data = Buffer.allocUnsafe(size);
  let offset = 0;
  while (offset < size) {
    const { bytesRead } = await file.read(data, offset, size - offset, position + offset);
    if (!bytesRead) invalid();
    offset += bytesRead;
  }
  return data;
}

/** Prévia sem gravações. Na confirmação, o digest fixa o estado e, por seus
 * hashes transitivos, todos os bytes autorizados. Reconfere cada bloco. */
export async function readStudioBackup(path: string, store: AssetStore, confirmedDigest?: string): Promise<BackupPreview> {
  const file = await open(path, 'r');
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size > MAX_BACKUP) invalid();
    let offset = 0;
    const take = async (size: number): Promise<Buffer> => {
      if (!size || offset + size > info.size) invalid();
      const data = await readExactly(file, offset, size);
      offset += size;
      return data;
    };
    const block = async (limit: number): Promise<Buffer> => {
      const size = (await take(4)).readUInt32BE();
      if (size > limit) invalid();
      return take(size);
    };
    if (!(await take(MAGIC.length)).equals(MAGIC)) invalid();
    const digest = (await take(32)).toString('hex');
    const snapshot = await block(MAX_STATE);
    if (sha256Hex(snapshot) !== digest || (confirmedDigest !== undefined && confirmedDigest !== digest)) invalid();
    const { state, exportedAt } = readRecovery(snapshot.toString('utf8'));
    const signal = new AbortController().signal;
    const images = await visitPackages(state, async (hash, limit) => {
      const bytes = await block(limit);
      if (sha256Hex(bytes) !== hash) invalid();
      if (confirmedDigest !== undefined) {
        if (store.has(hash)) {
          const current = await store.openDownload(hash, signal);
          try {
            if (!current || current.size !== bytes.length || !(await current.read(0, current.size)).equals(bytes)) {
              throw new TableError('Arquivo danificado no cache local: ' + hash);
            }
          } finally { await current?.close(); }
        } else store.put(bytes, hash);
      }
      return bytes;
    });
    if (offset !== info.size || (await file.stat()).size !== offset) invalid();
    const packages = state.compendiumPackages ?? [];
    const included = new Set(packages.flatMap(pkg => pkg.shards));
    const details = [
      new Date(exportedAt).toLocaleString('pt-BR'),
      'Pacotes ativos incluídos (' + String(packages.length) + '), com ' + String(images.size) + ' imagem(ns).',
      ...packages.map(pkg => pkg.title + ' · ' + pkg.version + ' · ' + pkg.revision.slice(0, 12)),
      recoveryDetails(state, hash => included.has(hash) || images.has(hash) || store.has(hash)),
    ].join('\n');
    return { state, details, digest };
  } finally { await file.close(); }
}
