import { describe, expect, it } from 'vitest';
import { coveredLabels, splitTokenName } from './token-names';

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
});
