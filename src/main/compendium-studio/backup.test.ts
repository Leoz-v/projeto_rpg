import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, expect, it } from 'vitest';
import { AssetStore } from '../assets/store';
import { CampaignDb } from '../db/campaign-db';
import { CampaignLibrary } from '../db/library';
import { AppDb } from '../db/app-db';
import { StudioLibrary } from '../db/studio-library';
import { readStudioBackup, writeStudioBackup } from './backup';
import { prepareStudioRevision } from './prepare';
import { installStudioAssets, readStudioPackage } from './reader';
import { StudioPackageResolver } from './resolver';

const dirs: string[] = [];
afterEach(async () => {
  for (const path of dirs.splice(0)) await rm(path, { recursive: true, force: true });
});

async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), 'studio-backup-'));
  dirs.push(dir);
  const manifest = fileURLToPath(new URL('./fixtures/v2-artwork/manifest.json', import.meta.url));
  const { library: pkg } = await readStudioPackage(manifest);
  const database = join(dir, 'studio.db');
  const assets = join(dir, 'source');
  const images = await installStudioAssets(manifest, pkg.assetPaths, assets);
  const library = StudioLibrary.open(database);
  try { library.install(pkg, 1, images); } finally { library.close(); }
  const descriptor = prepareStudioRevision(database, pkg.revision, assets);
  const campaign = CampaignDb.create(':memory:', { id: randomUUID(), name: 'Teste' }, 1);
  const state = { ...campaign.load(), compendiumPackages: [descriptor] };
  campaign.close();
  const snapshot = JSON.stringify({ format: 'vtt-campaign-recovery', version: 1, exportedAt: new Date().toISOString(), rev: 2, state });
  const source = new AssetStore(assets);
  const target = new AssetStore(join(dir, 'target'));
  const path = join(dir, 'copy.vttbackup');
  return { dir, source, target, path, snapshot, descriptor };
}

it('restores playable rules and deduplicated artwork on an empty installation without the library', async () => {
  const { dir, path, source, target, snapshot, descriptor } = await fixture();
  const unrelated = source.put(Buffer.from('{"unrelated":true}'));
  await writeStudioBackup(path, snapshot, source);
  const preview = await readStudioBackup(path, target);
  expect(preview.details).toContain('4 imagem');
  expect(preview.details).toContain(descriptor.revision.slice(0, 12));
  expect(existsSync(join(dir, 'target'))).toBe(false);
  const confirmed = await readStudioBackup(path, target, preview.digest);
  expect((await readStudioBackup(path, target, preview.digest)).state).toEqual(confirmed.state);
  const app = AppDb.open(join(dir, 'app.db'));
  try {
    const library = new CampaignLibrary(app, join(dir, 'campaigns'));
    const id = library.restoreCopy(confirmed.state);
    expect(id).not.toBe(confirmed.state.campaign.id);
    const copy = library.open({ kind: 'existing', id });
    try {
      const state = copy.restored;
      if (!state) throw new Error('Missing saved copy');
      expect(state.compendiumPackages).toEqual([descriptor]);
      const resolver = new StudioPackageResolver();
      await resolver.prepare(state, hash => Promise.resolve(target.read(hash)?.bytes));
      expect(resolver.entries(state)).toHaveLength(3);
      const hashes = [...resolver.assetHashes(state)];
      expect(hashes).toHaveLength(4);
      for (const hash of hashes) expect(target.read(hash)).toEqual(source.read(hash));
      expect(target.has(unrelated.sha256)).toBe(false);
    } finally { copy.close(); }
  } finally { app.close(); }
});

it('rejects changed previews, corrupted frames, extra data, truncation and oversized lengths', async () => {
  const { dir, path, source, target, snapshot } = await fixture();
  await writeStudioBackup(path, snapshot, source);
  const original = await readFile(path);
  const preview = await readStudioBackup(path, target);
  const other = join(dir, 'other.vttbackup');
  await writeStudioBackup(other, snapshot.replace('Teste', 'Outra'), source);
  await expect(readStudioBackup(other, target, preview.digest)).rejects.toThrow();
  const badLength = Buffer.from(original);
  badLength.writeUInt32BE(0xffffffff, Buffer.byteLength('VTT-BACKUP-1\n') + 32);
  const tampered = Buffer.from(original);
  tampered.writeUInt8(255 - tampered.readUInt8(tampered.length - 1), tampered.length - 1);
  const shard = Buffer.from(original);
  const position = shard.indexOf('Sample gear');
  expect(position).toBeGreaterThan(0);
  shard.write('Other', position);
  for (const bytes of [badLength, shard, tampered, original.subarray(0, -1), Buffer.concat([original, Buffer.from('extra')])]) {
    await writeFile(path, bytes);
    await expect(readStudioBackup(path, target)).rejects.toThrow();
  }
  expect(existsSync(join(dir, 'target'))).toBe(false);
});

it('does not overwrite an existing file or leave a partial backup when source assets are unavailable', async () => {
  const { path, snapshot, target, source } = await fixture();
  await expect(writeStudioBackup(path, snapshot, target)).rejects.toThrow();
  expect(existsSync(path)).toBe(false);
  await writeFile(path, 'original');
  await expect(writeStudioBackup(path, snapshot, source)).rejects.toThrow();
  expect(await readFile(path, 'utf8')).toBe('original');
});
