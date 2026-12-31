import type { MapLayerId } from '../map/mapDocument';
import type { PlacedPropSnapshot, WorldLabAssetEntry } from '../render/assetManager';
import { getRotatedFootprint } from '../render/modelScalePolicy';

/** The first entry anchors the group. All coordinates are offsets in tile units. */
export type PlacementClipboard = readonly (
  Omit<PlacedPropSnapshot, 'id' | 'layer' | 'entry'> & { readonly key: string }
)[];

export function copyPlacements(
  snapshots: readonly PlacedPropSnapshot[],
  primaryId: string | null,
  layer: MapLayerId,
): PlacementClipboard | null {
  const primary = snapshots.find(p => p.id === primaryId) ?? snapshots[0];
  if (!primary) return null;
  const entries = [];
  const seen = new Set<string>();
  for (const { id, layer: sourceLayer, entry, tileX, tileZ, ...properties } of snapshots) {
    if (sourceLayer !== layer || seen.has(id)) return null;
    seen.add(id);
    const item = {
      ...properties, key: entry.key,
      tileX: tileX - primary.tileX, tileZ: tileZ - primary.tileZ,
    };
    if (id === primary.id) entries.unshift(item);
    else entries.push(item);
  }
  return entries;
}

type PastePlan =
  | { error: string }
  | { props: Omit<PlacedPropSnapshot, 'id'>[] };

export function planPaste(
  clipboard: PlacementClipboard,
  catalog: readonly WorldLabAssetEntry[],
  layer: MapLayerId,
  grid: { width: number; length: number },
  centered: boolean,
  snapAnchor: (entry: WorldLabAssetEntry, rotation: number) => { x: number; z: number },
): PastePlan {
  const definitions = new Map(catalog.map(entry => [entry.key, entry]));
  const props = [];
  let anchor;
  for (const { key, tileX: dx, tileZ: dz, ...properties } of clipboard) {
    const entry = definitions.get(key);
    if (!entry) return { error: 'Um dos modelos copiados não está mais no catálogo.' };
    anchor ??= snapAnchor(entry, properties.rotationDegrees);
    const tileX = anchor.x + dx;
    const tileZ = anchor.z + dz;
    // Corner, wall and free placement allow anchors on the outer grid edges.
    const footprint = getRotatedFootprint(entry, properties.rotationDegrees);
    const halfX = centered ? footprint.widthTiles / 2 : 0;
    const halfZ = centered ? footprint.lengthTiles / 2 : 0;
    if (!(tileX >= halfX && tileX <= grid.width - halfX &&
          tileZ >= halfZ && tileZ <= grid.length - halfZ)) {
      return { error: 'O grupo não cabe nessa posição. Aproxime o cursor do centro do mapa.' };
    }
    props.push({ ...properties, entry, layer, tileX, tileZ });
  }
  return { props };
}
