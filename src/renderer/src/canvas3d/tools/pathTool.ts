import { feetToHeightUnits, heightUnitsToFeet, MIN_HEIGHT_UNITS } from '../terrain/constants';
import { clampLiquidLevelFeet, type LiquidRect } from '../terrain/liquidSurface';
import { VOID_OVERLAY_ID } from '../terrain/materials';
import { TerrainGrid } from '../terrain/terrainGrid';
import { paintManualOverlay } from './autoTiler';
import { harmonizeRs2Neighborhood, sampleMaskProbes, tileCoordKey } from './shapeFitter';
import { fitMaskTilesCenterLocked } from './terrainAutoTiler';
import { TerrainStrokeRecorder } from './history';

export const pathLabels = {
  trail: 'Trilha', dirt: 'Estrada de terra', stone: 'Estrada de pedra', main: 'Estrada principal',
  river: 'Rio', fence: 'Cerca', wall: 'Muro', bridge: 'Ponte', hedge: 'Cerca viva',
};

export type PathPreset = keyof typeof pathLabels;
export class PathPlanningError extends Error {}
export interface PathPoint { x: number; z: number }

const roads = {
  trail: { width: 1, core: 106, shoulder: 2, verge: 6, grade: false },
  dirt: { width: 2.5, core: 106, shoulder: 2, verge: 8, grade: true },
  stone: { width: 3.5, core: 103, shoulder: 4, verge: 32, grade: true },
  main: { width: 5, core: 101, shoulder: 30, verge: 7, grade: true },
};

export function pathDefaults(preset: PathPreset) {
  const road = preset in roads ? roads[preset as keyof typeof roads] : null;
  return {
    preset, isRoad: !!road, width: road?.width ?? (preset === 'river' ? 3 : 1),
    core: road?.core ?? 106, shoulder: road?.shoulder ?? 2, verge: road?.verge ?? 6,
    grade: road?.grade ?? false, decorate: false, depthFeet: 3,
    rounded: !!road || preset === 'river' || preset === 'hedge',
  };
}

export type PathSettings = ReturnType<typeof pathDefaults>;
export const distance = (a: PathPoint, b: PathPoint) => Math.hypot(b.x - a.x, b.z - a.z);
export function interpolate(a: PathPoint, b: PathPoint, t: number): PathPoint {
  return { x: a.x + t * (b.x - a.x), z: a.z + t * (b.z - a.z) };
}

/** Trim both sides of a bend equally. Quadratic arcs stay inside the control hull, including at map edges. */
export function pathCurve(points: readonly PathPoint[], rounded: boolean): PathPoint[] {
  const clean = points.filter((p, i) => !i || distance(p, points[i - 1]!) > 0.001);
  if (!rounded || clean.length < 3) return clean;
  const curve = [clean[0]!];
  for (let i = 1; i < clean.length - 1; i++) {
    const [a, b, c] = [clean[i - 1]!, clean[i]!, clean[i + 1]!];
    const trim = Math.min(3, distance(a, b) * 0.4, distance(b, c) * 0.4);
    const start = interpolate(b, a, trim / distance(a, b));
    const end = interpolate(b, c, trim / distance(b, c));
    const steps = Math.ceil(trim * 3);
    for (let j = 0; j <= steps; j++) {
      const t = j / steps;
      curve.push(interpolate(interpolate(start, b, t), interpolate(b, end, t), t));
    }
  }
  curve.push(clean.at(-1)!);
  return curve;
}

export function nearestSegment(curve: readonly PathPoint[], x: number, z: number) {
  let squared = Infinity, index = 0, fraction = 0;
  for (let i = 1; i < curve.length; i++) {
    const a = curve[i - 1]!, b = curve[i]!;
    const dx = b.x - a.x, dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
    const d = (x - a.x - dx * t) ** 2 + (z - a.z - dz * t) ** 2;
    if (d < squared) {
      squared = d;
      index = i - 1;
      fraction = t;
    }
  }
  return { distance: Math.sqrt(squared), index, fraction };
}

export function pathCoverage(grid: TerrainGrid, curve: readonly PathPoint[], settings: PathSettings) {
  const radius = settings.width / 2;
  const reach = radius + (settings.isRoad ? 2 : 0);
  const tiles: { tx: number; tz: number; distance: number; shape: number; rotation: number }[] = [];
  if (curve.length < 2) return tiles;
  const xs = curve.map(p => p.x), zs = curve.map(p => p.z);
  const x0 = Math.max(0, Math.floor(Math.min(...xs) - reach));
  const z0 = Math.max(0, Math.floor(Math.min(...zs) - reach));
  const x1 = Math.min(grid.width, Math.ceil(Math.max(...xs) + reach));
  const z1 = Math.min(grid.length, Math.ceil(Math.max(...zs) + reach));
  for (let tz = z0; tz < z1; tz++) {
    for (let tx = x0; tx < x1; tx++) {
      if (grid.isHole(tx, tz) || grid.getTile(tx, tz).overlayId === VOID_OVERLAY_ID) continue;
      const d = nearestSegment(curve, tx + 0.5, tz + 0.5).distance;
      if (d > reach) continue;
      tiles.push({ tx, tz, distance: d, shape: 0, rotation: 0 });
    }
  }
  if (settings.isRoad) {
    // A straight stroke on a grid line must not add a fringe just for touching the next row.
    const candidates = tiles.filter(t => t.distance < radius + 0.5);
    const mask = (x: number, z: number) => nearestSegment(curve, x, z).distance <= radius;
    const spillCost = 1.35;
    const fits = fitMaskTilesCenterLocked(candidates.map(t => ({ x: t.tx, z: t.tz })), mask, spillCost);
    const targets = new Map<string, boolean[]>();
    const materials = new Map<string, number>();
    for (const { tx, tz } of candidates) {
      const key = tileCoordKey(tx, tz);
      const fit = fits.get(key)!;
      if (!fit.shape) continue;
      materials.set(key, settings.core);
      // Solid interiors are fixed constraints during RedSol's shared-edge pass.
      if (fit.shape !== 1) targets.set(key, sampleMaskProbes(tx, tz, mask));
    }
    const aligned = harmonizeRs2Neighborhood(targets, fits, materials, spillCost);
    for (const tile of candidates) {
      const key = tileCoordKey(tile.tx, tile.tz);
      const fit = aligned.get(key) ?? fits.get(key)!;
      tile.shape = fit.shape;
      tile.rotation = fit.rotation;
    }
  }
  return tiles;
}

