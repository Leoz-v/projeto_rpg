/**
 * 3D walkable ground & floor-model collision for tokens.
 *
 * Computes exact world-space top surfaces of placed floor/platform/plinth/stair/bridge
 * models so tokens automatically rest on top of floor models instead of clipping under
 * them, while keeping `token.elevation` strictly relative to the walkable surface
 * beneath the token (e.g. a 0.5 ft floor slab + 5 ft flying elevation = 5.5 ft world Y,
 * with `token.elevation` remaining 5).
 */

import { isMovementBlocked, type WallSegment } from '../../../../shared/collision';
import { METERS_PER_FOOT, METERS_PER_HEIGHT_UNIT, TILE_SIZE_METERS } from '../terrain/constants';
import { pickTerrain, type Ray3 } from '../terrain/raycast';
import type { TerrainGrid } from '../terrain/terrainGrid';
import { isCaveMouthEntry, isRoofCutawayEntry } from './caveSystem';
import { classifySceneryKind, type SceneryKind, type WorldLabAssetEntry } from './modelScalePolicy';
import {
  buildPropRotationQuaternion,
  computeRotatedAabbHalfExtents,
  type Quat,
  rotateVec3ByQuat,
} from './propTransform';
import { isWallDecorEntry, preservesAuthoredMountHeight } from './wallDecoration';

/** Optional model-local triangle soup + inverse world matrix for exact mesh-level collision. */
export interface MeshCollisionData {
  /** Flat triangle vertices in model-local space: `[ax,ay,az, bx,by,bz, cx,cy,cz, ...]`. */
  readonly triangles: Float32Array;
  /** Column-major 4x4 inverse world matrix mapping world space -> model-local space. */
  readonly invWorldElements: Float32Array;
}

/** Minimal prop data needed to build a walkable ground collider (matches `PlacedAsset`). */
export interface WalkableSurfacePropInput {
  readonly id: string;
  readonly entry: WorldLabAssetEntry;
  readonly roofLayer?: boolean;
  readonly visible?: boolean;
  readonly tileX: number;
  readonly tileZ: number;
  readonly rotationDegrees: number;
  readonly rotationXDegrees?: number;
  readonly rotationZDegrees?: number;
  readonly baseScaleX: number;
  readonly baseScaleY: number;
  readonly baseScaleZ: number;
  readonly scaleX: number;
  readonly scaleY: number;
  readonly scaleZ: number;
  readonly yOffsetFeet: number;
  readonly localMinY: number;
  readonly localSizeX: number;
  readonly localSizeY: number;
  readonly localSizeZ: number;
  readonly mesh?: MeshCollisionData;
}

/** Precomputed world-space collider (AABB broad-phase + OBB fallback + optional exact mesh triangles). */
export interface WalkableSurfaceCollider {
  readonly id: string;
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly centerX: number;
  readonly centerY: number;
  readonly centerZ: number;
  readonly halfX: number;
  readonly halfY: number;
  readonly halfZ: number;
  readonly invQ: Quat;
  readonly mesh?: MeshCollisionData;
  /** True for walls, pillars, doors, windows, and trees that always block horizontal walking. */
  readonly isStructuralBarrier?: boolean;
}

/** Provides active walkable 3D model colliders and blocking obstacles to token geometry & interaction code. */
export interface GroundSurfaceSampler {
  getWalkableSurfaces(): readonly WalkableSurfaceCollider[];
  getBlockingObstacles?(): readonly WalkableSurfaceCollider[];
}

export interface GroundPickHit {
  readonly worldX: number;
  readonly worldY: number;
  readonly worldZ: number;
  readonly distance: number;
}

export type MovementBlockResult =
  | { readonly blocked: false }
  | { readonly blocked: true; readonly reason: 'wall' | 'height' | 'obstacle' };

/** Maximum upward height difference (feet) a token can step/climb onto from its current standing height. */
export const MAX_STEP_UP_FEET = 4.0;
export const MAX_STEP_UP_METERS = MAX_STEP_UP_FEET * METERS_PER_FOOT;

/** Vertical ankle clearance (meters) below which an obstacle's top does not block horizontal movement. */
const OBSTACLE_FOOT_CLEARANCE_METERS = 0.25;

