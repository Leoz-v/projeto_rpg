import { describe, expect, it, vi } from 'vitest';
import { getTooltipPosition } from './tooltips/TooltipPortal';
import { extensionEnabled, invokeExtension } from './components/ExtensionBoundary';

describe('tooltip positioning', () => {
  it('prefers the area above the trigger when there is room', () => {
    expect(getTooltipPosition({ left: 100, top: 150, bottom: 170, width: 40 }, { width: 80, height: 50 }, 300, 300))
      .toEqual({ left: 80, top: 92 });
  });

  it('prefers the right of a sidebar trigger and flips left near the edge', () => {
    expect(getTooltipPosition({ left: 20, top: 100, bottom: 120, width: 40 }, { width: 80, height: 50 }, 300, 300, 0, 0, 'RIGHT')).toEqual({ left: 68, top: 85 });
    expect(getTooltipPosition({ left: 250, top: 100, bottom: 120, width: 40 }, { width: 80, height: 50 }, 300, 300, 0, 0, 'RIGHT')).toEqual({ left: 162, top: 85 });
  });

  it('clamps the tooltip to the viewport on both axes', () => {
    expect(getTooltipPosition({ left: 280, top: 10, bottom: 35, width: 40 }, { width: 100, height: 280 }, 300, 300))
      .toEqual({ left: 192, top: 12 });
  });

  it('places an oversized tooltip at the minimum inset', () => {
    expect(getTooltipPosition({ left: 0, top: 0, bottom: 20, width: 5 }, { width: 500, height: 500 }, 300, 300))
      .toEqual({ left: 8, top: 8 });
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
