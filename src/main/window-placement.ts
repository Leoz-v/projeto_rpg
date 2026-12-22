import { z } from 'zod';

const RectSchema = z.strictObject({
  x: z.int(), y: z.int(), width: z.int().positive(), height: z.int().positive(),
});
export type WindowRect = z.infer<typeof RectSchema>;
export const WindowPlacementSchema = z.strictObject({
  displayId: z.int(),
  workArea: RectSchema,
  bounds: RectSchema,
});
export type WindowPlacement = z.infer<typeof WindowPlacementSchema>;
export interface WindowDisplayArea { id: number; workArea: WindowRect }

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Keep the whole restored window in the work area, including after a resolution or DPI change. */
function fit(bounds: WindowRect, area: WindowRect, center: boolean): WindowRect {
  const width = clamp(bounds.width, Math.min(640, area.width), area.width);
  const height = clamp(bounds.height, Math.min(420, area.height), area.height);
  return {
    width, height,
    x: center ? area.x + Math.floor((area.width - width) / 2) : clamp(bounds.x, area.x, area.x + area.width - width),
    y: center ? area.y + Math.floor((area.height - height) / 2) : clamp(bounds.y, area.y, area.y + area.height - height),
  };
}

/** Convert a saved position from the old work area to the same display's current area.
 * A disconnected monitor instead centers the window on the primary display.
 */
export function restoreWindowBounds(saved: WindowPlacement, displays: readonly WindowDisplayArea[], primary: WindowDisplayArea): WindowRect {
  const display = displays.find(item => item.id === saved.displayId);
  if (!display) return fit(saved.bounds, primary.workArea, true);
  const area = display.workArea;
  return fit({
    ...saved.bounds,
    x: area.x + saved.bounds.x - saved.workArea.x,
    y: area.y + saved.bounds.y - saved.workArea.y,
  }, area, false);
}

/** For a maximized window moved to another display, keep its normal size on that display. */
export function captureWindowPlacement(normalBounds: WindowRect, display: WindowDisplayArea, normalDisplayId: number): WindowPlacement {
  return { displayId: display.id, workArea: display.workArea,
    bounds: fit(normalBounds, display.workArea, normalDisplayId !== display.id) };
}
