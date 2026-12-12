import { describe, expect, it } from 'vitest';
import { measureOverlay } from './measure-overlay.test-support';
import { contextMenuPositionOptions } from '../context-menu/FloatingContextMenu';
import { overlayAnchorVisible, overlayViewport } from './overlay-viewport';
import { overlayThemeValues } from './overlay-theme';

describe('overlay viewport and local theme', () => {
  it('clips disconnected geometry to the current visual viewport, including its offsets', async () => {
    const visualViewport = { offsetLeft: 40, offsetTop: 50, width: 160, height: 120 } as VisualViewport;
    const viewport = overlayViewport({ innerWidth: 500, innerHeight: 450, visualViewport });
    expect(viewport).toEqual({ left: 40, top: 50, width: 160, height: 120 });
    expect(overlayAnchorVisible({ left: 12, right: 40, top: 65, bottom: 80 }, viewport)).toBe(false);
    expect(overlayAnchorVisible({ left: 12, right: 41, top: 65, bottom: 80 }, viewport)).toBe(true);
    expect(await measureOverlay(contextMenuPositionOptions, { x: 300, y: 200, width: 0, height: 0 },
      { width: 50, height: 40 }, { x: viewport.left, y: viewport.top, width: viewport.width, height: viewport.height })).toEqual({ left: 142, top: 122 });
  });

  it('carries theme colors, not unrelated rules or images, across the portal', () => {
    const values: Record<string, string> = {
      '--t5e-theme-color-default': ' red ',
      '--t5e-color-rarity-rare': 'purple',
      '--t5e-color-spellcasting-innate': 'green',
      '--t5e-sheet-header-bg': 'url(private.jpg)',
      '--host-ui-size': '42px',
    };
    const properties = Object.keys(values);
    expect(Object.fromEntries(overlayThemeValues({
      length: properties.length, item: i => properties[i] ?? '', getPropertyValue: key => values[key] ?? '',
    }))).toEqual({
      '--t5e-theme-color-default': 'red', '--t5e-color-rarity-rare': 'purple', '--t5e-color-spellcasting-innate': 'green',
    });
  });
});
