/**
 * Exact ray-vs-heightfield picker for D&D terrain editing.
 *
 * Tests a world-space ray directly against every tile's two triangles (or a fast
 * coarse AABB skip per 8x8 chunk) so vertex/tile hovering and sculpting work cleanly
 * even on steep cliffs and plateaus, without depending on GPU mesh hit-volumes.
 */

import { CHUNK_SIZE, METERS_PER_HEIGHT_UNIT, TILE_SIZE_METERS } from './constants';
import { VOID_OVERLAY_ID } from './materials';
import type { TerrainGrid } from './terrainGrid';
import { getTileShape } from './tileSurface';
import { tileSurfaceContainsOverlay } from '../tools/shapeFitter';

export interface Ray3 {
  originX: number;
  originY: number;
  originZ: number;
  dirX: number;
  dirY: number;
  dirZ: number;
}

export interface TerrainPickHit {
  /** Hit point in world meters */
  readonly worldX: number;
  readonly worldY: number;
  readonly worldZ: number;
  /** Continuous tile coordinates */
  readonly tileFloatX: number;
  readonly tileFloatZ: number;
  /** Integer tile index under cursor */
  readonly tileX: number;
  readonly tileZ: number;
  /** Nearest vertex index under cursor (for vertex sculpting) */
  readonly vertexX: number;
  readonly vertexZ: number;
  /** Distance from ray origin in meters */
  readonly distance: number;
}

/** Möller–Trumbore ray-triangle intersection (returns t > 0 or -1 on miss). */
function intersectTriangle(
  ray: Ray3,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  cx: number,
  cy: number,
  cz: number
): number {
  const e1x = bx - ax;
  const e1y = by - ay;
  const e1z = bz - az;
  const e2x = cx - ax;
  const e2y = cy - ay;
  const e2z = cz - az;

  const px = ray.dirY * e2z - ray.dirZ * e2y;
  const py = ray.dirZ * e2x - ray.dirX * e2z;
  const pz = ray.dirX * e2y - ray.dirY * e2x;

  const det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) < 1e-8) return -1;

  const invDet = 1 / det;
  const tx = ray.originX - ax;
  const ty = ray.originY - ay;
  const tz = ray.originZ - az;

  const u = (tx * px + ty * py + tz * pz) * invDet;
  if (u < -1e-5 || u > 1 + 1e-5) return -1;

  const qx = ty * e1z - tz * e1y;
  const qy = tz * e1x - tx * e1z;
  const qz = tx * e1y - ty * e1x;

  const v = (ray.dirX * qx + ray.dirY * qy + ray.dirZ * qz) * invDet;
  if (v < -1e-5 || u + v > 1 + 1e-5) return -1;

  const t = (e2x * qx + e2y * qy + e2z * qz) * invDet;
  return t > 0 ? t : -1;
}

/**
 * Slab ray-vs-AABB intersection returning entry distance `tMin >= 0`, or `-1` on miss.
 * Returning `tMin` enables front-to-back sorting and early ray pruning.
 */
export function intersectAabb(
  ray: Ray3,
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number
): number {
  let tMin = -Infinity;
  let tMax = Infinity;

  if (Math.abs(ray.dirX) > 1e-8) {
    const inv = 1 / ray.dirX;
    const tx1 = (minX - ray.originX) * inv;
    const tx2 = (maxX - ray.originX) * inv;
    tMin = Math.max(tMin, Math.min(tx1, tx2));
    tMax = Math.min(tMax, Math.max(tx1, tx2));
  } else if (ray.originX < minX || ray.originX > maxX) {
    return -1;
  }

  if (Math.abs(ray.dirY) > 1e-8) {
    const inv = 1 / ray.dirY;
    const ty1 = (minY - ray.originY) * inv;
    const ty2 = (maxY - ray.originY) * inv;
    tMin = Math.max(tMin, Math.min(ty1, ty2));
    tMax = Math.min(tMax, Math.max(ty1, ty2));
  } else if (ray.originY < minY || ray.originY > maxY) {
    return -1;
  }

  if (Math.abs(ray.dirZ) > 1e-8) {
    const inv = 1 / ray.dirZ;
    const tz1 = (minZ - ray.originZ) * inv;
    const tz2 = (maxZ - ray.originZ) * inv;
    tMin = Math.max(tMin, Math.min(tz1, tz2));
    tMax = Math.min(tMax, Math.max(tz1, tz2));
  } else if (ray.originZ < minZ || ray.originZ > maxZ) {
    return -1;
  }

  const entry = Math.max(0, tMin);
  return tMax >= entry ? entry : -1;
}

