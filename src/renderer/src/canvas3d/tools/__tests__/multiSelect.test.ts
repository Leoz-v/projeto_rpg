import { describe, expect, it } from 'vitest';
import {
  computeGroupCentroid,
  computeGroupDragUpdates,
  computeGroupYawRotationUpdates,
  isPointInScreenRect,
  mergeSelectionIds,
  normalizeScreenRect,
  normalizeSelectionIds,
  selectItemsInScreenRect,
  toggleSelectionId,
} from '../multiSelect';

describe('multiSelect helpers', () => {
  it('normalizes selection IDs by deduplicating and filtering against valid IDs', () => {
    expect(normalizeSelectionIds(['a', 'b', 'a', '', 'c'])).toEqual(['a', 'b', 'c']);
    expect(normalizeSelectionIds(['a', 'b', 'c'], new Set(['b', 'c', 'd']))).toEqual(['b', 'c']);
  });

  it('toggles an ID in and out of a selection while keeping newly added ID last (primary)', () => {
    expect(toggleSelectionId([], 'a')).toEqual(['a']);
    expect(toggleSelectionId(['a'], 'b')).toEqual(['a', 'b']);
    expect(toggleSelectionId(['a', 'b', 'c'], 'b')).toEqual(['a', 'c']);
    expect(toggleSelectionId(['a'], 'a')).toEqual([]);
  });

  it('merges marquee matches in replace mode or additive mode', () => {
    expect(mergeSelectionIds(['a', 'b'], ['c', 'd'], false)).toEqual(['c', 'd']);
    expect(mergeSelectionIds(['a', 'b'], ['b', 'c'], true)).toEqual(['a', 'b', 'c']);
  });

  it('normalizes marquee rectangles regardless of drag direction and hit-tests projected points', () => {
    const rect = normalizeScreenRect(200, 150, 80, 40);
    expect(rect).toEqual({ x: 80, y: 40, width: 120, height: 110 });
    expect(isPointInScreenRect({ x: 80, y: 40 }, rect)).toBe(true);
    expect(isPointInScreenRect({ x: 200, y: 150 }, rect)).toBe(true);
    expect(isPointInScreenRect({ x: 79, y: 100 }, rect)).toBe(false);

    const items = [
      { id: 'inside-1', sx: 100, sy: 60 },
      { id: 'outside', sx: 300, sy: 60 },
      { id: 'behind', sx: Number.NaN, sy: Number.NaN },
      { id: 'inside-2', sx: 199, sy: 149 },
    ];
    const matched = selectItemsInScreenRect(items, rect, (item) =>
      Number.isFinite(item.sx) ? { x: item.sx, y: item.sy } : null
    );
    expect(matched).toEqual(['inside-1', 'inside-2']);
  });

  it('computes rigid group drag updates while preserving relative offsets and clamping to map bounds', () => {
    const snapshots = [
      { id: 'p1', tileX: 4, tileZ: 5, yOffsetFeet: 0 },
      { id: 'p2', tileX: 6, tileZ: 7, yOffsetFeet: 5 },
    ];

    // Move anchor p1 from (4, 5, 0) to (10, 8, 2.5)
    const moved = computeGroupDragUpdates(snapshots, 'p1', 10, 8, 2.5, 20, 20);
    expect(moved).toEqual([
      { id: 'p1', tileX: 10, tileZ: 8, yOffsetFeet: 2.5 },
      { id: 'p2', tileX: 12, tileZ: 10, yOffsetFeet: 7.5 },
    ]);

    // Dragging past the map boundary clamps the shared delta rigidly so p1 and p2 stay 2 tiles apart
    const clamped = computeGroupDragUpdates(snapshots, 'p1', 19.5, 19, 0, 20, 20);
    expect(clamped).toEqual([
      { id: 'p1', tileX: 18, tileZ: 18, yOffsetFeet: 0 },
      { id: 'p2', tileX: 20, tileZ: 20, yOffsetFeet: 5 },
    ]);
  });

  it('computes group centroid and rotates multi-selected props around it on the Y axis', () => {
    expect(computeGroupCentroid([{ tileX: 4, tileZ: 6 }, { tileX: 8, tileZ: 6 }])).toEqual({
      tileX: 6,
      tileZ: 6,
    });

    const snapshots = [
      { id: 'left', tileX: 4, tileZ: 6, yOffsetFeet: 0, rotationDegrees: 0, rotationXDegrees: 0, rotationZDegrees: 0 },
      { id: 'right', tileX: 8, tileZ: 6, yOffsetFeet: 0, rotationDegrees: 90, rotationXDegrees: 0, rotationZDegrees: 0 },
    ];

    // +90 deg Y yaw maps (+2, 0) -> (0, -2) and (-2, 0) -> (0, +2) around centroid (6, 6)
    const rotated = computeGroupYawRotationUpdates(snapshots, 90, 20, 20);
    expect(rotated[0]!.id).toBe('left');
    expect(rotated[0]!.tileX).toBeCloseTo(6, 5);
    expect(rotated[0]!.tileZ).toBeCloseTo(8, 5);
    expect(rotated[0]!.rotationDegrees).toBe(90);

    expect(rotated[1]!.id).toBe('right');
    expect(rotated[1]!.tileX).toBeCloseTo(6, 5);
    expect(rotated[1]!.tileZ).toBeCloseTo(4, 5);
    expect(rotated[1]!.rotationDegrees).toBe(180);
  });
});
