import type { MapLayerId } from '../map/mapDocument';
import type { PlacedPropSnapshot, WorldLabAssetEntry } from '../render/assetManager';
import { MAX_PROP_OFFSET_FEET, MIN_PROP_OFFSET_FEET, TILE_SIZE_FEET, heightUnitsToFeet } from '../terrain/constants';
import type { TerrainGrid } from '../terrain/terrainGrid';
import { VOID_OVERLAY_ID } from '../terrain/materials';
import { distance, interpolate, nearestSegment, PathPlanningError, type PathPoint, type PathSettings } from './pathTool';

const models = {
  fence: 'reedbank.two_rail_fence', wall: 'blackbeck.retaining_wall',
  bridge: 'blackbeck.oak_footbridge', hedge: 'barleyfold.green_shoots',
};

type Prop = Omit<PlacedPropSnapshot, 'id'>;

function placement(entry: WorldLabAssetEntry, layer: MapLayerId, point: PathPoint): Prop {
  return {
    entry, layer, tileX: point.x, tileZ: point.z, rotationDegrees: 0, rotationXDegrees: 0, rotationZDegrees: 0,
    scalePolicy: 'tile_1_5m', scaleX: 1, scaleY: 1, scaleZ: 1, yOffsetFeet: 0,
    flipX: false, decoration: false, roofLayer: false, caveVoidEnabled: false,
  };
}

function roadside(grid: TerrainGrid, curve: PathPoint[], layer: MapLayerId, entry: WorldLabAssetEntry,
  offset: number, occupied: Set<number>) {
  const props: Prop[] = [];
  let next = 1, side = 1;
  for (let i = 1; i < curve.length; i++) {
    const a = curve[i - 1]!, b = curve[i]!, length = distance(a, b);
    if (!length) continue;
    for (; next <= length; next += 4, side *= -1) {
      const center = interpolate(a, b, next / length);
      const x = center.x - side * offset * (b.z - a.z) / length;
      const z = center.z + side * offset * (b.x - a.x) / length;
      const tx = Math.floor(x), tz = Math.floor(z), key = tz * grid.width + tx;
      if (x < 0.5 || z < 0.5 || x > grid.width - 0.5 || z > grid.length - 0.5 ||
          grid.isHole(tx, tz) || grid.getTile(tx, tz).overlayId === VOID_OVERLAY_ID ||
          occupied.has(key) || nearestSegment(curve, x, z).distance < offset - 0.5) continue;
      occupied.add(key);
      props.push({ ...placement(entry, layer, { x, z }), decoration: true, scaleX: 0.75, scaleZ: 0.75 });
    }
    next -= length;
  }
  return props;
}

export function planPathProps(grid: TerrainGrid, curve: PathPoint[], settings: PathSettings, layer: MapLayerId,
  catalog: readonly WorldLabAssetEntry[], existing: readonly { tileX: number; tileZ: number }[]): Prop[] {
  const { preset } = settings;
  if (curve.length < 2 || preset === 'river' || (settings.isRoad && !settings.decorate)) return [];
  const key = preset in models ? models[preset as keyof typeof models] : models.hedge;
  const entry = catalog.find(e => e.key === key);
  if (!entry) throw new PathPlanningError('Modelo ausente no catálogo 3D (' + key + ').');
  if (settings.isRoad) {
    const occupied = new Set(existing.map(p => Math.floor(p.tileZ) * grid.width + Math.floor(p.tileX)));
    return roadside(grid, curve, layer, entry, settings.width / 2 + 1.5, occupied);
  }

  const props: Prop[] = [];
  const ground = (p: PathPoint) => heightUnitsToFeet(grid.sampleHeightAtTileCoord(p.x, p.z));
  // Keep the deck at bank height, even when the intervening ground is the bed of a river.
  const deck = Math.max(ground(curve[0]!), ground(curve.at(-1)!));
  const measured = (entry.rawBounds?.[0] ?? 0) / entry.unitsPerTile;
  const span = Number.isFinite(measured) && measured > 0.1 ? measured : Math.max(1, entry.nominalWidthTiles);
  const hedge = preset === 'hedge';
  for (let i = 1; i < curve.length; i++) {
    const a = curve[i - 1]!, b = curve[i]!;
    const length = distance(a, b);
    if (!length) continue;
    const count = Math.max(1, Math.round(length / (hedge ? 0.75 : span)));
    const yaw = -Math.atan2(b.z - a.z, b.x - a.x) * 180 / Math.PI;
    for (let j = 0; j < count; j++) {
      const p = interpolate(a, b, (j + 0.5) / count);
      const start = ground(interpolate(a, b, j / count));
      const end = ground(interpolate(a, b, (j + 1) / count));
      const offset = (preset === 'bridge' ? deck : (start + end) / 2) - ground(p);
      const rise = preset === 'bridge' ? 0 : (end - start) / TILE_SIZE_FEET;
      const scaleX = Math.hypot(length / count, rise) / span * (hedge ? 1.45 : 1.02);
      if (offset < MIN_PROP_OFFSET_FEET || offset > MAX_PROP_OFFSET_FEET || scaleX > 8) {
        throw new PathPlanningError('Desnível muito grande para este traçado.');
      }
      props.push({
        ...placement(entry, layer, p), rotationDegrees: yaw,
        rotationZDegrees: Math.atan2(rise, length / count) * 180 / Math.PI,
        scaleX: Math.max(0.1, scaleX), scaleY: hedge ? 2.4 : 1, scaleZ: settings.width,
        yOffsetFeet: offset,
      });
    }
  }
  return props;
}
