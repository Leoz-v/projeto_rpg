import { describe, expect, it } from 'vitest';
import { inlineRolls } from './inline-rolls';

describe('inline description rolls', () => {
  it('preserves surrounding text offsets and accepts public and GM roll buttons', () => {
    const text = 'Antes [[/roll 1D6 + 2]]{Bônus} e [[/gr 1dw]] depois';
    const actions = inlineRolls(text);
    expect(actions.map(({ formula, label, visibility }) => ({ formula, label, visibility }))).toEqual([
      { formula: '1d6+2', label: 'Bônus', visibility: 'public' },
      { formula: '1dw', label: '1dw', visibility: 'gm' },
    ]);
    expect(actions.map(({ offset, marker }) => text.slice(offset, offset + marker.length))).toEqual([
      '[[/roll 1D6 + 2]]{Bônus}', '[[/gr 1dw]]',
    ]);
  });

  it('leaves unsupported, escaped, nested and out-of-bounds markup as text', () => {
    const text = '\\[[/r 1d6]] [[[ /r 1d6]]] [[1d6]] [[/br 1d6]] [[/r 10]] [[/r 0d6]] [[/r 10000d6]] [[/r 1 2d6]] [[/r 1d6 + @mod]]';
    expect(inlineRolls(text)).toEqual([]);
  });
});
