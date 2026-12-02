/**
 * Pure multi-object selection, marquee hit-testing, and rigid group-transform
 * utilities for the 3D Map Editor's Asset Select tool.
 */

import { normalizeAngleDegrees } from '../render/propTransform';

export interface ScreenPoint {
  readonly x: number;
  readonly y: number;
}

export interface ScreenRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface PropPositionSnapshot {
  readonly id: string;
  readonly tileX: number;
  readonly tileZ: number;
  readonly yOffsetFeet: number;
}

export interface PropRotationSnapshot extends PropPositionSnapshot {
  readonly rotationDegrees: number;
  readonly rotationXDegrees: number;
  readonly rotationZDegrees: number;
}

/**
 * Deduplicates selection IDs while preserving insertion order, optionally
 * filtering against a set of currently valid IDs.
 */
export function normalizeSelectionIds(
  ids: readonly string[],
  validIds?: ReadonlySet<string>
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of ids) {
    if (!id || seen.has(id)) continue;
    if (validIds && !validIds.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

/**
 * Toggles an ID in a multi-selection list: removes it if already present,
 * otherwise appends it at the end (making it the primary/most-recent selection).
 */
export function toggleSelectionId(currentIds: readonly string[], id: string): string[] {
  const normalized = normalizeSelectionIds(currentIds);
  if (normalized.includes(id)) {
    return normalized.filter((item) => item !== id);
  }
  return [...normalized, id];
}

/**
 * Combines marquee-matched IDs with the current selection.
 * When `additive` is true (Shift held), preserves existing IDs and appends new ones.
 */
export function mergeSelectionIds(
  currentIds: readonly string[],
  matchedIds: readonly string[],
  additive: boolean
): string[] {
  if (!additive) {
    return normalizeSelectionIds(matchedIds);
  }
  return normalizeSelectionIds([...currentIds, ...matchedIds]);
}

/** Normalizes any two corner points into a non-negative screen-space rectangle. */
export function normalizeScreenRect(
  x1: number,
  y1: number,
  x2: number,
  y2: number
): ScreenRect {
  const x = Math.min(x1, x2);
  const y = Math.min(y1, y2);
  return {
    x,
    y,
    width: Math.abs(x2 - x1),
    height: Math.abs(y2 - y1),
  };
}

/** Returns true if a projected screen point lies within `rect` (inclusive). */
export function isPointInScreenRect(point: ScreenPoint, rect: ScreenRect): boolean {
  return (
    point.x >= rect.x &&
    point.x <= rect.x + rect.width &&
    point.y >= rect.y &&
    point.y <= rect.y + rect.height
  );
}

/**
 * Returns IDs of all items whose projected screen coordinate falls inside `rect`.
 */
export function selectItemsInScreenRect<T extends { readonly id: string }>(
  items: readonly T[],
  rect: ScreenRect,
  project: (item: T) => ScreenPoint | null
): string[] {
  const matched: string[] = [];
  for (const item of items) {
    const pt = project(item);
    if (pt && isPointInScreenRect(pt, rect)) {
      matched.push(item.id);
    }
  }
  return matched;
}

/** Computes the arithmetic centroid of a non-empty list of tile positions. */
export function computeGroupCentroid(
  items: readonly { readonly tileX: number; readonly tileZ: number }[]
): { tileX: number; tileZ: number } {
  if (items.length === 0) return { tileX: 0, tileZ: 0 };
  let sumX = 0;
  let sumZ = 0;
  for (const item of items) {
    sumX += item.tileX;
    sumZ += item.tileZ;
  }
  return {
    tileX: sumX / items.length,
    tileZ: sumZ / items.length,
  };
}

/**
 * Computes rigid group-translation updates when dragging an anchor prop to
 * `(targetTileX, targetTileZ, targetYOffsetFeet)`.
 *
 * Clamps the shared `(dx, dz)` translation delta so the entire group stays
 * within `[0, mapWidth] × [0, mapLength]` without squashing props onto the border.
 */
export function computeGroupDragUpdates(
  snapshots: readonly PropPositionSnapshot[],
  anchorId: string,
  targetTileX: number,
  targetTileZ: number,
  targetYOffsetFeet: number,
  mapWidth: number,
  mapLength: number
): PropPositionSnapshot[] {
  const anchor = snapshots.find((s) => s.id === anchorId) ?? snapshots[0];
  if (!anchor) return [];

  let dx = targetTileX - anchor.tileX;
  let dz = targetTileZ - anchor.tileZ;
  const dyFeet = targetYOffsetFeet - anchor.yOffsetFeet;

  // Clamp shared delta so every prop remains inside the map bounds rigidly
  let minDx = -Infinity;
  let maxDx = Infinity;
  let minDz = -Infinity;
  let maxDz = Infinity;

  for (const s of snapshots) {
    minDx = Math.max(minDx, -s.tileX);
    maxDx = Math.min(maxDx, mapWidth - s.tileX);
    minDz = Math.max(minDz, -s.tileZ);
    maxDz = Math.min(maxDz, mapLength - s.tileZ);
  }

  if (minDx <= maxDx) {
    dx = Math.max(minDx, Math.min(maxDx, dx));
  }
  if (minDz <= maxDz) {
    dz = Math.max(minDz, Math.min(maxDz, dz));
  }

  return snapshots.map((s) => ({
    id: s.id,
    tileX: Math.max(0, Math.min(mapWidth, s.tileX + dx)),
    tileZ: Math.max(0, Math.min(mapLength, s.tileZ + dz)),
    yOffsetFeet: s.yOffsetFeet + dyFeet,
  }));
}

/**
 * Rotates a group of props around their shared `(tileX, tileZ)` centroid around the
 * world Y axis by `deltaDegrees`, matching Pixi3D right-handed Y-up yaw convention,
 * and increments each prop's individual `rotationDegrees`.
 */
export function computeGroupYawRotationUpdates(
  snapshots: readonly PropRotationSnapshot[],
  deltaDegrees: number,
  mapWidth: number,
  mapLength: number
): { id: string; tileX: number; tileZ: number; rotationDegrees: number }[] {
  if (snapshots.length === 0) return [];
  if (snapshots.length === 1) {
    const only = snapshots[0]!;
    return [
      {
        id: only.id,
        tileX: only.tileX,
        tileZ: only.tileZ,
        rotationDegrees: normalizeAngleDegrees(only.rotationDegrees + deltaDegrees),
      },
    ];
  }

  const centroid = computeGroupCentroid(snapshots);
  const rad = (deltaDegrees * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  return snapshots.map((s) => {
    const relX = s.tileX - centroid.tileX;
    const relZ = s.tileZ - centroid.tileZ;
    // Matches buildPropRotationQuaternion(0, deltaDegrees, 0) in propTransform.ts
    const rotX = relX * cos + relZ * sin;
    const rotZ = -relX * sin + relZ * cos;
    return {
      id: s.id,
      tileX: Math.max(0, Math.min(mapWidth, centroid.tileX + rotX)),
      tileZ: Math.max(0, Math.min(mapLength, centroid.tileZ + rotZ)),
      rotationDegrees: normalizeAngleDegrees(s.rotationDegrees + deltaDegrees),
    };
  });
}
