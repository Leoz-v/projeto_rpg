import { describe, expect, it } from 'vitest';
import { buildEffect, effectToForm } from './effect-forms';

describe('editing existing modifiers', () => {
  it('initializes the guided value without changing the target', () => {
    const effect = { type: 'flat_bonus', target: 'speed.walk', value: -5 } as const;
    const form = effectToForm(effect);
    expect(form).toMatchObject({ kind: 'bonus', target: 'speed.walk', value: -5 });
    expect(buildEffect({ ...form, value: -10 })).toEqual({ ok: true, effect: { ...effect, value: -10 } });
  });

  it('preserves notes and advanced effects via lossless JSON', () => {
    const examples = [
      { type: 'flat_bonus', target: 'speed.walk', value: -5, note: 'Origem' },
      { type: 'grant_sense', sense: 'darkvision', range: 60, magicalDarkness: true },
    ] as const;
    for (const effect of examples) {
      const form = effectToForm(effect);
      expect(form.kind).toBe('json');
      expect(buildEffect(form)).toEqual({ ok: true, effect });
    }
  });
});