/**
 * Tiny horizontal seam tolerance (2 cm) so multi-tile tokens centered on the seam
 * between two adjacent floor slabs do not fall through sub-millimeter gaps.
 */
const SEAM_EPSILON_METERS = 0.02;

/** Minimum horizontal dimension (meters) for an unlabeled model to count as a walkable surface. */
const MIN_GENERIC_SURFACE_SPAN_METERS = 0.35;

const EXCLUDED_SCENERY_KINDS = new Set<SceneryKind>([
  'ROOF',
  'TREE',
  'SHRUB',
  'GROUND_DETAIL',
  'ENTRANCE',
  'DOOR',
  'WINDOW',
  'WALL',
  'COLUMN',
  'BEAM',
]);

const NON_BLOCKING_OBSTACLE_KINDS = new Set<SceneryKind>([
  'ROOF',
  'ENTRANCE',
  'SHRUB',
  'GROUND_DETAIL',
  'BEAM',
]);

const EXPLICIT_WALKABLE_FLOOR_RE =
  /\b(floor|slab|paving|flagstone|flagstones|lifting_flag|deck|bridge|footbridge|plinth|platform|stage|step|steps|stair|stairs|ramp|doorstone|carpet|rug|ploughed_tile|inspection_grille|shaft_lid|straight_race|scoured_race|silted_race|branch_race|quarter_bend|four_way_race|blind_sump)\b/;

const NON_WALKABLE_PROP_RE =
  /barrel_vault|vault|gable|pantile|saddle_ridge|bellcote|crest|finial|bressummer|corner_return|braced_bay|byre_bay|stall_bay|rack_bay|pier|railing|shoring|cell_grille|wicket|penstock|headwall|recess|bonded_corner|windshaft|cloth_sail|turning_cap|standing_torch|watch_pennant|scarecrow|brazier|lantern|gatepost|chimney|wheat|shoots|hurdle|banner|pennon|signpost|lamp_post/;

const OVERHEAD_OR_CLUTTER_RE =
  /barrel_vault|vault|gable|pantile|saddle_ridge|bellcote|crest|finial|bressummer|wheat|shoots|windshaft|cloth_sail|turning_cap/;

/**
 * Determines whether a placed 3D model should act as a walkable floor/platform surface
 * under tokens, excluding roofs, walls, arches, trees, wall fixtures, FX, and creatures.
 */
export function isWalkableGroundProp(prop: Pick<WalkableSurfacePropInput, 'entry' | 'roofLayer' | 'visible'>): boolean {
  if (prop.visible === false) return false;
  if (prop.roofLayer === true) return false;
  const { entry } = prop;
  if (entry.category === 'fx' || entry.category === 'creature') return false;
  if (entry.placementRole === 'wall_decor') return false;
  if (isWallDecorEntry(entry) || isCaveMouthEntry(entry) || isRoofCutawayEntry(entry)) return false;

  const text = `${entry.key} ${entry.name}`.toLowerCase().replace(/[._-]+/g, ' ');
  if (EXPLICIT_WALKABLE_FLOOR_RE.test(text)) return true;

  if (EXCLUDED_SCENERY_KINDS.has(classifySceneryKind(entry))) return false;
  const rawText = `${entry.key} ${entry.name}`.toLowerCase();
  if (NON_WALKABLE_PROP_RE.test(rawText)) return false;

  return true;
}

/**
 * Determines whether a placed 3D model acts as a solid horizontal obstacle (walls, pillars,
 * closed doors, fences, trees, boulders, barrels, crates, tables, custom solid props) that
 * stops tokens from walking through it. Explicit floor/stair/bridge models are excluded here
 * and governed by the vertical step-up limit instead.
 */
