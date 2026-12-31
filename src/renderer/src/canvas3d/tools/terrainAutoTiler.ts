// RedSol packages/editor/src/terrainAutoTiler.ts. A null batch material re-solves existing seeds.
import {
  TILE_AUTO_GENERATED,
  TILE_AUTO_SEED,
  TILE_AUTO_UNDERLAY_OVERRIDE,
  TILE_MANUAL_LOCK,
} from '../terrain/terrainGrid';
import type { TerrainMaterialDefinition } from '../terrain/materials';
import {
  TOPOLOGY_PROBES,
  fitRs2Topology,
  harmonizeRs2Neighborhood,
  sampleMaskProbes,
  tileCoordKey,
  tileSurfaceContainsOverlay,
  type ContinuousMask,
  type ShapeFit,
  type TileCoord2D,
} from './shapeFitter';

/** Compatibility aliases matching Java `TerrainAutoTiler.java` / `Tile.java`. */
export const AUTO_SEED = TILE_AUTO_SEED;
export const AUTO_GENERATED = TILE_AUTO_GENERATED;
export const MANUAL_LOCK = TILE_MANUAL_LOCK;
export const AUTO_SUBSTRATE = TILE_AUTO_UNDERLAY_OVERRIDE;

const AUTO_SPILL_COST = 1.35;
const KERNEL_SIGMA = 0.7;
const KERNEL_INV_TWO_SIGMA_SQ = 1 / (2 * KERNEL_SIGMA * KERNEL_SIGMA);
const KERNEL_CUTOFF_SQ = 6.25; // 2.5-tile radius covers the full 5x5 seed neighborhood
// Precomputed Gaussian kernel weights for exact 1/8-tile probe offsets (distSq * 64 in 0..400).
const KERNEL_LUT_SCALE = 64;
const KERNEL_LUT_MAX = Math.round(KERNEL_CUTOFF_SQ * KERNEL_LUT_SCALE);
const KERNEL_LUT = Float64Array.from({ length: KERNEL_LUT_MAX + 1 }, (_, i) =>
  Math.exp(-(i / KERNEL_LUT_SCALE) * KERNEL_INV_TWO_SIGMA_SQ),
);
function kernelWeight(distSq: number): number {
  const scaled = distSq * KERNEL_LUT_SCALE;
  const idx = Math.round(scaled);
  if (idx >= 0 && idx <= KERNEL_LUT_MAX && Math.abs(scaled - idx) < 1e-6) {
    return KERNEL_LUT[idx]!;
  }
  return Math.exp(-distSq * KERNEL_INV_TWO_SIGMA_SQ);
}
// Keep the straight-wall isocontour past u = 0.5 so straight edges resolve to continuous HALF
// tiles rather than landing in (0.25, 0.50) and producing repeating TRAPEZOID sawtooth edges.
const DENSITY_THRESHOLD = 0.55;
const SCORE_EPSILON = 1e-9;
const FULL_SHAPE_ID = 1;

export type SeedSource = (x: number, z: number) => number;

export interface AutoTileData {
  readonly underlayId: number;
  readonly overlayId: number;
  readonly overlayShape: number;
  readonly overlayRotation: number;
  readonly flags: number;
  readonly autoMetadata: number;
  readonly autoBaseUnderlayId: number;
}

export type AutoTileSampler = (plane: number, x: number, z: number) => AutoTileData | null;

export interface AutoTilePlacement {
  readonly material: number;
  readonly shape: number;
  readonly rotation: number;
  readonly seed: boolean;
  readonly underlayOverride: number;
  readonly diagnostic: string | null;
}

export interface AutoTileSolution {
  readonly tiles: ReadonlyMap<string, AutoTilePlacement>;
  readonly diagnostics: readonly string[];
}

interface Seed {
  readonly x: number;
  readonly z: number;
  readonly material: number;
}

interface TransitionTarget {
  readonly representable: boolean;
  readonly underlayId: number;
}

type TransitionResolver = (overlayMaterial: number) => TransitionTarget;

interface SolvedTile {
  readonly placement: AutoTilePlacement;
  readonly target: readonly boolean[];
}

