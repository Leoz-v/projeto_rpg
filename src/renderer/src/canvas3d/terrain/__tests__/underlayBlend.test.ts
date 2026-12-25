import { describe, expect, it } from 'vitest';
import { buildChunkMesh, getUnderlayBlendTable } from '../meshBuilder';
import { getMaterial } from '../materials';
import { TerrainGrid, TILE_AUTO_UNDERLAY_OVERRIDE } from '../terrainGrid';
import { DEFAULT_UNDERLAY_BLEND, normalizeUnderlayBlend, scaleUnderlayVariation, underlayBlendOffsets, UNDERLAY_BLEND_PRESETS } from '../underlayBlend';
import { gridFromMapDocument, interiorGridFromMapDocument, parseMapDocument, serializeMapDocument } from '../../map/mapDocument';

function mixedGrid() {
  const grid = new TerrainGrid(32, 24);
  for (let z = 0; z < grid.length; z++) for (let x = 16; x < grid.width; x++) grid.setUnderlay(x, z, 3);
  return grid;
}

describe('terrain base blend appearance', () => {
  it('retains exact classic offsets and bounds invalid imported controls', () => {
    expect(underlayBlendOffsets(DEFAULT_UNDERLAY_BLEND)).toEqual([-4, 5]);
    expect(underlayBlendOffsets({ windowSize: 5, strength: 100 })).toEqual([-2, 2]);
    expect(normalizeUnderlayBlend(undefined)).toEqual(DEFAULT_UNDERLAY_BLEND);
    expect(normalizeUnderlayBlend({ windowSize: 1000, strength: -9 })).toEqual({ windowSize: 21, strength: 0 });
    expect(normalizeUnderlayBlend({ windowSize: '4', strength: Infinity })).toEqual(DEFAULT_UNDERLAY_BLEND);
  });

  it('produces materially distinct width and strength without geometry or authored-ID changes', () => {
    const grid = mixedGrid();
    const table = getUnderlayBlendTable(grid);
    const material = getMaterial(1);
    const noBlend = table.query(12, 9, material, { windowSize: 1, strength: 100 });
    expect(noBlend).toEqual({ r: material.r, g: material.g, b: material.b, variation: material.colorVariation });
    const wide = table.query(12, 9, material, { windowSize: 17, strength: 100 });
    const classic = table.query(12, 9, material);
    const subtle = table.query(12, 9, material, { windowSize: 17, strength: 50 });
    expect(wide).not.toEqual(classic);
    expect(subtle.r).toBeCloseTo((wide.r + material.r) / 2);
    expect(subtle.g).toBeCloseTo((wide.g + material.g) / 2);
    const tiles = grid.toSnapshot().underlays;
    const original = buildChunkMesh(grid, 1, 1);
    const buffers = UNDERLAY_BLEND_PRESETS.map(preset => {
      grid.setUnderlayBlend(preset);
      const mesh = buildChunkMesh(grid, 1, 1);
      expect(mesh.positions).toEqual(original.positions);
      expect(mesh.indices).toEqual(original.indices);
      expect(mesh.normals).toEqual(original.normals);
      expect(grid.toSnapshot().underlays).toEqual(tiles);
      return Array.from(mesh.colorsAlbedo).join(',');
    });
    expect(new Set(buffers).size).toBe(UNDERLAY_BLEND_PRESETS.length);
    expect(getUnderlayBlendTable(grid)).toBe(table);
    grid.setUnderlayBlend(DEFAULT_UNDERLAY_BLEND);
    expect(buildChunkMesh(grid, 1, 1).colorsAlbedo).toEqual(original.colorsAlbedo);
  });

  it('varies procedural tone and spatial scale independently of material blending', () => {
    const grid = new TerrainGrid(16, 16);
    const variation = getMaterial(1).colorVariation;
    expect(scaleUnderlayVariation(variation, DEFAULT_UNDERLAY_BLEND)).toBe(variation);
    const base = buildChunkMesh(grid, 0, 0);
    const settings = { ...DEFAULT_UNDERLAY_BLEND, variationStrength: 180, patchScale: 65 };
    const scaled = scaleUnderlayVariation(variation, settings);
    expect(scaled.macroLightness).toBeCloseTo(variation.macroLightness * 1.8);
    expect(scaled.macroScaleTiles).toBeCloseTo(variation.macroScaleTiles * 0.65);
    grid.setUnderlayBlend(settings);
    const organic = buildChunkMesh(grid, 0, 0);
    expect(organic.colorsAlbedo).not.toEqual(base.colorsAlbedo);
    expect(organic.positions).toEqual(base.positions);
    grid.setUnderlayBlend({ ...DEFAULT_UNDERLAY_BLEND, variationStrength: 0 });
    const uniform = buildChunkMesh(grid, 0, 0);
    expect(uniform.colorsAlbedo).not.toEqual(organic.colorsAlbedo);
    expect(normalizeUnderlayBlend({ ...DEFAULT_UNDERLAY_BLEND, variationStrength: 999, patchScale: 0 })).toEqual({ ...DEFAULT_UNDERLAY_BLEND, variationStrength: 200, patchScale: 25 });
    expect(normalizeUnderlayBlend({ ...DEFAULT_UNDERLAY_BLEND, variationStrength: 100, patchScale: 100 })).toEqual(DEFAULT_UNDERLAY_BLEND);
  });

  it('does not recolor a full shaped overlay when the base blend changes', () => {
    const grid = mixedGrid();
    for (let z = 8; z < 16; z++) for (let x = 8; x < 16; x++) {
      grid.setTileFull(x, z, { underlayId: 1, overlayId: 102, overlayShape: 1, overlayRotation: 0, autoMetadata: 0, autoBaseUnderlayId: 0 });
    }
    const before = buildChunkMesh(grid, 1, 1);
    grid.setUnderlayBlend({ windowSize: 21, strength: 0, variationStrength: 200, patchScale: 25 });
    expect(buildChunkMesh(grid, 1, 1).colorsAlbedo).toEqual(before.colorsAlbedo);
  });

  it('invalidates every affected chunk on a wider blend, including auto-substrate edits', () => {
    const grid = mixedGrid();
    grid.setUnderlayBlend({ windowSize: 21, strength: 100 });
    grid.dirtyChunks.fill(0);
    grid.setUnderlay(16, 16, 2);
    expect(grid.isChunkDirty(0, 0)).toBe(true);
    expect(grid.isChunkDirty(3, 2)).toBe(true);
    grid.dirtyChunks.fill(0);
    grid.setTileFull(16, 16, { underlayId: 10, overlayId: 101, overlayShape: 1, overlayRotation: 0, autoMetadata: TILE_AUTO_UNDERLAY_OVERRIDE, autoBaseUnderlayId: 2 });
    grid.dirtyChunks.fill(0);
    grid.setUnderlay(16, 16, 3);
    expect(grid.getAuthoredUnderlay(16, 16)).toBe(3);
    expect(grid.isChunkDirty(0, 0)).toBe(true);
    grid.setUnderlayBlend({ windowSize: 21, strength: 0 });
    grid.dirtyChunks.fill(0);
    grid.setUnderlay(16, 16, 1);
    expect(grid.isChunkDirty(0, 0)).toBe(false);
    expect(grid.isChunkDirty(2, 2)).toBe(true);
  });

  it('round-trips separate layer settings without adding fields to old default maps', () => {
    const surface = mixedGrid();
    const cave = new TerrainGrid(32, 24);
    const params = { name: 'Mescla', props: [], showGrid: true as const, shadingMode: 'pbr_shadows' as const, grid: surface, interiorGrid: cave };
    const legacy = parseMapDocument(serializeMapDocument(params));
    expect(legacy.terrain.underlayBlend).toBeUndefined();
    expect(gridFromMapDocument(legacy).underlayBlend).toEqual(DEFAULT_UNDERLAY_BLEND);
    surface.setUnderlayBlend({ windowSize: 17, strength: 70, variationStrength: 175, patchScale: 65 });
    cave.setUnderlayBlend({ windowSize: 3, strength: 0 });
    const doc = parseMapDocument(JSON.parse(JSON.stringify(serializeMapDocument(params))));
    expect(gridFromMapDocument(doc).underlayBlend).toEqual({ windowSize: 17, strength: 70, variationStrength: 175, patchScale: 65 });
    expect(interiorGridFromMapDocument(doc).underlayBlend).toEqual({ windowSize: 3, strength: 0 });
    const invalid = { ...doc, terrain: { ...doc.terrain, underlayBlend: { windowSize: -5, strength: 900 } } };
    expect(parseMapDocument(invalid).terrain.underlayBlend).toEqual({ windowSize: 1, strength: 100 });
    expect(() => parseMapDocument({ ...doc, terrain: { ...doc.terrain, underlays: [] } })).toThrow('solo base (underlays)');
  });
});
