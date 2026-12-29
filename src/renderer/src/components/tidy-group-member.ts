import { currentHitPoints } from 'rules-engine/hit-points';
import { availableHitDice } from 'rules-engine/rest';
import { ABILITIES, SKILLS } from 'rules-engine/schemas';
import type { DerivedSheet } from 'rules-engine';
import type { TidyGroupMember } from '../tidy';
import { purseInCp, COIN_VALUE_CP } from 'rules-engine/coins';
import type { CharacterSheetView } from '../../../shared/ipc';
import type { SessionCharacter } from '../../../shared/protocol';
import { convertLength, lengthUnitLabel } from '../store/measurements';
import { nameOf, SENSE_LABEL } from './sheet-labels';

const SPEED_LABEL = { walk: 'Caminhada', fly: 'Voo', swim: 'Natação', climb: 'Escalada', burrow: 'Escavação' } as const;
const PROFICIENCY_LABEL = { none: 'Sem proficiência', proficient: 'Proficiente', expertise: 'Especialização' } as const;

export function projectGroupStatistics(sheet: DerivedSheet, names: Readonly<Record<string, string>>) {
  return {
    ac: sheet.ac.total,
    passivePerception: sheet.skills.perception.passive.total,
    passiveInvestigation: sheet.skills.investigation.passive.total,
    passiveInsight: sheet.skills.insight.passive.total,
    abilities: Object.fromEntries(ABILITIES.map(key => [key, {
      score: sheet.abilities[key].total, mod: sheet.abilities[key].modifier,
      save: sheet.saves[key].total, proficient: sheet.saves[key].proficient,
    }])),
    skills: Object.fromEntries(SKILLS.map(key => [key, {
      ability: sheet.skills[key].ability, total: sheet.skills[key].total,
      passive: sheet.skills[key].passive.total, proficient: sheet.skills[key].proficiency !== 'none',
    }])),
    speed: { value: convertLength(sheet.speed.walk.total), units: lengthUnitLabel() },
    traits: {
      languages: sheet.proficiencies.languages.map(key => ({ key, label: nameOf(key, names) })),
      speeds: (Object.keys(SPEED_LABEL) as (keyof typeof SPEED_LABEL)[]).flatMap(key => {
        const value = sheet.speed[key].total;
        return value > 0 ? [{ key, label: SPEED_LABEL[key], value: convertLength(value), units: lengthUnitLabel() }] : [];
      }),
      senses: [...new Set(sheet.senses.map(sense => sense.sense))].map(key => ({
        key, label: SENSE_LABEL[key], value: convertLength(Math.max(...sheet.senses.filter(sense => sense.sense === key).map(sense => sense.range))), units: lengthUnitLabel(),
      })),
      tools: sheet.proficiencies.tools.filter(tool => tool.level !== 'none').map(tool => ({
        key: tool.id, label: nameOf(tool.id, names), proficiency: PROFICIENCY_LABEL[tool.level],
      })),
      masteries: sheet.weaponMasteries.map(key => ({ key, label: nameOf(key, names) })),
    },
  };
}

/** Only the host's authorized current-revision sheet supplies private values.
 * Keep the public identity and the legacy hpKnown marker when it is absent. */
export function projectGroupMember(character: SessionCharacter, authorized: boolean, snapshot?: CharacterSheetView): TidyGroupMember {
  const sheet = authorized ? snapshot?.sheet : undefined;
  const identity = {
    id: character.id, name: character.name, actorType: 'character' as const, isCharacter: true,
    image: character.portrait === null ? null : `vtt-asset://${character.portrait}`,
    canObserve: authorized, contributesStatistics: !!sheet, hpKnown: !!sheet,
  };
  if (!sheet) return { ...identity, subtitle: authorized ? 'Estatísticas indisponíveis' : 'Visualização limitada', hp: { value: 0, max: 0 } };
  const dice = availableHitDice(sheet.hitDice, character.hitDiceSpent);
  return {
    ...identity,
    subtitle: `Nível ${sheet.level}`,
    hp: { value: currentHitPoints(sheet.hpMax.total, character.hp), max: sheet.hpMax.total, temp: character.hp.temp },
    hitDice: { value: dice.reduce((sum, die) => sum + die.available, 0), max: dice.reduce((sum, die) => sum + die.count, 0) },
    inspiration: character.heroicInspiration,
    ...projectGroupStatistics(sheet, snapshot?.names ?? {}),
    inventorySummary: {
      wealth: { value: (purseInCp(character.inventory.currency) + (character.inventory.containers ?? []).reduce((sum, container) => sum + purseInCp(container.currency), 0)) / COIN_VALUE_CP.gp, denomination: 'PO' },
      dead: character.deathSaves.dead,
      ...(sheet.inventoryLoad.unknownItems === 0 && sheet.inventoryLoad.capacity !== undefined ? { load: { value: sheet.inventoryLoad.weight, max: sheet.inventoryLoad.capacity, units: 'lb' } } : {}),
    },
  };
}