export function lockManualAutoMetadata(metadata: number): number {
  return (metadata & ~(AUTO_SEED | AUTO_GENERATED | AUTO_SUBSTRATE)) | MANUAL_LOCK;
}

export function isManualTile(metadata: number): boolean {
  return (metadata & MANUAL_LOCK) !== 0;
}

export function isSeedTile(metadata: number): boolean {
  return (metadata & AUTO_SEED) !== 0;
}

export function isGeneratedTile(metadata: number): boolean {
  return (metadata & AUTO_GENERATED) !== 0;
}

export function authoredUnderlayIdOf(tile: Pick<AutoTileData, "underlayId" | "autoMetadata" | "autoBaseUnderlayId">): number {
  return (tile.autoMetadata & AUTO_SUBSTRATE) !== 0 ? tile.autoBaseUnderlayId : tile.underlayId;
}

function emptyPlacement(): AutoTilePlacement {
  return {
    material: 0,
    shape: 0,
    rotation: 0,
    seed: false,
    underlayOverride: 0,
    diagnostic: null,
  };
}

function spatiallyBefore(candidate: Seed, current: Seed): boolean {
  if (candidate.z !== current.z) return candidate.z < current.z;
  return candidate.x < current.x;
}

function collectSeeds(tileX: number, tileZ: number, source: SeedSource): Seed[] {
  const result: Seed[] = [];
  for (let x = tileX - 2; x <= tileX + 2; x++) {
    for (let z = tileZ - 2; z <= tileZ + 2; z++) {
      const material = source(x, z);
      if (material > 0) {
        result.push({ x, z, material });
      }
    }
  }
  return result;
}

/**
 * Smooth radial density ownership field independent of material ID ordering.
 * Sums isotropic Gaussian kernels across the 5x5 seed neighborhood so slopes,
 * curves, and corners naturally exercise all 12 RS2 overlay shapes (diagonals,
 * semi-diagonals, trapezoids, convex/concave fans, corners, halves, and full).
 * Exact-density ties break deterministically by closest seed distance then `(z, x)`.
 */
function ownerAt(worldX: number, worldZ: number, seeds: readonly Seed[]): number {
  if (seeds.length === 0) return 0;

  const firstMaterial = seeds[0]!.material;
  let singleMaterial = true;
  for (let i = 1; i < seeds.length; i++) {
    if (seeds[i]!.material !== firstMaterial) {
      singleMaterial = false;
      break;
    }
  }

  if (singleMaterial) {
    let density = 0;
    for (let i = 0; i < seeds.length; i++) {
      const seed = seeds[i]!;
      const dx = worldX - (seed.x + 0.5);
      const dz = worldZ - (seed.z + 0.5);
      const distSq = dx * dx + dz * dz;
      if (distSq > KERNEL_CUTOFF_SQ) continue;
      density += kernelWeight(distSq);
    }
    return density >= DENSITY_THRESHOLD - SCORE_EPSILON ? firstMaterial : 0;
  }

  const densities = new Map<number, number>();
  const closestSeed = new Map<number, Seed>();
  const closestDistSq = new Map<number, number>();

  for (let i = 0; i < seeds.length; i++) {
    const seed = seeds[i]!;
    const dx = worldX - (seed.x + 0.5);
    const dz = worldZ - (seed.z + 0.5);
    const distSq = dx * dx + dz * dz;
    if (distSq > KERNEL_CUTOFF_SQ) continue;
    const w = kernelWeight(distSq);
    densities.set(seed.material, (densities.get(seed.material) ?? 0) + w);

    const prevDist = closestDistSq.get(seed.material);
    const prevSeed = closestSeed.get(seed.material);
    if (
      prevDist === undefined ||
      prevSeed === undefined ||
      distSq < prevDist - SCORE_EPSILON ||
      (Math.abs(distSq - prevDist) <= SCORE_EPSILON && spatiallyBefore(seed, prevSeed))
    ) {
      closestDistSq.set(seed.material, distSq);
      closestSeed.set(seed.material, seed);
    }
  }

  let bestMaterial = 0;
  let bestDensity = DENSITY_THRESHOLD - SCORE_EPSILON;
  let bestDistSq = Number.POSITIVE_INFINITY;
  let bestSeed: Seed | null = null;

  for (const [material, density] of densities) {
    if (density < DENSITY_THRESHOLD - SCORE_EPSILON) continue;
    const distSq = closestDistSq.get(material)!;
    const seed = closestSeed.get(material)!;
    if (
      bestMaterial === 0 ||
      density > bestDensity + SCORE_EPSILON ||
      (Math.abs(density - bestDensity) <= SCORE_EPSILON &&
        (distSq < bestDistSq - SCORE_EPSILON ||
          (Math.abs(distSq - bestDistSq) <= SCORE_EPSILON &&
            bestSeed !== null &&
            spatiallyBefore(seed, bestSeed))))
    ) {
      bestMaterial = material;
      bestDensity = density;
      bestDistSq = distSq;
      bestSeed = seed;
    }
  }

  return bestMaterial;
}

