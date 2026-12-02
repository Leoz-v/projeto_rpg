import { describe, expect, it } from 'vitest';
import { splitModifier } from './adapter';

describe('tidy-sheet adapter helpers', () => {
  it('splits positive, zero, and negative modifiers cleanly', () => {
    expect(splitModifier(4)).toEqual({ sign: '+', value: '4' });
    expect(splitModifier(0)).toEqual({ sign: '+', value: '0' });
    expect(splitModifier(-2)).toEqual({ sign: '-', value: '2' });
  });
});