/** Slab ray-vs-AABB returning `[tEntry, tExit]` (with `tEntry >= 0`) or `null` on miss. */
export function intersectAabbRange(
  ray: Ray3,
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number
): readonly [number, number] | null {
  let tMin = -Infinity;
  let tMax = Infinity;

  if (Math.abs(ray.dirX) > 1e-8) {
    const inv = 1 / ray.dirX;
    const tx1 = (minX - ray.originX) * inv;
    const tx2 = (maxX - ray.originX) * inv;
    tMin = Math.max(tMin, Math.min(tx1, tx2));
    tMax = Math.min(tMax, Math.max(tx1, tx2));
  } else if (ray.originX < minX || ray.originX > maxX) {
    return null;
  }

  if (Math.abs(ray.dirY) > 1e-8) {
    const inv = 1 / ray.dirY;
    const ty1 = (minY - ray.originY) * inv;
    const ty2 = (maxY - ray.originY) * inv;
    tMin = Math.max(tMin, Math.min(ty1, ty2));
    tMax = Math.min(tMax, Math.max(ty1, ty2));
  } else if (ray.originY < minY || ray.originY > maxY) {
    return null;
  }

  if (Math.abs(ray.dirZ) > 1e-8) {
    const inv = 1 / ray.dirZ;
    const tz1 = (minZ - ray.originZ) * inv;
    const tz2 = (maxZ - ray.originZ) * inv;
    tMin = Math.max(tMin, Math.min(tz1, tz2));
    tMax = Math.min(tMax, Math.max(tz1, tz2));
  } else if (ray.originZ < minZ || ray.originZ > maxZ) {
    return null;
  }

  const entry = Math.max(0, tMin);
  return tMax >= entry ? [entry, tMax] : null;
}

export interface TerrainPickOptions {
  /** When true, also raycasts against punched cutout/hole tiles (useful for restoring holes or placing subterranean props). */
  includeHoles?: boolean;
}

interface ChunkCandidate {
  readonly cx: number;
  readonly cz: number;
  readonly tMin: number;
}