function breakTieByClosestSeed(
  x: number,
  z: number,
  tied: ReadonlySet<number>,
  seeds: readonly Seed[],
): number {
  let best: Seed | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  const cx = x + 0.5;
  const cz = z + 0.5;

  for (const seed of seeds) {
    if (!tied.has(seed.material)) continue;
    const dx = cx - (seed.x + 0.5);
    const dz = cz - (seed.z + 0.5);
    const distance = dx * dx + dz * dz;
    if (
      best === null ||
      distance < bestDistance - SCORE_EPSILON ||
      (Math.abs(distance - bestDistance) <= SCORE_EPSILON && spatiallyBefore(seed, best))
    ) {
      best = seed;
      bestDistance = distance;
    }
  }
  return best === null ? 0 : best.material;
}

function dominantProbeMaterial(x: number, z: number, seeds: readonly Seed[]): number {
  const weights = new Map<number, number>();
  for (const probe of TOPOLOGY_PROBES) {
    const material = ownerAt(x + probe.u, z + probe.v, seeds);
    if (material !== 0) {
      weights.set(material, (weights.get(material) ?? 0) + probe.weight);
    }
  }
  if (weights.size === 0) return 0;

  let bestWeight = -1;
  for (const w of weights.values()) {
    if (w > bestWeight) bestWeight = w;
  }
  const tied = new Set<number>();
  for (const [mat, w] of weights) {
    if (w === bestWeight) tied.add(mat);
  }
  if (tied.size === 1) return tied.values().next().value!;
  return breakTieByClosestSeed(x, z, tied, seeds);
}

function dominantRepresentableOtherMaterial(
  x: number,
  z: number,
  primary: number,
  seeds: readonly Seed[],
  transitions: TransitionResolver,
): number {
  const weights = new Map<number, number>();
  for (const probe of TOPOLOGY_PROBES) {
    const owner = ownerAt(x + probe.u, z + probe.v, seeds);
    if (owner === 0 || owner === primary) continue;
    if (!transitions(owner).representable) continue;
    weights.set(owner, (weights.get(owner) ?? 0) + probe.weight);
  }
  if (weights.size === 0) return 0;

  let bestWeight = -1;
  for (const w of weights.values()) {
    if (w > bestWeight) bestWeight = w;
  }
  const tied = new Set<number>();
  for (const [mat, w] of weights) {
    if (w === bestWeight) tied.add(mat);
  }
  if (tied.size === 1) return tied.values().next().value!;
  return breakTieByClosestSeed(x, z, tied, seeds);
}

function targetForMaterial(
  x: number,
  z: number,
  material: number,
  seeds: readonly Seed[],
  exposedMaterial: number,
  authoredSeed: boolean,
): boolean[] {
  const target = new Array<boolean>(TOPOLOGY_PROBES.length);
  for (let i = 0; i < TOPOLOGY_PROBES.length; i++) {
    const probe = TOPOLOGY_PROBES[i]!;
    const owner = ownerAt(x + probe.u, z + probe.v, seeds);
    if (owner === material) {
      target[i] = true;
    } else if (exposedMaterial !== 0) {
      target[i] = owner !== exposedMaterial;
    } else if (authoredSeed) {
      // Single-material authored seeds stay solid FULL while the higher density threshold
      // keeps straight edges crisp and produces authentic RS2 diagonals/fans on the fringe.
      target[i] = true;
    } else {
      target[i] = owner !== 0;
    }
  }
  return target;
}

