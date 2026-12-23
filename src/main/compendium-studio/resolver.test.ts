import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadSrdCompendium } from 'rules-engine';
import { installStudioAssets, readStudioPackage } from './reader';
import { prepareStudioRevision } from './prepare';
import { StudioPackageResolver } from './resolver';
import { StudioLibrary } from '../db/studio-library';
import { AssetStore, sha256Hex } from '../assets/store';
import { campaignCompendium } from '../campaign-compendium';

describe('fragmentos de regras de pacotes', () => {
  it('prepara uma revisão sem dados de referência e reconstrói somente regras verificadas', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'studio-rules-'));
    try {
      const manifest = fileURLToPath(new URL('./fixtures/v2/manifest.json', import.meta.url));
      const { library: pkg } = await readStudioPackage(manifest);
      const database = join(dir, 'library.db');
      const library = StudioLibrary.open(database);
      try { library.install(pkg, 1); } finally { library.close(); }
      const assets = join(dir, 'assets');
      const descriptor = prepareStudioRevision(database, pkg.revision, assets);
      expect(descriptor.records).toBe(2);
      expect(descriptor).not.toHaveProperty('entries');
      const store = new AssetStore(assets);
      const resolver = new StudioPackageResolver();
      const state = { compendiumPackages: [descriptor] };
      expect(resolver.ready(state)).toBe(false);
      await resolver.prepare(state, hash => Promise.resolve(store.read(hash)?.bytes));
      expect(resolver.ready(state)).toBe(true);
      const entries = resolver.entries(state);
      expect(entries.every(entry => resolver.revisionOf(entry.definition) === descriptor.revision)).toBe(true);
      expect(resolver.revisionOf({ ...entries[0]?.definition })).toBeUndefined();
      expect(entries.map(entry => entry.kind)).toEqual(expect.arrayContaining(['item', 'spell']));
      const merged = campaignCompendium(loadSrdCompendium(), {}, entries);
      expect(merged.items.some(item => item.name === 'Sample gear')).toBe(true);
      expect(merged.spells.some(spell => spell.name === 'Sample spell')).toBe(true);
      const corrupted = new StudioPackageResolver();
      await expect(corrupted.prepare(state, () => Promise.resolve(Buffer.from('fake')))).rejects.toThrow('Fragmento');
    } finally { await rm(dir, { recursive: true, force: true }); }
  });
});

it('reconstrói arte verificada, pesos de variantes e rejeita arte sem regra', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'studio-artwork-'));
  try {
    const manifest = fileURLToPath(new URL('./fixtures/v2-artwork/manifest.json', import.meta.url));
    const { library: pkg } = await readStudioPackage(manifest);
    const database = join(dir, 'library.db');
    const assets = join(dir, 'assets');
    const images = await installStudioAssets(manifest, pkg.assetPaths, assets);
    const library = StudioLibrary.open(database);
    try {
      library.install(pkg, 1, images);
      const folder=library.browse({revision:pkg.revision,folder:'fixture_child',query:'',page:0});
      expect(folder.entries.map(entry=>entry.name)).toEqual(['Sample table']);
      expect(folder.folderTrail?.map(entry=>entry.name)).toEqual(['Sample folder','Nested folder']);
      expect(library.detail({revision:pkg.revision,id:'fixture_unique_table'}).nativeAction?.kind).toBe('unsupported');
    } finally { library.close(); }
    const descriptor = prepareStudioRevision(database, pkg.revision, assets);
    expect(descriptor.records).toBe(3);
    const store = new AssetStore(assets);
    const resolver = new StudioPackageResolver();
    const state = { compendiumPackages: [descriptor] };
    await resolver.prepare(state, hash => Promise.resolve(store.read(hash)?.bytes));
    const creature = resolver.entries(state).find(entry => entry.kind === 'creature');
    expect(creature).toBeDefined();
    if (!creature) throw new Error('Criatura ausente.');
    const artwork = resolver.artwork(state, 'creature', creature.definition.id);
    expect(artwork?.variants).toHaveLength(3);
    expect(artwork?.variants?.[1]).toBe(artwork?.variants?.[2]);
    // Normalized name fallback lets SRD / custom entries inherit active Studio package icons
    expect(resolver.artwork(state, 'creature', 'non_studio_id', '  ' + creature.definition.name.toUpperCase() + '  ')).toEqual(artwork);
    expect(resolver.artwork(state, 'creature', 'non_studio_id', 'Unknown Name')).toBeUndefined();
    expect(new Set(resolver.assetHashes(state)).size).toBe(4);
    expect([...resolver.assetHashes({ compendiumPackages: [] })]).toEqual([]);
    const bytes = store.read(descriptor.shards[0] ?? '')?.bytes;
    if (!bytes) throw new Error('Fragmento ausente.');
    const parsed = JSON.parse(bytes.toString('utf8')) as { artwork: Record<string, unknown> };
    parsed.artwork['creature:absent'] = artwork;
    const bad = Buffer.from(JSON.stringify(parsed));
    const changed = { ...descriptor, shards: [sha256Hex(bad)], bytes: bad.length };
    await expect(new StudioPackageResolver().prepare({ compendiumPackages: [changed] }, () => Promise.resolve(bad))).rejects.toThrow('Apresentação');
  } finally { await rm(dir, { recursive: true, force: true }); }
});