type Coverage = ReturnType<typeof pathCoverage>;

function paintRoad(grid: TerrainGrid, curve: PathPoint[], tiles: Coverage, settings: PathSettings) {
  const radius = settings.width / 2;
  const heights = curve.map(p => grid.sampleHeightAtTileCoord(p.x, p.z));
  const vertices = new Set<number>();
  for (const { tx, tz, distance: d, shape, rotation } of tiles) {
    grid.setUnderlay(tx, tz, d <= radius + 1 ? settings.shoulder : settings.verge);
    if (shape) paintManualOverlay(grid, tx, tz, settings.core, shape, rotation);
    if (settings.grade) {
      for (const dx of [0, 1]) for (const dz of [0, 1]) {
        vertices.add((tz + dz) * (grid.width + 1) + tx + dx);
      }
    }
  }
  for (const key of vertices) {
    const x = key % (grid.width + 1), z = Math.floor(key / (grid.width + 1));
    const { distance: d, index, fraction } = nearestSegment(curve, x, z);
    const weight = Math.max(0, Math.min(1, (radius + 2 - d) / 2));
    const grade = heights[index]! * (1 - fraction) + heights[index + 1]! * fraction;
    const h = grid.getHeight(x, z);
    grid.setHeight(x, z, h + (grade - h) * weight);
  }
}

/** Coalesce identical consecutive scanline runs instead of creating one liquid mesh per tile. */
function waterRects(cells: Set<number>, width: number): LiquidRect[] {
  const rects: LiquidRect[] = [];
  const last = new Map<number, LiquidRect>();
  for (const key of [...cells].sort((a, b) => a - b)) {
    const x = key % width, z = Math.floor(key / width);
    if (x && cells.has(key - 1)) continue;
    let span = 1;
    while (x + span < width && cells.has(key + span)) span++;
    const prev = last.get(x);
    if (prev && prev.z + prev.length === z && prev.width === span) {
      prev.length++;
    } else {
      const rect = { x, z, width: span, length: 1 };
      last.set(x, rect);
      rects.push(rect);
    }
  }
  return rects;
}

function carveRiver(grid: TerrainGrid, curve: PathPoint[], tiles: Coverage, settings: PathSettings) {
  const bed = new Map<number, number>();
  const water = new Set<number>();
  let lowest = Infinity;
  for (const { tx, tz } of tiles) {
    for (const x of [tx, tx + 1]) for (const z of [tz, tz + 1]) {
      const d = nearestSegment(curve, x, z).distance;
      if (d > settings.width / 2) continue;
      lowest = Math.min(lowest, grid.getHeight(x, z));
      bed.set(z * (grid.width + 1) + x, Math.min(1, (settings.width / 2 - d) * 2));
    }
  }
  if (!bed.size) return [];
  const levelFeet = clampLiquidLevelFeet(heightUnitsToFeet(lowest) - 0.75);
  if (feetToHeightUnits(levelFeet) <= MIN_HEIGHT_UNITS) {
    throw new PathPlanningError('O rio atingiu a altura mínima do mapa.');
  }
  for (const [key, weight] of bed) {
    const x = key % (grid.width + 1), z = Math.floor(key / (grid.width + 1));
    grid.setHeight(x, z, feetToHeightUnits(levelFeet - settings.depthFeet * weight));
    if (weight === 0) continue;
    // Extend water to the bank triangles. The ground occludes the dry part of each rectangle.
    for (const tx of [x - 1, x]) for (const tz of [z - 1, z]) {
      if (!grid.inTileBounds(tx, tz) || grid.isHole(tx, tz) || grid.getTile(tx, tz).overlayId === VOID_OVERLAY_ID) continue;
      water.add(tz * grid.width + tx);
    }
  }
  for (const { tx, tz } of tiles) {
    paintManualOverlay(grid, tx, tz, 0, 0, 0);
    grid.setUnderlay(tx, tz, 16);
  }
  return waterRects(water, grid.width).map(rect => ({ ...rect, levelFeet }));
}

/** Prepare deltas off the live map, including automatic changes to adjacent tiles. */
export function planPathTerrain(source: TerrainGrid, curve: PathPoint[], settings: PathSettings) {
  const tiles = pathCoverage(source, curve, settings);
  const grid = new TerrainGrid(source.width, source.length);
  grid.loadSnapshot(source.toSnapshot());
  const recorder = new TerrainStrokeRecorder(source, pathLabels[settings.preset]);
  if (settings.isRoad) paintRoad(grid, curve, tiles, settings);
  const water = settings.preset === 'river' ? carveRiver(grid, curve, tiles, settings) : [];
  return { terrain: recorder.commit(grid), water, grid, coverage: tiles };
}