function resolveTransitionTarget(
  materialsById: ReadonlyMap<number, TerrainMaterialDefinition>,
  overlayId: number,
): TransitionTarget {
  const overlay = materialsById.get(overlayId);
  if (!overlay) return { representable: false, underlayId: 0 };
  const substrate = overlay.transitionUnderlayId;
  if (substrate <= 0) return { representable: false, underlayId: 0 };
  const underlay = materialsById.get(substrate);
  if (!underlay || (underlay.layerUsage !== "UNDERLAY" && underlay.layerUsage !== "BOTH")) {
    return { representable: false, underlayId: 0 };
  }
  return { representable: true, underlayId: substrate };
}

const ALL_PROBES_TRUE: readonly boolean[] = new Array<boolean>(TOPOLOGY_PROBES.length).fill(true);

function solveTilePlan(
  x: number,
  z: number,
  seeds: SeedSource,
  transitions: TransitionResolver,
): SolvedTile {
  const own = seeds(x, z);
  const authoredSeed = own !== 0;
  const nearby = collectSeeds(x, z, seeds);
  if (nearby.length === 0) {
    return {
      placement: emptyPlacement(),
      target: new Array<boolean>(TOPOLOGY_PROBES.length).fill(false),
    };
  }

  // Uniform 5x5 interior seed tile is guaranteed 100% full-tile coverage.
  if (authoredSeed && nearby.length === 25) {
    let uniform = true;
    for (let i = 0; i < 25; i++) {
      if (nearby[i]!.material !== own) {
        uniform = false;
        break;
      }
    }
    if (uniform) {
      return {
        placement: {
          material: own,
          shape: FULL_SHAPE_ID,
          rotation: 0,
          seed: true,
          underlayOverride: 0,
          diagnostic: null,
        },
        target: ALL_PROBES_TRUE,
      };
    }
  }

  let material = authoredSeed ? own : ownerAt(x + 0.5, z + 0.5, nearby);
  if (material === 0) {
    material = dominantProbeMaterial(x, z, nearby);
  }
  if (material === 0) {
    return {
      placement: emptyPlacement(),
      target: new Array<boolean>(TOPOLOGY_PROBES.length).fill(false),
    };
  }

  const neighborMaterial = dominantRepresentableOtherMaterial(
    x,
    z,
    material,
    nearby,
    transitions,
  );
  const target = targetForMaterial(x, z, material, nearby, neighborMaterial, authoredSeed);
  const fit = fitRs2Topology(target, AUTO_SPILL_COST);
  if (fit.shape === 0) {
    return { placement: emptyPlacement(), target };
  }

  const neighborTransition: TransitionTarget =
    neighborMaterial === 0
      ? { representable: true, underlayId: 0 }
      : transitions(neighborMaterial);
  const underlayOverride =
    fit.shape !== FULL_SHAPE_ID && neighborTransition.representable
      ? neighborTransition.underlayId
      : 0;

  const uniqueMaterials = new Set<number>();
  for (const s of nearby) uniqueMaterials.add(s.material);
  const diagnostic =
    uniqueMaterials.size > 1
      ? `Mixed materials [${Array.from(uniqueMaterials).join(",")}]; chose #${material}${
          neighborMaterial !== 0 ? `; exposed #${neighborMaterial} via underlay #${underlayOverride}` : ""
        }`
      : null;

  return {
    placement: {
      material,
      shape: fit.shape,
      rotation: fit.rotation,
      seed: authoredSeed,
      underlayOverride,
      diagnostic,
    },
    target,
  };
}

/**
 * Resolves a single tile from a spatial seed field (pure helper matching `TerrainAutoTiler.solveTile`).
 */
export function solveAutoTile(
  x: number,
  z: number,
  seeds: SeedSource,
  materialsById?: ReadonlyMap<number, TerrainMaterialDefinition>,
): AutoTilePlacement {
  const transitions: TransitionResolver = materialsById
    ? (overlayId) => resolveTransitionTarget(materialsById, overlayId)
    : () => ({ representable: true, underlayId: 0 });
  return solveTilePlan(x, z, seeds, transitions).placement;
}

/**
 * Batched RS2 auto-tile neighborhood solver for multi-tile brush stamps.
 * Stamps all seed points simultaneously, solves their combined 1-tile dilated
 * editable region once, enforces `MANUAL_LOCK` and outer boundary constraints,
 * and runs quarter-edge harmonization once over the merged dirty fringe.
 */
export function solveAutoTileNeighborhoodBatch(
  materialsById: ReadonlyMap<number, TerrainMaterialDefinition>,
  plane: number,
  points: readonly TileCoord2D[],
  material: number | null,
  sampler: AutoTileSampler,
): AutoTileSolution {
  if (points.length === 0) {
    return { tiles: new Map(), diagnostics: [] };
  }

  const seedSet = new Set<string>();
  const editableCoords = new Map<string, TileCoord2D>();
  for (const pt of points) {
    if (material !== null) seedSet.add(tileCoordKey(pt.x, pt.z));
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const tx = pt.x + dx;
        const tz = pt.z + dz;
        const key = tileCoordKey(tx, tz);
        if (!editableCoords.has(key)) {
          editableCoords.set(key, { x: tx, z: tz });
        }
      }
    }
  }

  const boundaryCoords = new Map<string, TileCoord2D>();
  for (const { x: tx, z: tz } of editableCoords.values()) {
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        if (dx === 0 && dz === 0) continue;
        const sx = tx + dx;
        const sz = tz + dz;
        const key = tileCoordKey(sx, sz);
        if (!editableCoords.has(key) && !boundaryCoords.has(key)) {
          boundaryCoords.set(key, { x: sx, z: sz });
        }
      }
    }
  }

  const snapshot = new Map<string, AutoTileData | null>();
  const readSnapshot = (sx: number, sz: number): AutoTileData | null => {
    const key = tileCoordKey(sx, sz);
    if (snapshot.has(key)) return snapshot.get(key) ?? null;
    const sampled = sampler(plane, sx, sz);
    snapshot.set(key, sampled);
    return sampled;
  };

  const seeds: SeedSource = (sx, sz) => {
    const key = tileCoordKey(sx, sz);
    if (material !== null && seedSet.has(key)) return material;
    const tile = readSnapshot(sx, sz);
    if (!tile) return 0;
    if (!isSeedTile(tile.autoMetadata)) return 0;
    return tile.overlayId;
  };

  const transitions: TransitionResolver = (overlayId) =>
    resolveTransitionTarget(materialsById, overlayId);

  const result = new Map<string, AutoTilePlacement>();
  const notes: string[] = [];
  const targets = new Map<string, readonly boolean[]>();
  const starting = new Map<string, ShapeFit>();
  const materials = new Map<string, number>();

  for (const [key, { x: tx, z: tz }] of editableCoords) {
    const old = readSnapshot(tx, tz);
    if (!old) continue;

    if (isManualTile(old.autoMetadata) && !seedSet.has(key)) {
      // Locked shapes act as fixed boundary constraints, never edited by neighbors
      const shape = old.overlayShape & 0xff;
      if (old.overlayId !== 0 && shape >= 1 && shape <= 12) {
        starting.set(key, { shape, rotation: old.overlayRotation & 3, error: 0 });
        materials.set(key, old.overlayId);
      }
      continue;
    }

    const solved = solveTilePlan(tx, tz, seeds, transitions);
    const placement = solved.placement;
    result.set(key, placement);
    if (placement.material !== 0 && placement.shape !== 0) {
      targets.set(key, solved.target);
      starting.set(key, { shape: placement.shape, rotation: placement.rotation, error: 0 });
      materials.set(key, placement.material);
    }
    if (placement.diagnostic) {
      notes.push(`${tx},${tz}: ${placement.diagnostic}`);
    }
  }

  // Outer ring acts as fixed alignment constraints so edited fringe matches untouched neighbors
  for (const [key, { x: sx, z: sz }] of boundaryCoords) {
    const old = readSnapshot(sx, sz);
    if (!old || old.overlayId === 0) continue;
    const shape = old.overlayShape & 0xff;
    if (shape < 1 || shape > 12) continue;
    starting.set(key, { shape, rotation: old.overlayRotation & 3, error: 0 });
    materials.set(key, old.overlayId);
  }

  const aligned = harmonizeRs2Neighborhood(targets, starting, materials, AUTO_SPILL_COST);
  for (const [key, fit] of aligned) {
    const old = result.get(key);
    if (!old || (old.shape === fit.shape && old.rotation === fit.rotation)) continue;
    result.set(key, {
      material: old.material,
      shape: fit.shape,
      rotation: fit.rotation,
      seed: old.seed,
      underlayOverride: fit.shape === FULL_SHAPE_ID ? 0 : old.underlayOverride,
      diagnostic: old.diagnostic,
    });
  }

  return { tiles: result, diagnostics: notes };
}

/**
 * Exact TypeScript port of Java `TerrainAutoTiler.solveNeighborhood`.
 * Reads a 5×5 neighborhood around `(x, z)`, solves the 3×3 editable core using the
 * RS2 37-probe topology fitter + transition substrate resolver, respects `MANUAL_LOCK`
 * and outer 5×5 boundary constraints, and harmonizes shared quarter-edges.
 */
export function solveAutoTileNeighborhood(
  materialsById: ReadonlyMap<number, TerrainMaterialDefinition>,
  plane: number,
  x: number,
  z: number,
  material: number,
  sampler: AutoTileSampler,
): AutoTileSolution {
  return solveAutoTileNeighborhoodBatch(materialsById, plane, [{ x, z }], material, sampler);
}

/**
 * Applies a solved `AutoTilePlacement` to existing tile data (exact port of `TerrainAutoTiler.apply`),
 * preserving reversible `autoBaseUnderlayId` whenever a transition substrate is temporarily exposed.
 */
export function applyAutoTilePlacement(
  old: AutoTileData,
  placement: AutoTilePlacement,
): AutoTileData {
  let metadata = placement.seed
    ? AUTO_SEED
    : placement.material !== 0
      ? AUTO_GENERATED
      : 0;

  const authoredUnderlay = authoredUnderlayIdOf(old);
  const requestedOverride = placement.underlayOverride;

  let underlay: number;
  let autoBaseUnderlay: number;
  if (requestedOverride !== 0 && requestedOverride !== authoredUnderlay) {
    underlay = requestedOverride;
    autoBaseUnderlay = authoredUnderlay;
    metadata |= AUTO_SUBSTRATE;
  } else {
    underlay = authoredUnderlay;
    autoBaseUnderlay = 0;
  }

  return {
    underlayId: underlay,
    overlayId: placement.material,
    overlayShape: placement.shape,
    overlayRotation: placement.rotation,
    flags: old.flags,
    autoMetadata: metadata,
    autoBaseUnderlayId: autoBaseUnderlay,
  };
}

/**
 * Fits sparse tiles against a continuous mask using center-locked RS2 topology
 * (matching Java `TerrainAutoTiler.fitMaskTilesCenterLocked`, used for roads/paths/rivers).
 */
export function fitMaskTilesCenterLocked(
  tiles: readonly TileCoord2D[],
  mask: ContinuousMask,
  spillCost = 1.35,
): Map<string, ShapeFit> {
  const result = new Map<string, ShapeFit>();
  for (const tile of tiles) {
    const target = sampleMaskProbes(tile.x, tile.z, mask);
    result.set(tileCoordKey(tile.x, tile.z), fitRs2Topology(target, spillCost, true, 4));
  }
  return result;
}

export function fitMaskTiles(
  tiles: readonly TileCoord2D[],
  mask: ContinuousMask,
  spillCost = 1.35,
): Map<string, ShapeFit> {
  const result = new Map<string, ShapeFit>();
  for (const tile of tiles) {
    const target = sampleMaskProbes(tile.x, tile.z, mask);
    result.set(tileCoordKey(tile.x, tile.z), fitRs2Topology(target, spillCost));
  }
  return result;
}

export { tileSurfaceContainsOverlay };
