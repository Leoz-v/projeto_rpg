import { describe, expect, it } from 'vitest';
import type { WorldLabAssetEntry } from '../render/modelScalePolicy';
import { computePlacedWorldBounds } from '../render/surfaceStacking';
import { resolveWallSnap, type WallSupportCandidate } from '../render/wallDecoration';
import { TILE_SIZE_METERS } from '../terrain/constants';
import { VOID_OVERLAY_ID } from '../terrain/materials';
import { pickTerrain } from '../terrain/raycast';
import { TerrainGrid } from '../terrain/terrainGrid';
import { applyCliffBrush, createDefaultCliffSettings } from '../tools/cliffTool';
import { createDefaultSculptSettings, vertexMatchesMask } from '../tools/sculptKernel';
import { escapeHtml, sanitizeHexColor } from '../ui/assetBrowserHelpers';

function makeEntry(overrides: Partial<WorldLabAssetEntry>): WorldLabAssetEntry {
  return {
    key: 'test.prop',
    name: 'Test Prop',
    pack: 'test',
    category: 'prop',
    glbUrl: 'vtt-3d://test.glb',
    unitsPerTile: 1,
    nominalWidthTiles: 1,
    nominalLengthTiles: 1,
    fitFootprint: true,
    anchor: 'AUTHORED',
    ...overrides,
  };
}

describe('HTML & color sanitization helpers', () => {
  it('escapes HTML special characters including quotes and apostrophes', () => {
    const raw = `"><img src=x onerror='document.body.dataset.injected=1'> & "test"`;
    const escaped = escapeHtml(raw);
    expect(escaped).not.toContain('<');
    expect(escaped).not.toContain('>');
    expect(escaped).not.toContain('"');
    expect(escaped).not.toContain("'");
    expect(escaped).toContain('&quot;');
    expect(escaped).toContain('&#39;');
    expect(escaped).toContain('&amp;');
  });

  it('sanitizes hex colors and rejects injection strings', () => {
    expect(sanitizeHexColor('#FF9442', '#000000')).toBe('#ff9442');
    expect(sanitizeHexColor('  #12ab34  ', '#000000')).toBe('#12ab34');
    expect(sanitizeHexColor('"#ff0000" onmouseover="document.body.dataset.injected=1', '#ff9442')).toBe('#ff9442');
    expect(sanitizeHexColor('red', '#ff9442')).toBe('#ff9442');
    expect(sanitizeHexColor(undefined, '#ff9442')).toBe('#ff9442');
  });
});

describe('sculptKernel vertexMatchesMask', () => {
  it('checks all four incident tiles for UNDERLAY and OVERLAY masks, including east/south map edges', () => {
    const grid = new TerrainGrid(4, 4);
    grid.setUnderlay(3, 3, 7);
    grid.setOverlay(3, 3, 105, 1, 0);

    const underlaySettings = { ...createDefaultSculptSettings(), maskMode: 'UNDERLAY' as const, maskMaterialId: 7 };
    expect(vertexMatchesMask(grid, 3, 3, 0, underlaySettings)).toBe(true);
    expect(vertexMatchesMask(grid, 4, 3, 0, underlaySettings)).toBe(true);
    expect(vertexMatchesMask(grid, 3, 4, 0, underlaySettings)).toBe(true);
    expect(vertexMatchesMask(grid, 4, 4, 0, underlaySettings)).toBe(true);
    expect(vertexMatchesMask(grid, 2, 2, 0, underlaySettings)).toBe(false);

    const overlaySettings = { ...createDefaultSculptSettings(), maskMode: 'OVERLAY' as const, maskMaterialId: 105 };
    expect(vertexMatchesMask(grid, 4, 4, 0, overlaySettings)).toBe(true);
    expect(vertexMatchesMask(grid, 3, 4, 0, overlaySettings)).toBe(true);
    expect(vertexMatchesMask(grid, 2, 2, 0, overlaySettings)).toBe(false);
  });
});

describe('cliffTool ERASE mode', () => {
  it('erases material 104 (Dungeon Stone) even when another cliff material is selected', () => {
    const grid = new TerrainGrid(8, 8);
    grid.setOverlay(4, 4, 104, 1, 0);
    const settings = { ...createDefaultCliffSettings(), mode: 'ERASE' as const, materialId: 110, radius: 1 };

    applyCliffBrush(grid, 4, 4, settings);
    expect(grid.getTile(4, 4).overlayId).toBe(0);
  });
});

