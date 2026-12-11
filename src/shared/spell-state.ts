import type { SessionCharacter } from './protocol';

/** Shared with the Host's cast validator and the live UI preview. */
export function spellStateBlock(character: Pick<SessionCharacter, 'name' | 'adjustments' | 'form'>): string | undefined {
  const state = character.adjustments.find(adjustment => adjustment.feature?.noSpells);
  if (state) return `${character.name} não pode conjurar: ${state.name}`;
  if (character.form && !character.form.spells) return `${character.name} não pode conjurar na forma de ${character.form.name}`;
  return undefined;
}
