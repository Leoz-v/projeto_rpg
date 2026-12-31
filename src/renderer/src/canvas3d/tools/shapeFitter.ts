// RedSol packages/editor/src/terrainAutoTilerShapeFitter.ts, using the local RS2 surface table.
import { getTileShape as getTileSurfaceShape, type TileShapeGeometry as TileSurfaceShape } from '../terrain/tileSurface';

const SCORE_EPSILON = 1e-9;
const CENTER_PROBE_INDEX = 16;
const SHARED_EDGE_PENALTY = 96;
const MAX_EDGE_PASSES = 8;
const EDGE_INSET = 0.0001;
const FULL_SHAPE_ID = 1;

export interface TopologyProbe {
  readonly u: number;
  readonly v: number;
  readonly weight: number;
  readonly boundary: boolean;
}

export interface ShapeFit {
  readonly shape: number;
  readonly rotation: number;
  readonly error: number;
}

export type ContinuousMask = (x: number, z: number) => boolean;

export interface TileCoord2D {
  readonly x: number;
  readonly z: number;
}

export function tileCoordKey(x: number, z: number): string {
  return `${x},${z}`;
}

export function parseTileCoordKey(key: string): TileCoord2D {
  const comma = key.indexOf(",");
  return {
    x: Number.parseInt(key.slice(0, comma), 10),
    z: Number.parseInt(key.slice(comma + 1), 10),
  };
}

/**
 * Exact 37-point RS2 topology probe set from Java `TerrainAutoTilerShapeFitter.java`.
 * First 16 probes sample the shared tile boundary; remaining 21 probes sample center,
 * quarter points, and eighth-offset interior positions (distinguishing RS2 fans from diagonals).
 */
export const TOPOLOGY_PROBES: readonly TopologyProbe[] = [
  { u: 0, v: 0, weight: 7, boundary: true },
  { u: 0.25, v: 0, weight: 4, boundary: true },
  { u: 0.5, v: 0, weight: 5, boundary: true },
  { u: 0.75, v: 0, weight: 4, boundary: true },
  { u: 1, v: 0, weight: 7, boundary: true },

  { u: 1, v: 0.25, weight: 4, boundary: true },
  { u: 1, v: 0.5, weight: 5, boundary: true },
  { u: 1, v: 0.75, weight: 4, boundary: true },
  { u: 1, v: 1, weight: 7, boundary: true },

  { u: 0.75, v: 1, weight: 4, boundary: true },
  { u: 0.5, v: 1, weight: 5, boundary: true },
  { u: 0.25, v: 1, weight: 4, boundary: true },
  { u: 0, v: 1, weight: 7, boundary: true },

  { u: 0, v: 0.75, weight: 4, boundary: true },
  { u: 0, v: 0.5, weight: 5, boundary: true },
  { u: 0, v: 0.25, weight: 4, boundary: true },

  { u: 0.5, v: 0.5, weight: 8, boundary: false },
  { u: 0.25, v: 0.25, weight: 3, boundary: false },
  { u: 0.75, v: 0.25, weight: 3, boundary: false },
  { u: 0.75, v: 0.75, weight: 3, boundary: false },
  { u: 0.25, v: 0.75, weight: 3, boundary: false },

  { u: 0.125, v: 0.125, weight: 2, boundary: false },
  { u: 0.125, v: 0.375, weight: 2, boundary: false },
  { u: 0.125, v: 0.625, weight: 2, boundary: false },
  { u: 0.125, v: 0.875, weight: 2, boundary: false },
  { u: 0.375, v: 0.125, weight: 2, boundary: false },
  { u: 0.375, v: 0.375, weight: 2, boundary: false },
  { u: 0.375, v: 0.625, weight: 2, boundary: false },
  { u: 0.375, v: 0.875, weight: 2, boundary: false },
  { u: 0.625, v: 0.125, weight: 2, boundary: false },
  { u: 0.625, v: 0.375, weight: 2, boundary: false },
  { u: 0.625, v: 0.625, weight: 2, boundary: false },
  { u: 0.625, v: 0.875, weight: 2, boundary: false },
  { u: 0.875, v: 0.125, weight: 2, boundary: false },
  { u: 0.875, v: 0.375, weight: 2, boundary: false },
  { u: 0.875, v: 0.625, weight: 2, boundary: false },
  { u: 0.875, v: 0.875, weight: 2, boundary: false },
];

interface ShapeCandidate {
  readonly shape: number;
  readonly rotation: number;
  readonly coverage: readonly boolean[];
  readonly overlayTriangles: number;
  readonly edges: readonly [number, number, number, number];
}

interface CandidateCost {
  readonly total: number;
  readonly boundary: number;
  readonly interior: number;
  readonly spill: number;
}

function bitCount4(n: number): number {
  let v = n & 0xf;
  let c = 0;
  while (v !== 0) {
    v &= v - 1;
    c++;
  }
  return c;
}

