import { describe, expect, it, vi } from 'vitest';
import { computePosition, platform as domPlatform, type Platform } from '@floating-ui/react';
import { tooltipPositionOptions } from './tooltips/TooltipPortal';
import { extensionEnabled, invokeExtension } from './components/ExtensionBoundary';

// Supply measured rectangles in Node while running the real Floating UI middleware.
async function getTooltipPosition(
  trigger: Pick<DOMRect, 'left' | 'top' | 'bottom' | 'width'>,
  tip: Pick<DOMRect, 'width' | 'height'>,
  width: number, height: number, x = 0, y = 0, direction?: 'RIGHT',
) {
  const platform: Platform = {
    ...domPlatform,
    isRTL: () => false,
    isElement: () => true,
    getScale: () => ({ x: 1, y: 1 }),
    getOffsetParent: () => ({} as Window),
    convertOffsetParentRelativeRectToViewportRelativeRect: ({ rect }) => rect,
    getElementRects: () => ({
      reference: { x: trigger.left, y: trigger.top, width: trigger.width, height: trigger.bottom - trigger.top },
      floating: { x: 0, y: 0, ...tip },
    }),
    getClippingRect: () => ({ x, y, width, height }),
  };
  const result = await computePosition({} as HTMLElement, {} as HTMLElement, {
    ...tooltipPositionOptions(direction === 'RIGHT'), platform,
  });
  return { left: result.x, top: result.y };
}

describe('tooltip positioning', () => {
  it('prefers the area above the trigger when there is room', async () => {
    expect(await getTooltipPosition({ left: 100, top: 150, bottom: 170, width: 40 }, { width: 80, height: 50 }, 300, 300))
      .toEqual({ left: 80, top: 92 });
  });

  it('prefers the right of a sidebar trigger and flips left near the edge', async () => {
    expect(await getTooltipPosition({ left: 20, top: 100, bottom: 120, width: 40 }, { width: 80, height: 50 }, 300, 300, 0, 0, 'RIGHT')).toEqual({ left: 68, top: 85 });
    expect(await getTooltipPosition({ left: 250, top: 100, bottom: 120, width: 40 }, { width: 80, height: 50 }, 300, 300, 0, 0, 'RIGHT')).toEqual({ left: 162, top: 85 });
  });

  it('clamps the tooltip to the viewport on both axes', async () => {
    expect(await getTooltipPosition({ left: 280, top: 10, bottom: 35, width: 40 }, { width: 100, height: 280 }, 300, 300))
      .toEqual({ left: 192, top: 12 });
  });

  it('places an oversized tooltip at the minimum inset', async () => {
    expect(await getTooltipPosition({ left: 0, top: 0, bottom: 20, width: 5 }, { width: 500, height: 500 }, 300, 300))
      .toEqual({ left: 8, top: 8 });
  });

  it('prefers above, falls below and clamps both axes', async () => {
    expect(await getTooltipPosition({ left: 50, top: 80, bottom: 100, width: 20 }, { width: 40, height: 30 }, 200, 160)).toEqual({ left: 40, top: 42 });
    expect(await getTooltipPosition({ left: 0, top: 5, bottom: 25, width: 10 }, { width: 40, height: 30 }, 200, 160)).toEqual({ left: 8, top: 33 });
    expect(await getTooltipPosition({ left: 190, top: 5, bottom: 155, width: 10 }, { width: 40, height: 30 }, 200, 160)).toEqual({ left: 152, top: 122 });
  });

  it('respects visual viewport offsets', async () => {
    expect(await getTooltipPosition({ left: 42, top: 55, bottom: 75, width: 8 }, { width: 50, height: 40 }, 160, 120, 40, 50))
      .toEqual({ left: 48, top: 83 });
  });

  it('falls back above when neither sidebar placement fits', async () => {
    expect(await getTooltipPosition({ left: 80, top: 100, bottom: 120, width: 40 }, { width: 100, height: 50 }, 200, 200, 0, 0, 'RIGHT'))
      .toEqual({ left: 50, top: 42 });
  });
});

describe('extension failure isolation', () => {
  it('keeps valid predicates and hides a failing extension', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(extensionEnabled('default', undefined, {})).toBe(true);
      expect(extensionEnabled('hidden', () => false, {})).toBe(false);
      expect(extensionEnabled('bad', () => { throw new Error('predicate'); }, {})).toBe(false);
      expect(log).toHaveBeenCalledTimes(1);
    } finally { log.mockRestore(); }
  });

  it('reports synchronous and asynchronous extension action failures', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const report = vi.fn();
      invokeExtension('sync', () => { throw new Error('sync'); }, {}, report);
      invokeExtension('async', async () => { throw new Error('async'); }, {}, report);
      await Promise.resolve();
      expect(report).toHaveBeenCalledWith('sync');
      expect(report).toHaveBeenCalledWith('async');
    } finally { log.mockRestore(); }
  });
});
