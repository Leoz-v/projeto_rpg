import type { MapLayerId } from '../map/mapDocument';
import type { AssetManager } from '../render/assetManager';
import { heightUnitsToFeet } from '../terrain/constants';
import type { TerrainGrid } from '../terrain/terrainGrid';
import { getTileShape } from '../terrain/tileSurface';
import { planPathProps } from './pathProps';
import { distance, interpolate, pathCoverage, PathPlanningError, planPathTerrain, type PathPoint, type PathSettings } from './pathTool';

type Color = readonly [number, number, number];
interface Edge { x0: number; z0: number; x1: number; z1: number; color: Color; groundOnly: true }
const gold: Color = [1, 0.78, 0.22];
const green: Color = [0.56, 1, 0.48];

/** Cancel shared edges to show the actual silhouette instead of a grid of candidate cells. */
function outline(color: Color, splitTileEdges = false) {
  const edges = new Map<string, Edge>();
  function edge(a: PathPoint, b: PathPoint) {
    const key = a.x < b.x || (a.x === b.x && a.z < b.z) ?
      [a.x, a.z, b.x, b.z].join() : [b.x, b.z, a.x, a.z].join();
    if (!edges.delete(key)) edges.set(key, { x0: a.x, z0: a.z, x1: b.x, z1: b.z, color, groundOnly: true });
  }
  function polygon(points: PathPoint[]) {
    for (let i = 0; i < points.length; i++) {
      const a = points[i]!, b = points[(i + 1) % points.length]!;
      // A full edge can meet two half edges on the neighboring RS2 shape.
      if (splitTileEdges && ((a.x === b.x && Math.abs(a.z - b.z) === 1) ||
          (a.z === b.z && Math.abs(a.x - b.x) === 1))) {
        const midpoint = interpolate(a, b, 0.5);
        edge(a, midpoint);
        edge(midpoint, b);
      } else edge(a, b);
    }
  }
  return { edges, polygon };
}

function roadEdges(grid: TerrainGrid, curve: PathPoint[], settings: PathSettings) {
  const core = outline(gold, true), shoulder = outline([1, 0.55, 0.24]), verge = outline(green);
  for (const { tx: x, tz: z, shape, rotation, distance: d } of pathCoverage(grid, curve, settings)) {
    const corners = [{ x, z }, { x: x + 1, z }, { x: x + 1, z: z + 1 }, { x, z: z + 1 }];
    verge.polygon(corners);
    if (d <= settings.width / 2 + 1) shoulder.polygon(corners);
    if (!shape) continue;
    const geometry = getTileShape(settings.core, shape, rotation);
    for (const t of geometry.triangles) {
      if (t.overlay) core.polygon([t.a, t.b, t.c].map(i => ({
        x: x + geometry.vertices[i]!.u, z: z + geometry.vertices[i]!.v,
      })));
    }
  }
  return [...verge.edges.values(), ...shoulder.edges.values(), ...core.edges.values()];
}

function riverEdges(source: TerrainGrid, curve: PathPoint[], settings: PathSettings) {
  const { grid, water } = planPathTerrain(source, curve, settings);
  const shore = outline([0.22, 0.88, 1]);
  // Clip the planned bed triangles at the water level, including partially submerged banks.
  for (const rect of water) {
    for (let x = rect.x; x < rect.x + rect.width; x++) for (let z = rect.z; z < rect.z + rect.length; z++) {
      const tile = grid.getTile(x, z);
      const shape = getTileShape(tile.overlayId, tile.overlayShape, tile.overlayRotation);
      for (const t of shape.triangles) {
        const vertices = [t.a, t.b, t.c].map(i => {
          const { u, v } = shape.vertices[i]!;
          return { x: x + u, z: z + v, depth: rect.levelFeet - heightUnitsToFeet(grid.sampleHeightAtTileCoord(x + u, z + v)) };
        });
        const wet: PathPoint[] = [];
        for (let i = 0; i < 3; i++) {
          const a = vertices[i]!, b = vertices[(i + 1) % 3]!;
          if (a.depth >= 0) wet.push(a);
          if ((a.depth >= 0) !== (b.depth >= 0)) {
            const [from, to] = a.depth >= 0 ? [a, b] : [b, a];
            wet.push(interpolate(from, to, from.depth / (from.depth - to.depth)));
          }
        }
        shore.polygon(wet);
      }
    }
  }
  return [...shore.edges.values()];
}

export function pathPreviewEdges(grid: TerrainGrid, curve: PathPoint[], settings: PathSettings,
  layer: MapLayerId, assets: AssetManager, excluded: readonly string[]): Edge[] {
  if (curve.length < 2) return [];
  const edges = settings.isRoad ? roadEdges(grid, curve, settings) : [];
  let color: Color = [1, 0.98, 0.76];
  try {
    if (settings.preset === 'river') edges.push(...riverEdges(grid, curve, settings));
    const props = planPathProps(grid, curve, settings, layer, assets.entries,
      assets.getPlacedForLayer(layer).filter(p => !excluded.includes(p.id)));
    for (const p of props) {
      const yaw = p.rotationDegrees * Math.PI / 180;
      const cos = Math.cos(yaw), sin = Math.sin(yaw);
      const w = (p.entry.rawBounds?.[0] ?? p.entry.nominalWidthTiles) * p.scaleX *
        Math.cos(p.rotationZDegrees * Math.PI / 180) / (2 * p.entry.unitsPerTile);
      const l = (p.entry.rawBounds?.[2] ?? p.entry.nominalLengthTiles) * p.scaleZ / (2 * p.entry.unitsPerTile);
      const box = outline(p.decoration ? green : gold);
      const corners = [[-w, -l], [w, -l], [w, l], [-w, l]] as const;
      box.polygon(corners.map(([x, z]) => ({
        x: p.tileX + x * cos + z * sin, z: p.tileZ - x * sin + z * cos,
      })));
      edges.push(...box.edges.values());
    }
  } catch (error) {
    if (!(error instanceof PathPlanningError)) throw error;
    color = [1, 0.22, 0.15];
  }
  for (let i = 1; i < curve.length; i++) {
    const a = curve[i - 1]!, b = curve[i]!;
    const steps = Math.ceil(distance(a, b) * 2);
    for (let j = 0; j < steps; j++) {
      const start = interpolate(a, b, j / steps), end = interpolate(a, b, (j + 1) / steps);
      edges.push({ x0: start.x, z0: start.z, x1: end.x, z1: end.z, color, groundOnly: true });
    }
  }
  return edges;
}
