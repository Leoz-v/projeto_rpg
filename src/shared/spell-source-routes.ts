import type { DerivedSheet } from 'rules-engine';
import type { Ability } from 'rules-engine/schemas';
import { classSpellModes, type ClassCastMode } from './spell-class-sources';

type Casting = DerivedSheet['spellcasting'];
type Grant = Casting['granted'][number];
type Known = Casting['castable'][number];

/** The source key is the exact native spellbook row, not a new spell or pool. */
export function sourceClassId(sourceKey: string | undefined): string | undefined {
  return sourceKey?.startsWith('spell:class:') ? sourceKey.split(':')[2] : undefined;
}
export function sourceGrantName(sourceKey: string | undefined): string | undefined {
  return sourceKey?.startsWith('spell:grant:') ? sourceKey.slice('spell:grant:'.length) : undefined;
}

function grantAllows(grant: Grant, spell: Known, mode: ClassCastMode, allGrants: readonly Grant[]): boolean {
  if (mode === 'ritual') return spell.ritual && spell.level > 0;
  if (mode === 'slots') return spell.slots && (grant.uses === 'slot' || (typeof grant.uses === 'object' && grant.uses.slots === true));
  if (spell.free === 'cantrip') return spell.level === 0;
  if (spell.free === 'at_will') return grant.uses === 'at_will';
  if (typeof spell.free !== 'object') return false;
  if (spell.free.resourceId === 'spell_' + spell.spellId) return typeof grant.uses === 'object';
  // The merged Host result does not expose a per-grant resource mapping for
  // feature free-casts. Do not attribute that shared pool if there is ambiguity.
  return allGrants.length === 1;
}

/** undefined means a neutral reference; [] means this exact source cannot use
 * that route. The Host still validates class/ability, resources and the cast. */
export function spellSourceAbilities(casting: Casting, spellId: string, sourceKey: string | undefined, mode: ClassCastMode): Ability[] | undefined {
  const classId = sourceClassId(sourceKey);
  const grantName = sourceGrantName(sourceKey);
  if (classId === undefined && grantName === undefined) return undefined;
  const known = casting.castable.find(spell => spell.spellId === spellId);
  if (!known) return [];
  const candidates = classId !== undefined
    ? casting.classes.filter(c => c.classId === classId && classSpellModes(c, known).includes(mode)).map(c => c.ability)
    : (() => {
      const all = casting.granted.filter(g => g.spellId === spellId);
      return all.filter(g => g.source.name === grantName && grantAllows(g, known, mode, all)).map(g => g.ability);
    })();
  return [...new Set(candidates)].filter(ability => known.casters.some(c => c.ability === ability && (mode === 'ritual' || !c.ritualOnly)));
}