/** Test whether a surface point `(u, v)` is covered by the overlay triangles of `shape`. */
export function tileSurfaceContainsOverlay(
  shape: TileSurfaceShape,
  u: number,
  v: number,
): boolean {
  for (const triangle of shape.triangles) {
    if (!triangle.overlay) continue;
    const a = shape.vertices[triangle.a]!;
    const b = shape.vertices[triangle.b]!;
    const c = shape.vertices[triangle.c]!;

    const e0 = (u - a.u) * (b.v - a.v) - (v - a.v) * (b.u - a.u);
    const e1 = (u - b.u) * (c.v - b.v) - (v - b.v) * (c.u - b.u);
    const e2 = (u - c.u) * (a.v - c.v) - (v - c.v) * (a.u - c.u);

    if (
      (e0 >= -1e-6 && e1 >= -1e-6 && e2 >= -1e-6) ||
      (e0 <= 1e-6 && e1 <= 1e-6 && e2 <= 1e-6)
    ) {
      return true;
    }
  }
  return false;
}

function edgeMasks(surface: TileSurfaceShape): [number, number, number, number] {
  const edges: [number, number, number, number] = [0, 0, 0, 0];
  for (let side = 0; side < 4; side++) {
    for (let i = 0; i < 4; i++) {
      const offset = (i * 2 + 1) * 0.125;
      const u = side === 0 ? EDGE_INSET : side === 1 ? 1 - EDGE_INSET : offset;
      const v = side === 2 ? EDGE_INSET : side === 3 ? 1 - EDGE_INSET : offset;
      if (tileSurfaceContainsOverlay(surface, u, v)) {
        edges[side]! |= 1 << i;
      }
    }
  }
  return edges;
}

function buildShapeCandidates(): readonly ShapeCandidate[] {
  const result: ShapeCandidate[] = [];
  for (let shapeId = 1; shapeId <= 12; shapeId++) {
    for (let rotation = 0; rotation < 4; rotation++) {
      const surface = getTileSurfaceShape(1, shapeId, rotation);
      const coverage: boolean[] = new Array<boolean>(TOPOLOGY_PROBES.length);
      for (let i = 0; i < TOPOLOGY_PROBES.length; i++) {
        const probe = TOPOLOGY_PROBES[i]!;
        coverage[i] = tileSurfaceContainsOverlay(surface, probe.u, probe.v);
      }
      let overlayTriangles = 0;
      for (const tri of surface.triangles) {
        if (tri.overlay) overlayTriangles++;
      }
      result.push({
        shape: shapeId,
        rotation,
        coverage,
        overlayTriangles,
        edges: edgeMasks(surface),
      });
    }
  }
  return result;
}

const SHAPE_CANDIDATES: readonly ShapeCandidate[] = buildShapeCandidates();
const EMPTY_CANDIDATE: ShapeCandidate = {
  shape: 0,
  rotation: 0,
  coverage: new Array<boolean>(TOPOLOGY_PROBES.length).fill(false),
  overlayTriangles: 0,
  edges: [0, 0, 0, 0],
};

function candidateFor(shape: number, rotation: number): ShapeCandidate | null {
  for (const candidate of SHAPE_CANDIDATES) {
    if (candidate.shape === shape && candidate.rotation === rotation) {
      return candidate;
    }
  }
  return null;
}

function compareDouble(a: number, b: number): number {
  if (Math.abs(a - b) <= SCORE_EPSILON) return 0;
  return a < b ? -1 : 1;
}

function betterCandidate(
  candidate: ShapeCandidate,
  score: number,
  boundary: number,
  interior: number,
  spill: number,
  best: ShapeCandidate | null,
  bestScore: number,
  bestBoundary: number,
  bestInterior: number,
  bestSpill: number,
): boolean {
  if (best === null) return true;

  let cmp = compareDouble(score, bestScore);
  if (cmp !== 0) return cmp < 0;

  cmp = compareDouble(boundary, bestBoundary);
  if (cmp !== 0) return cmp < 0;

  cmp = compareDouble(interior, bestInterior);
  if (cmp !== 0) return cmp < 0;

  if (spill !== bestSpill) return spill < bestSpill;
  if (candidate.overlayTriangles !== best.overlayTriangles) {
    return candidate.overlayTriangles < best.overlayTriangles;
  }
  if (candidate.shape !== best.shape) return candidate.shape < best.shape;
  return candidate.rotation < best.rotation;
}

