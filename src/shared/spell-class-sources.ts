import type { ClassSpellcasting, DerivedSheet } from 'rules-engine';
import type { Ability } from 'rules-engine/schemas';

type Casting = Pick<DerivedSheet['spellcasting'], 'classes' | 'granted' | 'castable'>;
export type ClassCastMode = 'free' | 'slots' | 'ritual';
export interface SpellClassOption {
  classId: string;
  ability: Ability;
  modes: ClassCastMode[];
}

/** Only independently acquired class spells qualify. Fixed grants have no
 * editable class association. The known spell list and preparation are never changed. */
export function spellClassOptions(casting: Casting, spellId: string): SpellClassOption[] {
  if (casting.granted.some(g => g.spellId === spellId)) return [];
  const spell = casting.castable.find(s => s.spellId === spellId);
  if (!spell) return [];
  return casting.classes.flatMap(c => {
    const modes: ClassCastMode[] = [];
    if (spell.level === 0 && c.cantrips.includes(spellId)) modes.push('free');
    if (spell.level > 0 && c.spells.includes(spellId)) {
      const prepared = c.preparedSpellIds === undefined || c.preparedSpellIds.includes(spellId);
      if (prepared) modes.push('slots');
      if (spell.ritual && (prepared || c.classId === 'wizard')) modes.push('ritual');
    }
    return modes.length ? [{classId:c.classId,ability:c.ability,modes}] : [];
  });
}
export function classSourceForCast(casting: Casting, spellId: string, mode: ClassCastMode, preferred?: string, ability?: Ability): ClassSpellcasting | undefined {
  const candidates=spellClassOptions(casting,spellId).filter(option=>option.modes.includes(mode) && (ability===undefined || option.ability===ability));
  const classes=casting.classes.filter(c=>candidates.some(option=>option.classId===c.classId));
  return classes.find(c=>c.classId===preferred) ?? [...classes].sort((a,b)=>b.saveDc.total-a.saveDc.total||b.attack.total-a.attack.total)[0];
}
export function spellClassChoices(casting: Casting): Record<string,SpellClassOption[]> {
  return Object.fromEntries(casting.castable.flatMap(spell => {
    const options=spellClassOptions(casting,spell.spellId);
    return options.length ? [[spell.spellId,options] as const] : [];
  }));
}
