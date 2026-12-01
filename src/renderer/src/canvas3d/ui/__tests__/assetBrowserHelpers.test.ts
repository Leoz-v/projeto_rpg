import { describe, expect, it } from 'vitest';
import type { WorldLabAssetEntry } from '../../render/assetManager';
import {
  computeAnchoredScrollTop,
  countAssetsByPack,
  filterCatalogAssets,
  getAvailableCategories,
  getCycledAsset,
  pushRecentAssetKey,
} from '../assetBrowserHelpers';

function makeEntry(overrides: Partial<WorldLabAssetEntry> & { key: string; name: string }): WorldLabAssetEntry {
  return {
    pack: 'dungeon',
    glbUrl: `/local-assets/models/${overrides.key}.glb`,
    unitsPerTile: 1,
    nominalWidthTiles: 1,
    nominalLengthTiles: 1,
    fitFootprint: false,
    anchor: 'AUTHORED',
    category: 'prop',
    ...overrides,
  };
}

const SAMPLE_ENTRIES: WorldLabAssetEntry[] = [
  makeEntry({ key: 'dungeon/wall_stone_01', name: 'Wall Stone 01', pack: 'dungeon', category: 'architecture' }),
  makeEntry({
    key: 'dungeon/wall_torch',
    name: 'Wall Torch',
    pack: 'dungeon',
    category: 'prop',
    placementRole: 'wall_decor',
    hasAnimation: true,
  }),
  makeEntry({ key: 'nature/pine_tree_01', name: 'Pine Tree 01', pack: 'nature', category: 'nature' }),
  makeEntry({ key: 'nature/oak_stump', name: 'Oak Stump', pack: 'nature', category: 'nature' }),
  makeEntry({ key: 'creatures/goblin_scout', name: 'Goblin Scout', pack: 'creatures', category: 'creature' }),
];

describe('assetBrowserHelpers', () => {
  it('supports multi-token search across name, key, pack, and category', () => {
    const res = filterCatalogAssets(SAMPLE_ENTRIES, {
      pack: 'ALL',
      category: 'ALL',
      role: 'ALL',
      search: 'stone wall',
    });
    expect(res.map((e) => e.key)).toEqual(['dungeon/wall_stone_01']);

    const byPackAndCategory = filterCatalogAssets(SAMPLE_ENTRIES, {
      pack: 'ALL',
      category: 'ALL',
      role: 'ALL',
      search: 'nature pine',
    });
    expect(byPackAndCategory.map((e) => e.key)).toEqual(['nature/pine_tree_01']);
  });

  it('filters by pack, category, and wall/anim role', () => {
    expect(
      filterCatalogAssets(SAMPLE_ENTRIES, {
        pack: 'dungeon',
        category: 'architecture',
        role: 'ALL',
        search: '',
      }).map((e) => e.key)
    ).toEqual(['dungeon/wall_stone_01']);

    expect(
      filterCatalogAssets(SAMPLE_ENTRIES, {
        pack: 'ALL',
        category: 'ALL',
        role: 'WALL',
        search: '',
      }).map((e) => e.key)
    ).toEqual(['dungeon/wall_torch']);
  });

  it('counts assets per pack and lists available categories in canonical order', () => {
    const counts = countAssetsByPack(SAMPLE_ENTRIES);
    expect(counts.get('dungeon')).toBe(2);
    expect(counts.get('nature')).toBe(2);
    expect(counts.get('creatures')).toBe(1);

    expect(getAvailableCategories(SAMPLE_ENTRIES, 'ALL')).toEqual([
      'architecture',
      'nature',
      'prop',
      'creature',
    ]);
    expect(getAvailableCategories(SAMPLE_ENTRIES, 'dungeon')).toEqual(['architecture', 'prop']);
  });

  it('cycles previous and next assets with wrap-around', () => {
    expect(getCycledAsset([], null, 1)).toBeNull();
    expect(getCycledAsset(SAMPLE_ENTRIES, null, 1)?.index).toBe(0);
    expect(getCycledAsset(SAMPLE_ENTRIES, null, -1)?.index).toBe(SAMPLE_ENTRIES.length - 1);
    expect(getCycledAsset(SAMPLE_ENTRIES, 'dungeon/wall_stone_01', -1)?.index).toBe(
      SAMPLE_ENTRIES.length - 1
    );
    expect(getCycledAsset(SAMPLE_ENTRIES, 'creatures/goblin_scout', 1)?.index).toBe(0);
    expect(getCycledAsset(SAMPLE_ENTRIES, 'dungeon/wall_stone_01', 1)?.entry.key).toBe('dungeon/wall_torch');
  });

  it('deduplicates and caps recent asset keys', () => {
    let recent: string[] = [];
    recent = pushRecentAssetKey(recent, 'a', 3);
    recent = pushRecentAssetKey(recent, 'b', 3);
    recent = pushRecentAssetKey(recent, 'c', 3);
    recent = pushRecentAssetKey(recent, 'a', 3);
    expect(recent).toEqual(['a', 'c', 'b']);

    recent = pushRecentAssetKey(recent, 'd', 3);
    expect(recent).toEqual(['d', 'a', 'c']);
  });

  it('compensates inspector scrollTop when content above library changes height', () => {
    expect(computeAnchoredScrollTop(400, 520, 680)).toBe(560);
    expect(computeAnchoredScrollTop(400, 680, 520)).toBe(240);
    expect(computeAnchoredScrollTop(50, 680, 520)).toBe(0);
    expect(computeAnchoredScrollTop(0, 520, 680)).toBe(0);
    expect(computeAnchoredScrollTop(300, 520, 520)).toBe(300);
  });
});