export function isBlockingObstacleProp(prop: Pick<WalkableSurfacePropInput, 'entry' | 'roofLayer' | 'visible'>): boolean {
  if (prop.visible === false) return false;
  if (prop.roofLayer === true) return false;
  const { entry } = prop;
  if (entry.category === 'fx' || entry.category === 'creature') return false;
  if (entry.placementRole === 'wall_decor') return false;
  if (isWallDecorEntry(entry) || isCaveMouthEntry(entry) || isRoofCutawayEntry(entry)) return false;

  const text = `${entry.key} ${entry.name}`.toLowerCase().replace(/[._-]+/g, ' ');
  if (EXPLICIT_WALKABLE_FLOOR_RE.test(text)) return false;

  if (NON_BLOCKING_OBSTACLE_KINDS.has(classifySceneryKind(entry))) return false;
  const rawText = `${entry.key} ${entry.name}`.toLowerCase();
  if (OVERHEAD_OR_CLUTTER_RE.test(rawText)) return false;

  return true;
}

function buildOrientedBoxCollider(
  grid: TerrainGrid,
  prop: WalkableSurfacePropInput,
  layerOffsetY: number,
): WalkableSurfaceCollider | null {
  const sx = Math.abs(prop.baseScaleX * prop.scaleX);
  const sy = Math.abs(prop.baseScaleY * prop.scaleY);
  const sz = Math.abs(prop.baseScaleZ * prop.scaleZ);
  const halfX = prop.localSizeX * sx * 0.5;
  const halfY = prop.localSizeY * sy * 0.5;
  const halfZ = prop.localSizeZ * sz * 0.5;

  if (halfX <= 1e-4 || halfZ <= 1e-4) return null;

  const worldX = prop.tileX * TILE_SIZE_METERS;
  const worldZ = prop.tileZ * TILE_SIZE_METERS;
  const groundY = grid.sampleHeightAtTileCoord(prop.tileX, prop.tileZ) * METERS_PER_HEIGHT_UNIT + layerOffsetY;
  const extraY = prop.yOffsetFeet * METERS_PER_FOOT;

  const rotX = prop.rotationXDegrees ?? 0;
  const rotY = prop.rotationDegrees;
  const rotZ = prop.rotationZDegrees ?? 0;

  const keepAuthoredY = preservesAuthoredMountHeight(prop.entry);
  const centerRelY = keepAuthoredY
    ? (prop.localMinY + prop.localSizeY * 0.5) * sy
    : prop.localSizeY * 0.5 * sy;

  const q = buildPropRotationQuaternion(rotX, rotY, rotZ);
  const centerOffset = rotateVec3ByQuat({ x: 0, y: centerRelY, z: 0 }, q);
  const aabbHalf = computeRotatedAabbHalfExtents(
    prop.localSizeX,
    prop.localSizeY,
    prop.localSizeZ,
    sx,
    sy,
    sz,
    rotX,
    rotY,
    rotZ,
  );

  const centerX = worldX + centerOffset.x;
  const centerY = groundY + extraY + centerOffset.y;
  const centerZ = worldZ + centerOffset.z;

  return {
    id: prop.id,
    minX: centerX - aabbHalf.x,
    maxX: centerX + aabbHalf.x,
    minY: centerY - aabbHalf.y,
    maxY: centerY + aabbHalf.y,
    minZ: centerZ - aabbHalf.z,
    maxZ: centerZ + aabbHalf.z,
    centerX,
    centerY,
    centerZ,
    halfX,
    halfY,
    halfZ,
    invQ: { x: -q.x, y: -q.y, z: -q.z, w: q.w },
    ...(prop.mesh ? { mesh: prop.mesh } : {}),
  };
}

/**
 * Builds a precomputed collider for a placed prop if it is a walkable surface.
 * Uses exact unpadded `halfY` (and real mesh triangles when available) so thin floor slabs
 * and stairs resolve accurately without bounding-box inflation.
 */
export function buildWalkableSurfaceCollider(
  grid: TerrainGrid,
  prop: WalkableSurfacePropInput,
  layerOffsetY = 0,
): WalkableSurfaceCollider | null {
  if (!isWalkableGroundProp(prop)) return null;
  const box = buildOrientedBoxCollider(grid, prop, layerOffsetY);
  if (!box) return null;

  const text = `${prop.entry.key} ${prop.entry.name}`.toLowerCase().replace(/[._-]+/g, ' ');
  const isExplicitFloor = EXPLICIT_WALKABLE_FLOOR_RE.test(text);
  if (!isExplicitFloor && Math.min(box.halfX, box.halfZ) * 2 < MIN_GENERIC_SURFACE_SPAN_METERS) {
    return null;
  }

  return box;
}

