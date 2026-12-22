import { describe, expect, it } from 'vitest';
import { captureWindowPlacement, restoreWindowBounds, WindowPlacementSchema } from './window-placement';

const primary = { id: 1, workArea: { x: 0, y: 0, width: 1920, height: 1040 } };
const second = { id: 2, workArea: { x: -1440, y: 0, width: 1440, height: 860 } };
const saved = { displayId: second.id, workArea: second.workArea,
  bounds: { x: -1200, y: 100, width: 1000, height: 700 } };

describe('window placement', () => {
  it('restores an unchanged secondary monitor including negative coordinates', () => {
    expect(restoreWindowBounds(saved, [primary, second], primary)).toEqual(saved.bounds);
  });
  it('follows the same monitor when moved and clamps to its new work area', () => {
    const changed = { id: 2, workArea: { x: 1920, y: -40, width: 800, height: 600 } };
    expect(restoreWindowBounds(saved, [primary, changed], primary)).toEqual({ x: 1920, y: -40, width: 800, height: 600 });
  });
  it('centers the saved size on the primary display when the monitor goes away', () => {
    expect(restoreWindowBounds(saved, [primary], primary)).toEqual({ x: 460, y: 170, width: 1000, height: 700 });
  });
  it('moves normal bounds to the display currently occupied by a maximized window', () => {
    expect(captureWindowPlacement(saved.bounds, primary, second.id)).toEqual({
      displayId: 1, workArea: primary.workArea, bounds: { x: 460, y: 170, width: 1000, height: 700 },
    });
  });
  it('rejects corrupt or nonpositive saved geometry', () => {
    expect(WindowPlacementSchema.safeParse({ ...saved, bounds: { ...saved.bounds, width: -10 } }).success).toBe(false);
    expect(WindowPlacementSchema.safeParse({ ...saved, bounds: { ...saved.bounds, x: Infinity } }).success).toBe(false);
  });
});
