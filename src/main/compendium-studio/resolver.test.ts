import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadSrdCompendium } from 'rules-engine';
import { readStudioPackage } from './reader';
import { prepareStudioRevision } from './prepare';
import { StudioPackageResolver } from './resolver';
import { StudioLibrary } from '../db/studio-library';
import { AssetStore } from '../assets/store';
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
      expect(entries.map(entry => entry.kind)).toEqual(expect.arrayContaining(['item', 'spell']));
      const merged = campaignCompendium(loadSrdCompendium(), {}, entries);
      expect(merged.items.some(item => item.name === 'Sample gear')).toBe(true);
      expect(merged.spells.some(spell => spell.name === 'Sample spell')).toBe(true);
      const corrupted = new StudioPackageResolver();
      await expect(corrupted.prepare(state, () => Promise.resolve(Buffer.from('fake')))).rejects.toThrow('Fragmento');
    } finally { await rm(dir, { recursive: true, force: true }); }
  });
});