/**
 * Builds a precomputed collider for a placed prop if it is a solid blocking obstacle.
 * Flat slab-shaped custom models (height <= 35% of narrowest horizontal span and <= MAX_STEP_UP)
 * are treated as walkable floor/platform surfaces rather than horizontal barriers.
 */
export function buildBlockingObstacleCollider(
  grid: TerrainGrid,
  prop: WalkableSurfacePropInput,
  layerOffsetY = 0,
): WalkableSurfaceCollider | null {
  if (!isBlockingObstacleProp(prop)) return null;
  const box = buildOrientedBoxCollider(grid, prop, layerOffsetY);
  if (!box) return null;
  const height = box.maxY - box.minY;
  if (height <= OBSTACLE_FOOT_CLEARANCE_METERS) return null;

  const minSpan = Math.min(box.halfX, box.halfZ) * 2;
  const kind = classifySceneryKind(prop.entry);
  const isStructuralBarrier =
    kind === 'WALL' || kind === 'COLUMN' || kind === 'DOOR' || kind === 'WINDOW' || kind === 'TREE';
  if (!isStructuralBarrier && minSpan >= MIN_GENERIC_SURFACE_SPAN_METERS && height <= MAX_STEP_UP_METERS && height / minSpan <= 0.35) {
    return null;
  }

  return isStructuralBarrier ? { ...box, isStructuralBarrier: true } : box;
}

/**
 * Exact Möller–Trumbore raycast against model-local triangles using the prop's inverse
 * world matrix. Because `M^-1 * (O + t*D) = M^-1*O + t*(M^-1*D)`, the returned `t` is
 * already in world-space units even under non-uniform scale or mirror (`flipX`).
 */
function intersectRayLocalTriangles(ray: Ray3, mesh: MeshCollisionData, maxT = Infinity): number | null {
  const m = mesh.invWorldElements;
  const ox = m[0]! * ray.originX + m[4]! * ray.originY + m[8]! * ray.originZ + m[12]!;
  const oy = m[1]! * ray.originX + m[5]! * ray.originY + m[9]! * ray.originZ + m[13]!;
  const oz = m[2]! * ray.originX + m[6]! * ray.originY + m[10]! * ray.originZ + m[14]!;

  const dx = m[0]! * ray.dirX + m[4]! * ray.dirY + m[8]! * ray.dirZ;
  const dy = m[1]! * ray.dirX + m[5]! * ray.dirY + m[9]! * ray.dirZ;
  const dz = m[2]! * ray.dirX + m[6]! * ray.dirY + m[10]! * ray.dirZ;

  const tris = mesh.triangles;
  let bestT = maxT;
  let hit = false;

  for (let i = 0; i + 8 < tris.length; i += 9) {
    const ax = tris[i]!;
    const ay = tris[i + 1]!;
    const az = tris[i + 2]!;
    const e1x = tris[i + 3]! - ax;
    const e1y = tris[i + 4]! - ay;
    const e1z = tris[i + 5]! - az;
    const e2x = tris[i + 6]! - ax;
    const e2y = tris[i + 7]! - ay;
    const e2z = tris[i + 8]! - az;

    const px = dy * e2z - dz * e2y;
    const py = dz * e2x - dx * e2z;
    const pz = dx * e2y - dy * e2x;

    const det = e1x * px + e1y * py + e1z * pz;
    if (Math.abs(det) < 1e-8) continue;

    const invDet = 1 / det;
    const tx = ox - ax;
    const ty = oy - ay;
    const tz = oz - az;

    const u = (tx * px + ty * py + tz * pz) * invDet;
    if (u < -1e-4 || u > 1 + 1e-4) continue;

    const qx = ty * e1z - tz * e1y;
    const qy = tz * e1x - tx * e1z;
    const qz = tx * e1y - ty * e1x;

    const v = (dx * qx + dy * qy + dz * qz) * invDet;
    if (v < -1e-4 || u + v > 1 + 1e-4) continue;

    const t = (e2x * qx + e2y * qy + e2z * qz) * invDet;
    if (t >= 0 && t < bestT) {
      bestT = t;
      hit = true;
    }
  }

  return hit ? bestT : null;
}

