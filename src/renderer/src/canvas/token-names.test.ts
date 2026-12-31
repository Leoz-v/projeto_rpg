import { describe, expect, it } from 'vitest';
import {
  coveredLabels, coveredScreenLabels, fitTokenNameLabel, resolveTokenNameLabel, splitTokenName,
  TOKEN_MIN_NAME_PX, TOKEN_NAME_FONT_SIZE,
} from './token-names';

describe('map captions', () => {
  it('keeps the distinguishing number without treating an embedded digit as a suffix', () => {
    expect(splitTokenName(' Guardião da montanha 12 ')).toEqual({ stem: 'Guardião da montanha', number: '12', mark: 'G12' });
    expect(splitTokenName('Nível 5 de 9A').number).toBe('');
    expect(splitTokenName('Águia').mark).toBe('Á');
  });

  it('hides only captions that overlap another piece, including across cell boundaries', () => {
    const pieces = [
      { id: 'left', x: 0, y: 0, width: 100, height: 100 },
      { id: 'right', x: 100, y: 0, width: 100, height: 100 },
      { id: 'below', x: 100, y: 100, width: 100, height: 100 },
    ];
    expect(coveredLabels(pieces, 16, 32)).toEqual(new Set(['right']));
    expect(coveredLabels([...pieces, { id: 'tiny', x: -4, y: 128, width: 50, height: 50 }], 16, 32)).toEqual(new Set(['left', 'right']));
  });

  it('hides zoomed-out or covered captions unless the token is selected or active', () => {
    expect(resolveTokenNameLabel({ allowed: true, important: false, covered: false, cellScreenPx: 30, baseScale: 1 }).visible).toBe(false);
    const zoomedOutSelected = resolveTokenNameLabel({ allowed: true, important: true, covered: true, cellScreenPx: 30, baseScale: 1 });
    expect(zoomedOutSelected.visible).toBe(true);
    expect(zoomedOutSelected.scale).toBeCloseTo(TOKEN_MIN_NAME_PX / TOKEN_NAME_FONT_SIZE);

    const zoomedIn = resolveTokenNameLabel({ allowed: true, important: false, covered: false, cellScreenPx: 60, baseScale: 0.8 });
    expect(zoomedIn.visible).toBe(true);
    expect(zoomedIn.scale).toBeCloseTo(0.8 * 0.6);

    expect(resolveTokenNameLabel({ allowed: true, important: false, covered: true, cellScreenPx: 60, baseScale: 1 }).visible).toBe(false);
    expect(resolveTokenNameLabel({ allowed: false, important: true, covered: false, cellScreenPx: 100, baseScale: 1 }).visible).toBe(false);
  });

  it('detects screen-space label overlap with other tokens without self-collision', () => {
    const covered = coveredScreenLabels([
      { id: 'a', body: { x: 0, y: 0, width: 50, height: 50 }, label: { x: 0, y: 54, width: 50, height: 14 } },
      { id: 'b', body: { x: 0, y: 60, width: 50, height: 50 }, label: { x: 0, y: 114, width: 50, height: 14 } },
    ]);
    expect(covered).toEqual(new Set(['a']));
  });

  it('truncates long names while preserving trailing numbers and computes fallback scale', () => {
    let scale = 1;
    const label = {
      text: 'Goblin Arqueiro 12',
      get width() { return this.text.length * 10; },
      scale: { set(v: number) { scale = v; } },
    };
    const result = fitTokenNameLabel(label, 'Goblin Arqueiro 12', false, 100);
    expect(label.text).toMatch(/^G.*… 12$/);
    expect(label.width * result).toBeLessThanOrEqual(96);
    expect(scale).toBe(result);
  });
});
