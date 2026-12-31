import { TERRAIN_MATERIALS } from '../terrain/materials';
import { TILE_AUTO_GENERATED, TILE_AUTO_SEED, type TerrainGrid, type TileData } from '../terrain/terrainGrid';
import { getShapeById } from '../terrain/tileSurface';
import {
  fitRs2Topology, harmonizeRs2Neighborhood, parseTileCoordKey, sampleMaskProbes, tileCoordKey,
  tileSurfaceContainsOverlay, TOPOLOGY_PROBES, type ShapeFit, type TileCoord2D,
} from './shapeFitter';
import { applyAutoTilePlacement, isSeedTile, lockManualAutoMetadata, solveAutoTileNeighborhoodBatch } from './terrainAutoTiler';

const materialsById = new Map(TERRAIN_MATERIALS.map(m => [m.id, m]));

function solveOnGrid(grid: TerrainGrid, points: TileCoord2D[], material: number | null): number {
  // Continue border seeds into the virtual tiles outside this finite map, including the current stroke.
  const overrides = new Set(points.map(p => p.z * grid.width + p.x));
  const solution = solveAutoTileNeighborhoodBatch(materialsById, 0, points, material, (_, x, z) => {
    const tx = Math.max(0, Math.min(grid.width - 1, x));
    const tz = Math.max(0, Math.min(grid.length - 1, z));
    const tile = { ...grid.getTile(tx, tz), flags: 0 };
    if ((tx !== x || tz !== z) && material !== null && overrides.has(tz * grid.width + tx)) {
      tile.autoMetadata = material ? TILE_AUTO_SEED : 0;
      tile.overlayId = material;
    }
    return tile;
  });
  let changed = 0;
  for (const [key, placement] of solution.tiles) {
    const { x, z } = parseTileCoordKey(key);
    if (!grid.inTileBounds(x, z)) continue;
    const next = applyAutoTilePlacement({ ...grid.getTile(x, z), flags: 0 }, placement);
    if (grid.setTileFull(x, z, next)) changed++;
  }
  return changed;
}

export function autoPaintOverlaySeeds(
  grid: TerrainGrid, seedCoords: readonly { tx: number; tz: number }[], materialId: number,
): number {
  const points = seedCoords.filter(p => grid.inTileBounds(p.tx, p.tz)).map(p => ({ x: p.tx, z: p.tz }));
  return solveOnGrid(grid, points, materialId);
}

export function resolveAllAutoSeeds(grid: TerrainGrid): number {
  const points: TileCoord2D[] = [];
  for (let z = 0; z < grid.length; z++) {
    for (let x = 0; x < grid.width; x++) {
      if (grid.getTile(x, z).autoMetadata & (TILE_AUTO_SEED | TILE_AUTO_GENERATED)) points.push({ x, z });
    }
  }
  return solveOnGrid(grid, points, null);
}

export function paintManualOverlay(
  grid: TerrainGrid,
  tx: number,
  tz: number,
  overlayId: number,
  shape: number,
  rotation: number
): boolean {
  if (!grid.inTileBounds(tx, tz)) return false;
  const old = grid.getTile(tx, tz);
  const authoredUnderlay = grid.getAuthoredUnderlay(tx, tz);
  return grid.setTileFull(tx, tz, {
    underlayId: authoredUnderlay,
    overlayId,
    overlayShape: overlayId === 0 ? 0 : shape,
    overlayRotation: overlayId === 0 ? 0 : rotation & 3,
    autoMetadata: overlayId === 0 ? 0 : lockManualAutoMetadata(old.autoMetadata),
    autoBaseUnderlayId: 0,
  });
}

/**
 * Fits a continuous spatial mask across a region of tiles using the 37-probe
 * Lost-City RS2 shape fitter + overlap-guarded shared-edge harmonizer.
 */
export function fitContinuousMaskToOverlays(
  grid: TerrainGrid,
  materialId: number,
  contains: (worldTileX: number, worldTileZ: number) => boolean,
  options: {
    minTx?: number;
    minTz?: number;
    maxTx?: number;
    maxTz?: number;
    spillCost?: number;
    lockCenter?: boolean;
    preserveExisting?: boolean;
    mergeSameMaterial?: boolean;
    markAsSeeds?: boolean;
  } = {}
): number {
  const minTx = Math.max(0, options.minTx ?? 0);
  const minTz = Math.max(0, options.minTz ?? 0);
  const maxTx = Math.min(grid.width - 1, options.maxTx ?? grid.width - 1);
  const maxTz = Math.min(grid.length - 1, options.maxTz ?? grid.length - 1);
  const spillCost = options.spillCost ?? 1.35;
  const lockCenter = options.lockCenter ?? false;
  const boundaryScale = lockCenter ? 4 : 16;

  const targets = new Map<string, boolean[]>();
  const starting = new Map<string, ShapeFit>();
  const materials = new Map<string, number>();
  const centerCovered = new Set<string>();

  for (let tz = minTz; tz <= maxTz; tz++) {
    for (let tx = minTx; tx <= maxTx; tx++) {
      const existing = grid.getTile(tx, tz);
      if (options.preserveExisting && existing.overlayId !== 0 && existing.overlayId !== materialId) {
        continue;
      }
      const target = sampleMaskProbes(tx, tz, contains);
      if (!target.some(Boolean)) continue;
      // A moving cliff brush adds coverage. Its trailing edge must not cut
      // a new border through the previous stamp or demote an authored seed.
      const merge = options.mergeSameMaterial && existing.overlayId === materialId;
      if (merge) {
        const shape = getShapeById(existing.overlayShape, existing.overlayRotation);
        TOPOLOGY_PROBES.forEach(({ u, v }, i) => {
          target[i] ||= tileSurfaceContainsOverlay(shape, u, v);
        });
      }
      const fit = fitRs2Topology(target, spillCost, lockCenter, boundaryScale);
      if (fit.shape === 0) continue;
      const k = tileCoordKey(tx, tz);
      targets.set(k, target);
      starting.set(k, fit);
      materials.set(k, materialId);
      if ((merge && isSeedTile(existing.autoMetadata)) || contains(tx + 0.5, tz + 0.5)) {
        centerCovered.add(k);
      }
    }
  }

  const aligned = harmonizeRs2Neighborhood(targets, starting, materials, spillCost);

  let changed = 0;
  for (const [k, fit] of aligned) {
    if (fit.shape === 0) continue;
    const { x: tx, z: tz } = parseTileCoordKey(k);
    const old = grid.getTile(tx, tz);
    const isSeed = options.markAsSeeds ? centerCovered.has(k) : false;
    const meta = isSeed ? TILE_AUTO_SEED : TILE_AUTO_GENERATED;
    const next: TileData = {
      underlayId: old.underlayId,
      overlayId: materialId,
      overlayShape: fit.shape,
      overlayRotation: fit.rotation,
      autoMetadata: meta,
      autoBaseUnderlayId: old.autoBaseUnderlayId,
    };
    if (grid.setTileFull(tx, tz, next)) changed++;
  }
  return changed;
}
