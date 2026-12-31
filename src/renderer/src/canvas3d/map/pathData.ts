import { z } from 'zod';
import { MAX_HEIGHT_UNITS, MIN_HEIGHT_UNITS } from '../terrain/constants';
import { getOverlayMaterials, getUnderlayMaterials, VOID_OVERLAY_ID } from '../terrain/materials';
import type { HeightDelta, TileDelta } from '../tools/history';
import { pathDefaults, pathLabels, type PathPoint, type PathPreset, type PathSettings } from '../tools/pathTool';
import type { MapLayerId } from './mapDocument';

/** Model IDs are local to the editor. On disk we reference the ordered props array. */
export interface AuthoredPath<Ref = string> {
  layer: MapLayerId;
  points: readonly PathPoint[];
  settings: PathSettings;
  heights: readonly HeightDelta[];
  tiles: readonly TileDelta[];
  props: readonly Ref[];
  water: readonly string[];
}

export function remapPathProps<A, B>(paths: readonly AuthoredPath<A>[], ids: ReadonlyMap<A, B>): AuthoredPath<B>[] {
  return paths.map(path => ({
    ...path, props: path.props.flatMap(id => ids.has(id) ? [ids.get(id)!] : []),
  }));
}

const material = z.int().min(0).max(32767);
const height = z.int().min(MIN_HEIGHT_UNITS).max(MAX_HEIGHT_UNITS);
const byte = z.int().min(0).max(255);
const underlay = material.refine(id => getUnderlayMaterials().some(m => m.id === id));
const settingsSchema = z.object({
  preset: z.enum(Object.keys(pathLabels) as PathPreset[]),
  width: z.number().min(0.5).max(10),
  core: material.refine(id => id !== VOID_OVERLAY_ID && getOverlayMaterials().some(m => m.id === id)),
  shoulder: underlay, verge: underlay, grade: z.boolean(), decorate: z.boolean(),
  depthFeet: z.number().min(1).max(15), rounded: z.boolean(),
}).transform(s => ({ ...pathDefaults(s.preset), ...s }));

/** Malformed editor metadata must never prevent opening the baked terrain. */
export function parsePaths(raw: unknown, width: number, length: number): AuthoredPath<number>[] {
  if (!Array.isArray(raw)) return [];
  const x = z.int().min(0).max(width), zCoord = z.int().min(0).max(length);
  const schema = z.object({
    layer: z.enum(['surface', 'interior']), settings: settingsSchema,
    points: z.array(z.object({ x: z.number().min(0).lt(width), z: z.number().min(0).lt(length) })).min(2),
    props: z.array(z.int().nonnegative()), water: z.array(z.string()),
    heights: z.array(z.object({ vx: x, vz: zCoord, before: height, after: height })).max((width + 1) * (length + 1)),
    tiles: z.array(z.object({
      tx: x.lt(width), tz: zCoord.lt(length),
      beforeUnderlay: material, beforeOverlay: material, beforeShape: byte, beforeRotation: byte,
      beforeAutoMeta: byte, beforeAutoBaseUnderlay: material,
      afterUnderlay: material, afterOverlay: material, afterShape: byte, afterRotation: byte,
      afterAutoMeta: byte, afterAutoBaseUnderlay: material,
    })).max(width * length),
  });
  const paths: AuthoredPath<number>[] = [];
  for (const item of raw) {
    const result = schema.safeParse(item);
    if (result.success) paths.push(result.data);
  }
  return paths;
}