export function pickTerrain(grid: TerrainGrid, ray: Ray3, options: TerrainPickOptions = {}): TerrainPickHit | null {
  const includeHoles = options.includeHoles ?? false;
  const candidates: ChunkCandidate[] = [];

  for (let cz = 0; cz < grid.chunksZ; cz++) {
    const startTz = cz * CHUNK_SIZE;
    const endTz = Math.min(grid.length, startTz + CHUNK_SIZE);
    const minZ = startTz * TILE_SIZE_METERS;
    const maxZ = endTz * TILE_SIZE_METERS;
    for (let cx = 0; cx < grid.chunksX; cx++) {
      const startTx = cx * CHUNK_SIZE;
      const endTx = Math.min(grid.width, startTx + CHUNK_SIZE);
      const idx = grid.ensureChunkYBounds(cx, cz);
      const minY = grid.chunkMinYMeters[idx]!;
      const maxY = grid.chunkMaxYMeters[idx]!;

      const tMin = intersectAabb(
        ray,
        startTx * TILE_SIZE_METERS,
        minY - 0.05,
        minZ,
        endTx * TILE_SIZE_METERS,
        maxY + 0.05,
        maxZ
      );
      if (tMin >= 0) {
        candidates.push({ cx, cz, tMin });
      }
    }
  }

  if (candidates.length === 0) {
    return null;
  }

  // Sort hit chunks front-to-back so occluded chunks behind bestT are skipped immediately.
  if (candidates.length > 1) {
    candidates.sort((a, b) => a.tMin - b.tMin);
  }

  let bestT = Infinity;

  for (let i = 0; i < candidates.length; i++) {
    const cand = candidates[i]!;
    if (cand.tMin >= bestT) break;

    const startTx = cand.cx * CHUNK_SIZE;
    const startTz = cand.cz * CHUNK_SIZE;
    const endTx = Math.min(grid.width, startTx + CHUNK_SIZE);
    const endTz = Math.min(grid.length, startTz + CHUNK_SIZE);

    for (let tz = startTz; tz < endTz; tz++) {
      const z0 = tz * TILE_SIZE_METERS;
      const z1 = (tz + 1) * TILE_SIZE_METERS;
      for (let tx = startTx; tx < endTx; tx++) {
        if (!includeHoles && grid.isHole(tx, tz)) continue;
        const tile = !includeHoles ? grid.getTile(tx, tz) : null;
        const isVoidOverlay = tile !== null && tile.overlayId === VOID_OVERLAY_ID && tile.overlayShape > 0;
        if (isVoidOverlay && tile.overlayShape === 1) continue;
        const voidShape = isVoidOverlay
          ? getTileShape(tile.overlayId, tile.overlayShape, tile.overlayRotation)
          : null;
        const x0 = tx * TILE_SIZE_METERS;
        const x1 = (tx + 1) * TILE_SIZE_METERS;
        const ySW = grid.getHeight(tx, tz) * METERS_PER_HEIGHT_UNIT;
        const ySE = grid.getHeight(tx + 1, tz) * METERS_PER_HEIGHT_UNIT;
        const yNW = grid.getHeight(tx, tz + 1) * METERS_PER_HEIGHT_UNIT;
        const yNE = grid.getHeight(tx + 1, tz + 1) * METERS_PER_HEIGHT_UNIT;

        const acceptHit = (t: number): boolean => {
          if (t <= 0 || t >= bestT) return false;
          if (voidShape !== null) {
            const hitU = (ray.originX + ray.dirX * t) / TILE_SIZE_METERS - tx;
            const hitV = (ray.originZ + ray.dirZ * t) / TILE_SIZE_METERS - tz;
            if (tileSurfaceContainsOverlay(voidShape, hitU, hitV)) return false;
          }
          return true;
        };

        const t1 = intersectTriangle(ray, x0, ySW, z0, x0, yNW, z1, x1, yNE, z1);
        if (acceptHit(t1)) bestT = t1;
        const t2 = intersectTriangle(ray, x0, ySW, z0, x1, yNE, z1, x1, ySE, z0);
        if (acceptHit(t2)) bestT = t2;
      }
    }
  }

  if (!Number.isFinite(bestT)) {
    return null;
  }

  const worldX = ray.originX + ray.dirX * bestT;
  const worldY = ray.originY + ray.dirY * bestT;
  const worldZ = ray.originZ + ray.dirZ * bestT;
  const tileFloatX = worldX / TILE_SIZE_METERS;
  const tileFloatZ = worldZ / TILE_SIZE_METERS;

  const tileX = Math.max(0, Math.min(grid.width - 1, Math.floor(tileFloatX)));
  const tileZ = Math.max(0, Math.min(grid.length - 1, Math.floor(tileFloatZ)));
  const vertexX = Math.max(0, Math.min(grid.width, Math.round(tileFloatX)));
  const vertexZ = Math.max(0, Math.min(grid.length, Math.round(tileFloatZ)));

  return {
    worldX,
    worldY,
    worldZ,
    tileFloatX,
    tileFloatZ,
    tileX,
    tileZ,
    vertexX,
    vertexZ,
    distance: bestT,
  };
}
