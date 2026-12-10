import { describe, expect, it } from 'vitest';
import type { CreatureForm } from '../../../shared/protocol';
import { canEndTokenForm, tokenShiftBlockId } from './Forms';

const form: CreatureForm = {
  monsterId: 'wolf', name: 'Wolf', source: { featureId: 'test_form' }, sourceName: 'Test form',
  keepItems: false, keepMental: false, spells: false,
};
const token = { characterId: null, monsterId: 'vampire', form: null };

describe('NPC form control eligibility', () => {
  it('allows only the GM to end a locked form', () => {
    expect(canEndTokenForm(null, true)).toBe(false);
    expect(canEndTokenForm(form, false)).toBe(true);
    expect(canEndTokenForm({ ...form, locked: true }, false)).toBe(false);
    expect(canEndTokenForm({ ...form, locked: true }, true)).toBe(true);
  });

  it('loads the innate selector from the original or swapped block, never a non-swap spell form', () => {
    expect(tokenShiftBlockId(token)).toBe('vampire');
    expect(tokenShiftBlockId({ ...token, form })).toBeNull();
    expect(tokenShiftBlockId({ ...token, form: { ...form, swap: true } })).toBe('wolf');
    expect(tokenShiftBlockId({ ...token, characterId: 'character' })).toBeNull();
  });
});
