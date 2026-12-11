import { describe, expect, it } from 'vitest';
import { getContextMenuPosition } from '../context-menu/FloatingContextMenu';
import { getTooltipPosition } from '../tooltips/TooltipPortal';
import { overlayAnchorVisible, overlayViewport } from './overlay-viewport';
import { overlayThemeValues } from './overlay-theme';

describe('overlay viewport and local theme', () => {
  it('clips disconnected geometry to the current visual viewport, including its offsets', () => {
    const visualViewport = { offsetLeft: 40, offsetTop: 50, width: 160, height: 120 } as VisualViewport;
    const viewport = overlayViewport({ innerWidth: 500, innerHeight: 450, visualViewport });
    expect(viewport).toEqual({ left: 40, top: 50, width: 160, height: 120 });
    expect(overlayAnchorVisible({ left: 12, right: 40, top: 65, bottom: 80 }, viewport)).toBe(false);
    expect(overlayAnchorVisible({ left: 12, right: 41, top: 65, bottom: 80 }, viewport)).toBe(true);
    expect(getContextMenuPosition(300, 200, 50, 40, 160, 120, 40, 50)).toEqual({ left: 142, top: 122 });
    expect(getTooltipPosition({ left: 42, top: 55, bottom: 75, width: 8 }, { width: 50, height: 40 }, 160, 120, 40, 50))
      .toEqual({ left: 48, top: 83 });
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
