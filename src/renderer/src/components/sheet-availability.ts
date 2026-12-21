import type { DerivedSheet, SheetFeatureUse } from 'rules-engine';
import { effectiveConditions } from 'rules-engine/conditions';
import { isPoolUse, wearsHeavyArmor } from 'rules-engine/feature-uses';
import { availableUses } from 'rules-engine/resources';
import { availableSpellSlots } from 'rules-engine/spell-slots';
import type { CharacterSheetView } from '../../../shared/ipc';
import type { IntentData, SessionCharacter, SessionState } from '../../../shared/protocol';
import { classSpellModes } from '../../../shared/spell-class-sources';
import { spellStateBlock } from '../../../shared/spell-state';

type Using = IntentData<'spell.cast'>['using'];

/** As formas de conjurar que a magia permite agora, com o rótulo para a tela. */
export function waysToCast(sheet: DerivedSheet, character: SessionCharacter, spellId: string): { key: string; label: string; using: Using }[] {
  if (!sheet.spellcasting.canCast || spellStateBlock(character)) return [];
  const castable = sheet.spellcasting.castable.find((c) => c.spellId === spellId);
  if (!castable || !castable.casters.length) return [];
  const ways: { key: string; label: string; using: Using }[] = [];
  const { free } = castable;
  if (free === 'cantrip') ways.push({ key: 'free', label: 'Truque', using: 'free' });
  else if (free === 'at_will') ways.push({ key: 'free', label: 'À vontade', using: 'free' });
  else if (free) {
    const resource = sheet.resources.find((r) => r.id === free.resourceId);
    const left = resource ? availableUses(resource.max, character.resourcesSpent, resource.id) : 0;
    if (resource && left > 0) ways.push({ key: 'free', label: `Uso gratuito (${left}/${resource.max})`, using: 'free' });
  }
  if (castable.slots) {
    const { levels, pact } = availableSpellSlots(sheet.spellcasting, character.spellSlotsSpent);
    for (const pool of levels) {
      if (pool.level >= castable.level && pool.available > 0) ways.push({ key: `slot-${pool.level}`, label: `Espaço de ${pool.level}º (${pool.available}/${pool.total})`, using: { slot: { level: pool.level } } });
    }
    if (pact && pact.level >= castable.level && pact.available > 0) ways.push({ key: 'pact', label: `Espaço de Pacto ${pact.level}º (${pact.available}/${pact.total})`, using: { slot: 'pact' } });
  }
  if (castable.ritual && castable.level > 0) ways.push({ key: 'ritual', label: 'Ritual (sem espaço, +10 min)', using: 'ritual' });
  return ways.filter(way => way.using === 'ritual' || castable.casters.some(caster => !caster.ritualOnly));
}


export function spellRowAvailable(sheet: DerivedSheet, character: SessionCharacter, row: { id: string; sourceKey?: string; sourceLabel?: string }): boolean {
  const spell = sheet.spellcasting.castable.find(entry => entry.spellId === row.id);
  if (!spell) return false;
  const ways = waysToCast(sheet, character, row.id);
  if (row.sourceKey?.startsWith('spell:class:')) {
    const id = row.sourceKey.split(':')[2];
    const caster = sheet.spellcasting.classes.find(entry => entry.classId === id);
    return !!caster && ways.some(way => classSpellModes(caster, spell).includes(typeof way.using === 'object' ? 'slots' : way.using));
  }
  if (row.sourceKey?.startsWith('spell:grant:')) {
    const allGrants = sheet.spellcasting.granted.filter(entry => entry.spellId === row.id);
    const grants = allGrants.filter(entry => entry.source.name === row.sourceLabel);
    return grants.some(grant => ways.some(way => {
      if (way.using === 'ritual') return true;
      if (typeof way.using === 'object') return grant.uses === 'slot' || (typeof grant.uses === 'object' && grant.uses.slots === true);
      if (spell.level === 0) return true;
      if (spell.free === 'at_will') return grant.uses === 'at_will';
      if (typeof spell.free !== 'object') return false;
      if (spell.free.resourceId === `spell_${row.id}`) return typeof grant.uses === 'object';
      // A feature-granted free pool has no per-grant attribution in the
      // merged castable projection. Use it only with a unique exact source.
      return allGrants.length === 1;
    }));
  }
  return ways.length > 0;
}

function resourceBalance(sheet: DerivedSheet, character: SessionCharacter, id: string) {
  const resource = sheet.resources.find(row => row.id === id);
  return resource ? availableUses(resource.max, character.resourcesSpent, id) : 0;
}

/** Preflight gates independent of choosing a target, damage type or roll. */
export function featureActivityAvailable(sheet: DerivedSheet, character: SessionCharacter, state: SessionState,
  activityId: string, details?: CharacterSheetView['inventoryDetails']): boolean {
  const matches = sheet.featureUses.filter(use => use.id === activityId);
  const use: SheetFeatureUse | undefined = matches[0];
  if (matches.length !== 1 || !use || character.deathSaves.dead || use.onHit !== undefined) return false;
  if (use.during === 'short_rest' && !(state.rest?.kind === 'short' && state.rest.characterIds.includes(character.id))) return false;
  if (use.marked !== undefined && !character.marks[use.marked]) return false;
  if (use.forbidHeavyArmor) {
    const definitions = Object.values(details ?? {}).flatMap(row => row.base ? [row.definition, row.base] : [row.definition]);
    if (wearsHeavyArmor(character.inventory, id => definitions.find(item => item.id === id))) return false;
  }
  if (use.cost) {
    const { resourceId, amount, fallback } = use.cost;
    const variable = isPoolUse(use);
    if (resourceBalance(sheet, character, resourceId) < (variable ? 1 : amount) &&
        (!fallback || variable || resourceBalance(sheet, character, fallback.resourceId) < fallback.amount)) return false;
  }
  if (use.whenEmpty !== undefined && resourceBalance(sheet, character, use.whenEmpty) > 0) return false;
  const combat = state.combat;
  const currentToken = combat?.combatants[combat.turn]?.tokenId;
  if (use.oncePerTurn && combat && currentToken && combat.combatants.some(entry => state.tokens[entry.tokenId]?.characterId === character.id) &&
    combat.usedRiders?.some(row => row.riderId === use.id && row.characterId === character.id &&
      row.round === combat.round && row.turnTokenId === currentToken)) return false;
  if (use.slotCost) {
    const { levels, pact } = availableSpellSlots(sheet.spellcasting, character.spellSlotsSpent);
    const { minLevel, maxLevel } = use.slotCost;
    if (![...levels, ...(pact ? [pact] : [])].some(pool => pool.level >= minLevel && pool.level <= maxLevel && pool.available > 0)) return false;
  }
  const regains = use.parts.filter(part => part.kind === 'regain');
  if (regains.length > 0 && regains.length === use.parts.length && regains.every(part => (character.resourcesSpent[part.resource] ?? 0) < 1)) return false;
  return true;
}

export function wildShapeAvailable(sheet: DerivedSheet, character: SessionCharacter): boolean {
  return !character.deathSaves.dead &&
    !effectiveConditions(character.conditions.active.map(row => row.condition)).has('incapacitated') &&
    sheet.knownForms.length > 0 && resourceBalance(sheet, character, 'wild_shape') > 0;
}