describe('raycast pickTerrain void cutouts', () => {
  it('skips full and shaped VOID_OVERLAY_ID cutouts unless includeHoles is true', () => {
    const grid = new TerrainGrid(4, 4);
    // Full void tile at (1, 1)
    grid.setOverlay(1, 1, VOID_OVERLAY_ID, 1, 0);
    // Diagonal shaped void tile at (2, 1) (shape 2 covers one triangle half of the tile)
    grid.setOverlay(2, 1, VOID_OVERLAY_ID, 2, 0);

    const downRay = (tileX: number, tileZ: number) => ({
      originX: tileX * TILE_SIZE_METERS,
      originY: 10,
      originZ: tileZ * TILE_SIZE_METERS,
      dirX: 0,
      dirY: -1,
      dirZ: 0,
    });

    // Full void tile is skipped when includeHoles is false, hit when true
    expect(pickTerrain(grid, downRay(1.5, 1.5), { includeHoles: false })).toBeNull();
    expect(pickTerrain(grid, downRay(1.5, 1.5), { includeHoles: true })?.tileX).toBe(1);

    // Shaped diagonal void tile: one corner is void (skipped), opposite corner is solid (hit)
    const hitA = pickTerrain(grid, downRay(2.1, 1.1), { includeHoles: false });
    const hitB = pickTerrain(grid, downRay(2.9, 1.9), { includeHoles: false });
    expect((hitA === null) !== (hitB === null)).toBe(true);
    expect(pickTerrain(grid, downRay(2.1, 1.1), { includeHoles: true })).not.toBeNull();
    expect(pickTerrain(grid, downRay(2.9, 1.9), { includeHoles: true })).not.toBeNull();
  });
});

describe('surfaceStacking computePlacedWorldBounds', () => {
  it('accounts for wall-decor anchorZ offset (localCenterZ) when computing world bounds', () => {
    const grid = new TerrainGrid(8, 8);
    const torchEntry = makeEntry({
      key: 'alderwatch.wall_torch',
      name: 'Wall Torch',
      placementRole: 'wall_decor',
      anchor: 'AUTHORED',
    });

    const bounds = computePlacedWorldBounds(grid, {
      id: 'torch_1',
      entry: torchEntry,
      tileX: 4,
      tileZ: 4,
      rotationDegrees: 0,
      baseScaleX: 1,
      baseScaleY: 1,
      baseScaleZ: 1,
      scaleX: 1,
      scaleY: 1,
      scaleZ: 1,
      yOffsetFeet: 0,
      localMinY: 0.7,
      localCenterZ: 0.4,
      localSizeX: 0.3,
      localSizeY: 0.8,
      localSizeZ: 0.8,
    });

    const anchorWorldZ = 4 * TILE_SIZE_METERS;
    const centerZ = (bounds.minZ + bounds.maxZ) * 0.5;
    expect(centerZ).toBeCloseTo(anchorWorldZ + 0.4, 4);
  });
});

describe('wallDecoration resolveWallSnap on rotated walls', () => {
  it('snaps flush onto the oriented face of a 45-degree wall', () => {
    const wallEntry = makeEntry({
      key: 'alderwatch.curtain_wall',
      name: 'Curtain Wall',
      category: 'architecture',
    });
    const support: WallSupportCandidate = {
      id: 'wall_45',
      entry: wallEntry,
      tileX: 5,
      tileZ: 5,
      rotationDegrees: 45,
      worldHalfX: 1.5, // 1 tile half-length along local X
      worldHalfZ: 0.225, // 0.15 tile half-thickness along local Z
    };

    // Local +Z normal at yaw=45° points toward (+sin 45°, +cos 45°) = (+0.707, +0.707).
    // Cursor slightly outside the +Z face of the 45° wall:
    const cursorX = 5 + 0.3 * Math.SQRT1_2;
    const cursorZ = 5 + 0.3 * Math.SQRT1_2;
    const snap = resolveWallSnap(5, 5, cursorX, cursorZ, 'straight_no_offset', [support]);

    expect(snap.attachedToPropId).toBe('wall_45');
    expect(snap.wallSide).toBe('DIAG');
    expect(snap.rotationDegrees).toBeCloseTo(45, 4);
    expect(snap.tileX).toBeCloseTo(5 + 0.15 * Math.SQRT1_2, 3);
    expect(snap.tileZ).toBeCloseTo(5 + 0.15 * Math.SQRT1_2, 3);
  });
});