/** Slab ray-vs-oriented-box intersection in collider local space; returns entry distance `t >= 0` or `null`. */
function intersectRayCollider(ray: Ray3, c: WalkableSurfaceCollider, xzPad = 0): number | null {
  const localOrigin = rotateVec3ByQuat(
    {
      x: ray.originX - c.centerX,
      y: ray.originY - c.centerY,
      z: ray.originZ - c.centerZ,
    },
    c.invQ,
  );
  const localDir = rotateVec3ByQuat({ x: ray.dirX, y: ray.dirY, z: ray.dirZ }, c.invQ);

  const hx = c.halfX + xzPad;
  const hy = Math.max(1e-4, c.halfY);
  const hz = c.halfZ + xzPad;

  let tMin = 0;
  let tMax = Infinity;
  const axes: readonly [number, number, number][] = [
    [localOrigin.x, localDir.x, hx],
    [localOrigin.y, localDir.y, hy],
    [localOrigin.z, localDir.z, hz],
  ];

  for (const [o, d, h] of axes) {
    if (Math.abs(d) < 1e-8) {
      if (o < -h || o > h) return null;
      continue;
    }
    const inv = 1 / d;
    let t1 = (-h - o) * inv;
    let t2 = (h - o) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  return tMin >= 0 ? tMin : null;
}

/**
 * Samples the walkable ground surface elevation (in world meters) at `(worldX, worldZ)`,
 * taking the highest colliding floor/platform model surface above the terrain.
 * Over terrain holes, a placed bridge/floor model provides the ground height directly.
 */
export function sampleGroundSurfaceY(
  grid: TerrainGrid,
  worldX: number,
  worldZ: number,
  colliders: readonly WalkableSurfaceCollider[],
  layerOffsetY = 0,
): number {
  const tileX = worldX / TILE_SIZE_METERS;
  const tileZ = worldZ / TILE_SIZE_METERS;
  const terrainY = grid.sampleHeightAtTileCoord(tileX, tileZ) * METERS_PER_HEIGHT_UNIT + layerOffsetY;

  if (colliders.length === 0) return terrainY;

  let bestPropY: number | null = null;
  for (const c of colliders) {
    if (
      worldX < c.minX - SEAM_EPSILON_METERS ||
      worldX > c.maxX + SEAM_EPSILON_METERS ||
      worldZ < c.minZ - SEAM_EPSILON_METERS ||
      worldZ > c.maxZ + SEAM_EPSILON_METERS
    ) {
      continue;
    }
    if (bestPropY !== null && c.maxY <= bestPropY) continue;

    const rayStartY = c.maxY + 1;
    let t: number | null;
    if (c.mesh && c.mesh.triangles.length >= 9) {
      // Clamp by at most SEAM_EPSILON_METERS into the collider's AABB so multi-tile tokens
      // centered on a tiny seam between two adjacent floor slabs still hit the floor triangles.
      const sampleX = Math.max(c.minX, Math.min(c.maxX, worldX));
      const sampleZ = Math.max(c.minZ, Math.min(c.maxZ, worldZ));
      t = intersectRayLocalTriangles(
        {
          originX: sampleX,
          originY: rayStartY,
          originZ: sampleZ,
          dirX: 0,
          dirY: -1,
          dirZ: 0,
        },
        c.mesh,
      );
    } else {
      t = intersectRayCollider(
        {
          originX: worldX,
          originY: rayStartY,
          originZ: worldZ,
          dirX: 0,
          dirY: -1,
          dirZ: 0,
        },
        c,
        SEAM_EPSILON_METERS,
      );
    }
    if (t === null) continue;

    const hitY = Math.max(c.minY, Math.min(c.maxY, rayStartY - t));
    if (bestPropY === null || hitY > bestPropY) {
      bestPropY = hitY;
    }
  }

  if (bestPropY === null) return terrainY;

  const tx = Math.floor(tileX);
  const tz = Math.floor(tileZ);
  const overHole = tx >= 0 && tx < grid.width && tz >= 0 && tz < grid.length && grid.isHole(tx, tz);
  return overHole ? bestPropY : Math.max(terrainY, bestPropY);
}

/**
 * Raycasts against both the terrain heightfield and walkable 3D floor/platform colliders,
 * returning the closest hit so token dragging over raised floors has zero parallax drift.
 */
export function pickGroundSurface(
  grid: TerrainGrid,
  ray: Ray3,
  colliders: readonly WalkableSurfaceCollider[],
): GroundPickHit | null {
  const terrainHit = pickTerrain(grid, ray);
  let best: GroundPickHit | null = terrainHit
    ? {
        worldX: terrainHit.worldX,
        worldY: terrainHit.worldY,
        worldZ: terrainHit.worldZ,
        distance: terrainHit.distance,
      }
    : null;

  for (const c of colliders) {
    const aabbT = intersectRayCollider(ray, c, 0);
    if (aabbT === null) continue;
    if (best !== null && aabbT >= best.distance) continue;
    const t = c.mesh && c.mesh.triangles.length >= 9 ? intersectRayLocalTriangles(ray, c.mesh, best?.distance ?? Infinity) : aabbT;
    if (t === null) continue;
    if (best === null || t < best.distance) {
      best = {
        worldX: ray.originX + ray.dirX * t,
        worldY: ray.originY + ray.dirY * t,
        worldZ: ray.originZ + ray.dirZ * t,
        distance: t,
      };
    }
  }

  return best;
}

function pointInsideColliderXZ(
  worldX: number,
  worldY: number,
  worldZ: number,
  c: WalkableSurfaceCollider,
  xzPad: number,
): boolean {
  const local = rotateVec3ByQuat(
    {
      x: worldX - c.centerX,
      y: worldY - c.centerY,
      z: worldZ - c.centerZ,
    },
    c.invQ,
  );
  return Math.abs(local.x) <= c.halfX + xzPad && Math.abs(local.z) <= c.halfZ + xzPad;
}

function segmentIntersectsCollider(
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
  probeY: number,
  c: WalkableSurfaceCollider,
  xzPad: number,
): boolean {
  const dx = toX - fromX;
  const dz = toZ - fromZ;
  const dist = Math.hypot(dx, dz);
  if (dist < 1e-6) {
    return pointInsideColliderXZ(toX, probeY, toZ, c, xzPad);
  }
  const t = intersectRayCollider(
    {
      originX: fromX,
      originY: probeY,
      originZ: fromZ,
      dirX: dx / dist,
      dirY: 0,
      dirZ: dz / dist,
    },
    c,
    xzPad,
  );
  return t !== null && t <= dist + 1e-4;
}

export interface TokenMovement3dCheck {
  readonly grid: TerrainGrid;
  readonly fromX: number;
  readonly fromZ: number;
  readonly toX: number;
  readonly toZ: number;
  readonly sideMeters: number;
  readonly elevationFeet: number;
  readonly walkableSurfaces: readonly WalkableSurfaceCollider[];
  readonly blockingObstacles: readonly WalkableSurfaceCollider[];
  readonly walls?: readonly WallSegment[];
}

/**
 * Validates whether a token can walk/move from `(fromX, fromZ)` to `(toX, toZ)` in 3D:
 *  1. Checks 2D/baked walls (`map.walls`).
 *  2. Enforces the maximum upward step/climb height (`MAX_STEP_UP_FEET`) relative to the
 *     token's current standing altitude (`fromSurfaceY + elevationFeet`).
 *  3. Checks solid 3D blocking obstacles (walls, pillars, trees, boulders, doors, fences,
 *     furniture, and tall props) overlapping the token's vertical body span.
 */
export function checkTokenMovement3d(opts: TokenMovement3dCheck): MovementBlockResult {
  const { grid, fromX, fromZ, toX, toZ, sideMeters, elevationFeet, walkableSurfaces, blockingObstacles, walls } = opts;
  const dist = Math.hypot(toX - fromX, toZ - fromZ);
  if (dist < 1e-5) return { blocked: false };

  if (walls && walls.length > 0) {
    const fromTile = { x: fromX / TILE_SIZE_METERS, y: fromZ / TILE_SIZE_METERS };
    const toTile = { x: toX / TILE_SIZE_METERS, y: toZ / TILE_SIZE_METERS };
    if (isMovementBlocked(fromTile, toTile, walls, 'surface') !== null) {
      return { blocked: true, reason: 'wall' };
    }
  }

  const fromSurfaceY = sampleGroundSurfaceY(grid, fromX, fromZ, walkableSurfaces);
  const fromFeetY = fromSurfaceY + elevationFeet * METERS_PER_FOOT;
  const maxReachableY = fromFeetY + MAX_STEP_UP_METERS + 1e-4;

  const steps = Math.max(2, Math.ceil(dist / 0.35));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const sx = fromX + (toX - fromX) * t;
    const sz = fromZ + (toZ - fromZ) * t;
    const surfaceY = sampleGroundSurfaceY(grid, sx, sz, walkableSurfaces);
    if (surfaceY > maxReachableY) {
      return { blocked: true, reason: 'height' };
    }
  }

  const tokenRadius = Math.min(0.22, sideMeters * 0.14);
  const tokenBodyHeight = Math.max(1.2, sideMeters * 1.1);
  const segMinX = Math.min(fromX, toX) - tokenRadius;
  const segMaxX = Math.max(fromX, toX) + tokenRadius;
  const segMinZ = Math.min(fromZ, toZ) - tokenRadius;
  const segMaxZ = Math.max(fromZ, toZ) + tokenRadius;

  const dirX = (toX - fromX) / dist;
  const dirZ = (toZ - fromZ) / dist;
  const perpX = -dirZ;
  const perpZ = dirX;
  const shoulderOffsets = [0, tokenRadius, -tokenRadius];

  for (const obs of blockingObstacles) {
    if (obs.maxX < segMinX || obs.minX > segMaxX || obs.maxZ < segMinZ || obs.minZ > segMaxZ) {
      continue;
    }
    // Non-structural objects at or below the 4 ft step-up height can be stepped onto rather than blocking.
    if (!obs.isStructuralBarrier && obs.maxY <= maxReachableY) {
      continue;
    }
    const lowY = Math.max(obs.minY, fromFeetY + OBSTACLE_FOOT_CLEARANCE_METERS);
    const highY = Math.min(obs.maxY, fromFeetY + tokenBodyHeight);
    if (highY <= lowY) continue;

    if (obs.mesh && obs.mesh.triangles.length >= 9) {
      // Exact mesh-triangle horizontal rays at ankle/waist and chest heights (center + tight shoulders).
      const probeYs =
        highY - lowY > 0.45
          ? [lowY + 0.12, (lowY + highY) * 0.5, highY - 0.12]
          : [(lowY + highY) * 0.5];
      for (const py of probeYs) {
        for (const off of shoulderOffsets) {
          const hitT = intersectRayLocalTriangles(
            {
              originX: fromX + perpX * off,
              originY: py,
              originZ: fromZ + perpZ * off,
              dirX,
              dirY: 0,
              dirZ,
            },
            obs.mesh,
            dist + 1e-4,
          );
          if (hitT !== null) {
            return { blocked: true, reason: 'obstacle' };
          }
        }
      }
      continue;
    }

    const probeY = (lowY + highY) * 0.5;
    const startsInPadding = pointInsideColliderXZ(fromX, probeY, fromZ, obs, tokenRadius);
    if (!startsInPadding) {
      if (segmentIntersectsCollider(fromX, fromZ, toX, toZ, probeY, obs, tokenRadius)) {
        return { blocked: true, reason: 'obstacle' };
      }
    } else {
      // Already touching the obstacle's outer padding: allow stepping away, but block moving into/through it.
      if (segmentIntersectsCollider(fromX, fromZ, toX, toZ, probeY, obs, 0)) {
        return { blocked: true, reason: 'obstacle' };
      }
      if (pointInsideColliderXZ(toX, probeY, toZ, obs, tokenRadius)) {
        const fromDistSq = (fromX - obs.centerX) ** 2 + (fromZ - obs.centerZ) ** 2;
        const toDistSq = (toX - obs.centerX) ** 2 + (toZ - obs.centerZ) ** 2;
        if (toDistSq < fromDistSq - 1e-5) {
          return { blocked: true, reason: 'obstacle' };
        }
      }
    }
  }

  return { blocked: false };
}