function candidateCost(
  target: readonly boolean[],
  candidate: ShapeCandidate,
  spillCost: number,
  boundaryScale: number,
): CandidateCost {
  let boundary = 0;
  let interior = 0;
  let spilledWeight = 0;
  for (let i = 0; i < target.length; i++) {
    const actual = candidate.coverage[i]!;
    if (actual === target[i]) continue;
    const probe = TOPOLOGY_PROBES[i]!;
    let penalty = probe.weight;
    if (actual) {
      penalty *= spillCost;
      spilledWeight += probe.weight;
    }
    if (probe.boundary) {
      boundary += penalty;
    } else {
      interior += penalty;
    }
  }
  return {
    total: boundary * boundaryScale + interior,
    boundary,
    interior,
    spill: spilledWeight,
  };
}

export function sampleMaskProbes(x: number, z: number, mask: ContinuousMask): boolean[] {
  const target = new Array<boolean>(TOPOLOGY_PROBES.length);
  for (let i = 0; i < TOPOLOGY_PROBES.length; i++) {
    const probe = TOPOLOGY_PROBES[i]!;
    target[i] = mask(x + probe.u, z + probe.v);
  }
  return target;
}

/**
 * Selects the closest legal RS2 overlay shape (1..12) and rotation (0..3)
 * against the 37-point topology probe target.
 */
export function fitRs2Topology(
  target: readonly boolean[],
  spillCost: number,
  lockCenter = false,
  boundaryScale = 16,
): ShapeFit {
  if (target.length !== TOPOLOGY_PROBES.length) {
    throw new Error(`Invalid topology sample count: ${target.length}`);
  }
  if (!(spillCost > 0) || !Number.isFinite(spillCost)) {
    throw new Error(`Invalid spill cost: ${spillCost}`);
  }
  if (!(boundaryScale > 0) || !Number.isFinite(boundaryScale)) {
    throw new Error(`Invalid boundary scale: ${boundaryScale}`);
  }

  let any = false;
  let all = true;
  for (let i = 0; i < target.length; i++) {
    const v = target[i]!;
    if (v) any = true;
    else all = false;
  }

  if (!any) return { shape: 0, rotation: 0, error: 0 };
  if (all) return { shape: FULL_SHAPE_ID, rotation: 0, error: 0 };

  let best: ShapeCandidate | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  let bestBoundary = Number.POSITIVE_INFINITY;
  let bestInterior = Number.POSITIVE_INFINITY;
  let bestSpill = Number.MAX_SAFE_INTEGER;

  // Evaluate EMPTY so a barely grazed corner vertex doesn't spawn a phantom corner triangle
  if (!lockCenter || !target[CENTER_PROBE_INDEX]) {
    const emptyCost = candidateCost(target, EMPTY_CANDIDATE, spillCost, boundaryScale);
    best = EMPTY_CANDIDATE;
    bestScore = emptyCost.total;
    bestBoundary = emptyCost.boundary;
    bestInterior = emptyCost.interior;
    bestSpill = emptyCost.spill;
  }

  for (const candidate of SHAPE_CANDIDATES) {
    if (lockCenter && candidate.coverage[CENTER_PROBE_INDEX] !== target[CENTER_PROBE_INDEX]) {
      continue;
    }
    const cost = candidateCost(target, candidate, spillCost, boundaryScale);
    if (
      betterCandidate(
        candidate,
        cost.total,
        cost.boundary,
        cost.interior,
        cost.spill,
        best,
        bestScore,
        bestBoundary,
        bestInterior,
        bestSpill,
      )
    ) {
      best = candidate;
      bestScore = cost.total;
      bestBoundary = cost.boundary;
      bestInterior = cost.interior;
      bestSpill = cost.spill;
    }
  }

  if (!best) {
    return { shape: 0, rotation: 0, error: 0 };
  }

  return {
    shape: best.shape,
    rotation: best.rotation,
    error: bestScore,
  };
}

function neighborMismatch(
  key: string,
  candidate: ShapeCandidate,
  neighbors: readonly [string, string, string, string],
  chosen: ReadonlyMap<string, ShapeCandidate>,
  materials: ReadonlyMap<string, number>,
): number {
  const material = materials.get(key);
  if (!material) return 0;
  let mismatch = 0;
  for (let side = 0; side < 4; side++) {
    const next = neighbors[side]!;
    if (materials.get(next) !== material) continue;
    const other = chosen.get(next);
    if (!other) continue;
    mismatch += bitCount4(candidate.edges[side]! ^ other.edges[side ^ 1]!);
  }
  return mismatch;
}

/**
 * Bounded neighborhood relaxation pass matching Java `TerrainAutoTilerShapeFitter.harmonize`.
 * Improves shared quarter-edge coverage among adjacent same-material overlay tiles without
 * cutting solid `FULL` tiles or modifying manual locks / outer ring boundary constraints.
 */
