import type { AuthoredPath } from '../map/pathData';
import { TerrainGrid } from '../terrain/terrainGrid';
import { applyTerrainTransaction, TerrainStrokeRecorder, type TileDelta } from './history';
import { pathLabels, planPathTerrain, type PathPoint, type PathSettings } from './pathTool';

function tileState(t: TileDelta, before: boolean) {
  return {
    underlayId: before ? t.beforeUnderlay : t.afterUnderlay,
    overlayId: before ? t.beforeOverlay : t.afterOverlay,
    overlayShape: before ? t.beforeShape : t.afterShape,
    overlayRotation: before ? t.beforeRotation : t.afterRotation,
    autoMetadata: before ? t.beforeAutoMeta : t.afterAutoMeta,
    autoBaseUnderlayId: before ? t.beforeAutoBaseUnderlay : t.afterAutoBaseUnderlay,
  };
}

function sameTile(a: ReturnType<typeof tileState>, b: ReturnType<typeof tileState>) {
  return a.underlayId === b.underlayId && a.overlayId === b.overlayId &&
    a.overlayShape === b.overlayShape && a.overlayRotation === b.overlayRotation &&
    a.autoMetadata === b.autoMetadata && a.autoBaseUnderlayId === b.autoBaseUnderlayId;
}

/**
 * Peel off only changes still owned by this path. At crossings the next path inherits
 * the original substrate, so removing it later cannot bring the old route back.
 */
export function withoutPath(grid: TerrainGrid, paths: readonly AuthoredPath[], old: AuthoredPath) {
  const heights = new Map(old.heights.map(h => [h.vz * (grid.width + 1) + h.vx, h]));
  const tiles = new Map(old.tiles.map(t => [t.tz * grid.width + t.tx, t]));
  const index = paths.indexOf(old);
  const remaining = paths.map((path, i) => {
    if (i <= index || path.layer !== old.layer) return path;
    return {
      ...path,
      heights: path.heights.map(h => {
        const key = h.vz * (grid.width + 1) + h.vx;
        const prev = heights.get(key);
        heights.delete(key);
        return prev?.after === h.before ? { ...h, before: prev.before } : h;
      }),
      tiles: path.tiles.map(t => {
        const key = t.tz * grid.width + t.tx;
        const prev = tiles.get(key);
        tiles.delete(key);
        if (!prev || !sameTile(tileState(prev, false), tileState(t, true))) return t;
        return {
          ...t, beforeUnderlay: prev.beforeUnderlay, beforeOverlay: prev.beforeOverlay,
          beforeShape: prev.beforeShape, beforeRotation: prev.beforeRotation,
          beforeAutoMeta: prev.beforeAutoMeta, beforeAutoBaseUnderlay: prev.beforeAutoBaseUnderlay,
        };
      }),
    };
  }).filter(p => p !== old);

  const base = new TerrainGrid(grid.width, grid.length);
  base.loadSnapshot(grid.toSnapshot());
  for (const h of heights.values()) {
    if (base.getHeight(h.vx, h.vz) === h.after) base.setHeight(h.vx, h.vz, h.before);
  }
  for (const t of tiles.values()) {
    if (sameTile(base.getTile(t.tx, t.tz), tileState(t, false))) base.setTileFull(t.tx, t.tz, tileState(t, true));
  }
  return { base, remaining };
}

export function preparePathTerrain(grid: TerrainGrid, paths: readonly AuthoredPath[], old: AuthoredPath | null,
  curve: PathPoint[], settings: PathSettings, deleting: boolean) {
  const { base, remaining } = old ? withoutPath(grid, paths, old) : { base: grid, remaining: paths };
  const result = !deleting && (settings.isRoad || settings.preset === 'river') ?
    planPathTerrain(base, curve, settings) : null;
  // A crossing with identical paving leaves no paint delta. Keep its claim on the core
  // so deleting the earlier road cannot punch a hole in the newer one.
  const ownedTiles = [...(result?.terrain.tiles ?? [])];
  if (settings.isRoad && result && remaining.length) {
    const changed = new Set(ownedTiles.map(t => t.tz * grid.width + t.tx));
    for (const { tx, tz, shape } of result.coverage) {
      if (!shape || changed.has(tz * grid.width + tx)) continue;
      const t = base.getTile(tx, tz);
      ownedTiles.push({
        tx, tz, beforeUnderlay: t.underlayId, afterUnderlay: t.underlayId,
        beforeOverlay: t.overlayId, afterOverlay: t.overlayId,
        beforeShape: t.overlayShape, afterShape: t.overlayShape,
        beforeRotation: t.overlayRotation, afterRotation: t.overlayRotation,
        beforeAutoMeta: t.autoMetadata, afterAutoMeta: t.autoMetadata,
        beforeAutoBaseUnderlay: t.autoBaseUnderlayId, afterAutoBaseUnderlay: t.autoBaseUnderlayId,
      });
    }
  }
  // Keep the new path's own deltas for future edits, and the combined old → new change for undo.
  let change = result?.terrain;
  if (old) {
    const recorder = new TerrainStrokeRecorder(grid, pathLabels[settings.preset]);
    if (result) applyTerrainTransaction(base, result.terrain, 'redo');
    change = recorder.commit(base);
  }
  return { base, remaining, result, change, ownedTiles };
}
