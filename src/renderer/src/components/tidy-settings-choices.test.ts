import { describe, expect, it } from 'vitest';
import { knownSpellSelection, settingsChoiceVisible } from './tidy-settings-choices';

describe('Tidy settings choice scopes', () => {
  it('includes only the engine spell choice kinds in the spell pane', () => {
    for (const pick of ['spell', 'known_spell']) {
      expect(settingsChoiceVisible('spells', pick)).toBe(true);
      expect(settingsChoiceVisible('traits', pick)).toBe(false);
    }
    for (const pick of ['proficiency', 'option', 'feat', 'ability', 'skill_expertise']) {
      expect(settingsChoiceVisible('spells', pick)).toBe(false);
      expect(settingsChoiceVisible('traits', pick)).toBe(true);
      expect(settingsChoiceVisible(undefined, pick)).toBe(true);
    }
  });
  it('does not guess the type of unknown or mixed recorded selections', () => {
    const known = new Set(['light', 'shield']);
    expect(knownSpellSelection(['light', 'shield'], known)).toBe(true);
    expect(knownSpellSelection(['light', 'unknown'], known)).toBe(false);
    expect(knownSpellSelection([], known)).toBe(false);
  });
});
