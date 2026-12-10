export type CharacterSettingsMode = 'traits' | 'spells';

/** Use the engine's actual pending-choice discriminator, never infer from
 * localized choice titles. Other choices remain in the full build panel. */
export function settingsChoiceVisible(mode: CharacterSettingsMode | undefined, pick: string): boolean {
  const spell = pick === 'spell' || pick === 'known_spell';
  return mode === undefined || (mode === 'spells' ? spell : !spell);
}

/** Recorded selections do not carry their original choice discriminator.
 * In the spell pane show only selections whose picks are all published spells;
 * unknown/mixed selections remain accessible in the full build panel. */
export function knownSpellSelection(picks: readonly string[], spellIds: ReadonlySet<string>): boolean {
  return picks.length > 0 && picks.every(id => spellIds.has(id));
}