export function harmonizeRs2Neighborhood(
  targets: ReadonlyMap<string, readonly boolean[]>,
  starting: ReadonlyMap<string, ShapeFit>,
  materials: ReadonlyMap<string, number>,
  spillCost: number,
): Map<string, ShapeFit> {
  const chosen = new Map<string, ShapeCandidate>();
  for (const [key, fit] of starting) {
    const candidate = candidateFor(fit.shape, fit.rotation);
    if (candidate) chosen.set(key, candidate);
  }

  const keys = Array.from(targets.keys());
  keys.sort((a, b) => {
    const pa = parseTileCoordKey(a);
    const pb = parseTileCoordKey(b);
    if (pa.z !== pb.z) return pa.z - pb.z;
    return pa.x - pb.x;
  });

  // Fast path: check if all shared same-material edges already agree
  let mismatch = false;
  for (const key of keys) {
    const candidate = chosen.get(key);
    const material = materials.get(key);
    if (!candidate || !material) continue;
    const { x, z } = parseTileCoordKey(key);
    const adjKeys: readonly [string, string, string, string] = [
      tileCoordKey(x - 1, z),
      tileCoordKey(x + 1, z),
      tileCoordKey(x, z - 1),
      tileCoordKey(x, z + 1),
    ];
    for (let side = 0; side < 4; side++) {
      const otherKey = adjKeys[side]!;
      if (materials.get(otherKey) !== material) continue;
      const adjacent = chosen.get(otherKey);
      if (adjacent && candidate.edges[side] !== adjacent.edges[side ^ 1]) {
        mismatch = true;
        break;
      }
    }
    if (mismatch) break;
  }

  if (!mismatch) {
    const stable = new Map<string, ShapeFit>();
    for (const key of keys) {
      const s = starting.get(key);
      if (s) stable.set(key, s);
    }
    return stable;
  }

  const costs = new Map<string, CandidateCost[]>();
  const neighbors = new Map<string, readonly [string, string, string, string]>();
  for (const key of keys) {
    const current = chosen.get(key);
    if (!current || current.shape === FULL_SHAPE_ID) continue;
    const target = targets.get(key)!;
    const values = new Array<CandidateCost>(SHAPE_CANDIDATES.length);
    for (let i = 0; i < SHAPE_CANDIDATES.length; i++) {
      values[i] = candidateCost(target, SHAPE_CANDIDATES[i]!, spillCost, 16);
    }
    costs.set(key, values);
    const { x, z } = parseTileCoordKey(key);
    neighbors.set(key, [
      tileCoordKey(x - 1, z),
      tileCoordKey(x + 1, z),
      tileCoordKey(x, z - 1),
      tileCoordKey(x, z + 1),
    ]);
  }

  for (let pass = 0; pass < MAX_EDGE_PASSES; pass++) {
    let changed = false;
    if (pass !== 0) keys.reverse();
    for (const key of keys) {
      const previous = chosen.get(key);
      if (!previous || previous.shape === FULL_SHAPE_ID) continue;
      const unary = costs.get(key)!;
      const adj = neighbors.get(key)!;

      let best: ShapeCandidate | null = null;
      let bestScore = Number.POSITIVE_INFINITY;
      let bestBoundary = Number.POSITIVE_INFINITY;
      let bestInterior = Number.POSITIVE_INFINITY;
      let bestSpill = Number.MAX_SAFE_INTEGER;

      for (let i = 0; i < SHAPE_CANDIDATES.length; i++) {
        const candidate = SHAPE_CANDIDATES[i]!;
        const cost = unary[i]!;
        const total =
          cost.total +
          SHARED_EDGE_PENALTY * neighborMismatch(key, candidate, adj, chosen, materials);
        if (
          betterCandidate(
            candidate,
            total,
            cost.boundary,
            cost.interior,
            cost.spill,
            best,
            bestScore,
            bestBoundary,
            bestInterior,
            bestSpill,
          )
        ) {
          best = candidate;
          bestScore = total;
          bestBoundary = cost.boundary;
          bestInterior = cost.interior;
          bestSpill = cost.spill;
        }
      }

      if (best && best !== previous) {
        chosen.set(key, best);
        changed = true;
      }
    }
    if (!changed) break;
  }

  const result = new Map<string, ShapeFit>();
  for (const key of keys) {
    const candidate = chosen.get(key);
    const target = targets.get(key);
    if (!candidate || !target) continue;
    result.set(key, {
      shape: candidate.shape,
      rotation: candidate.rotation,
      error: candidateCost(target, candidate, spillCost, 16).total,
    });
  }
  return result;
}

/** Number of quarter-edge coverage disagreements between two adjacent overlay tiles. */
export function rs2EdgeMismatch(
  first: ShapeFit,
  second: ShapeFit,
  eastWest: boolean,
): number {
  const a = candidateFor(first.shape, first.rotation);
  const b = candidateFor(second.shape, second.rotation);
  if (!a || !b) return 0;
  const side = eastWest ? 1 : 3;
  return bitCount4(a.edges[side] ^ b.edges[side ^ 1]!);
}
