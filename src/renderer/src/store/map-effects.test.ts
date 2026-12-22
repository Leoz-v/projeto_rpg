import { describe, expect, it } from 'vitest';
import { parseMapEffects } from './map-effects';

describe('map effects preference', () => {
  it('starts on, with sound, and keeps who had turned the first version off', () => {
    expect(parseMapEffects(null, null)).toEqual({ mode: 'full', volume: 50 });
    expect(parseMapEffects(null, 'off')).toEqual({ mode: 'off', volume: 50 });
    expect(parseMapEffects('{"mode":"numbers","volume":0}', 'off')).toEqual({ mode: 'numbers', volume: 0 });
  });

  it('ignores what it does not understand', () => {
    for (const broken of ['{', 'null', '[]', '{"mode":"loud","volume":900}']) expect(parseMapEffects(broken, null)).toEqual({ mode: 'full', volume: 50 });
  });
});
