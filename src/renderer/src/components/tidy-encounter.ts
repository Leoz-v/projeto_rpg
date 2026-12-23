import { npcBlockKey, type MonsterBlockView, type NpcDefenseView, type TableView } from '../../../shared/ipc';
import type { TidyEncounterMember, TidyEncounterSheetData, TidyGroupMember, TidyGroupTrait } from '../tidy';
import { currentHitPoints } from 'rules-engine/hit-points';
import type { EncounterBlueprint } from '../../../shared/protocol';
import { SIZE_LABEL } from './sheet-labels';
import { npcCreatureTypeLabel, npcMovementPills } from '../tidy/quadrone/components/NpcTraits';
import { senseLabel } from '../tidy/quadrone/labels';

export type EncounterMember = TidyEncounterMember & { crKnown: boolean; xpKnown: boolean; current: boolean };
export type EncounterData = Omit<TidyEncounterSheetData, 'members'> & {
  members: EncounterMember[];
  round?: number;
  supportsTreasure: false;
};

function blockStatistics(id: string, name: string, image: string | null, block: MonsterBlockView, effective?:NpcDefenseView): TidyGroupMember {
  const creature = block.creature;
  const trait = (label: string): TidyGroupTrait => ({ key: label, label });
  const speeds = npcMovementPills(effective?.speed??creature.speed).map(pill => ({ key: pill.key ?? pill.label, label: pill.label, ...(typeof pill.value === 'number' ? { value: pill.value } : {}), ...(pill.units ? { units: pill.units } : {}) }));
  const defenses = effective??block.defenses;
  const senses = (effective?.senseEntries ?? block.defenses?.senseEntries ?? []).map(entry => ({ key: entry.sense, label: senseLabel(entry.sense), value: entry.feet, units: 'ft' }));
  const specials = [
    ...(defenses?.resistances ?? []).map(label => 'Resistência: ' + label),
    ...(defenses?.immunities ?? []).map(label => 'Imunidade: ' + label),
    ...(defenses?.vulnerabilities ?? []).map(label => 'Vulnerabilidade: ' + label),
    ...(defenses?.conditionImmunities ?? []).map(label => 'Imunidade a condição: ' + label),
    ...creature.notes,
  ].map(trait);
  return {
    id, name, image, actorType: 'npc', contributesStatistics: true, hp: { value: creature.hp.average, max: creature.hp.average },
    passivePerception: creature.passivePerception,
    skills: Object.fromEntries((block.skillEntries ?? []).map(entry => [entry.key, {
      ability: entry.ability, total: entry.bonus, ...(entry.passive !== undefined ? { passive: entry.passive } : {}),
      ...(entry.proficiency === undefined ? {} : { proficient: entry.proficiency > 0 }),
    }])),
    traits: {
      languages: creature.languages ? [trait(creature.languages)] : [],
      speeds, senses, specials,
    },
  };
}

export function plannedEncounterMembers(variant: EncounterBlueprint['variants'][number], blocks: ReadonlyMap<string, MonsterBlockView>): EncounterMember[] {
  return variant.enemies.map((row, index) => {
    const block = blocks.get(row.monsterId), creature = block?.creature;
    const id = 'planned:' + variant.name + ':' + String(index);
    const name = creature?.name ?? row.monsterId;
    const image = block?.artwork ? 'vtt-asset://' + block.artwork : null;
    const count = variant.rolledQuantities?.[index] ?? row.positions.length;
    const prepared = variant.preparedHp?.filter(h => h.row === index) ?? [];
    const maxes = creature && prepared.length ? Array.from({ length: count }, (_, slot) => prepared.find(h => h.slot === slot)?.max ?? creature.hp.average) : [];
    const hpSummary = maxes.length ? String(Math.min(...maxes)) + (Math.min(...maxes) === Math.max(...maxes) ? '' : '–' + String(Math.max(...maxes))) : undefined;
    return {
      id, name, image, monsterId: row.monsterId, plannedRow: index, planned: true, quantity: variant.rolledQuantities?.[index] ?? row.positions.length, minQuantity: variant.rolledQuantities?.[index] ?? row.min,
      ...(row.quantityFormula === undefined ? {} : { quantityFormula: row.quantityFormula }),
      cr: creature?.cr ?? 0, xp: creature?.xp ?? 0, crKnown: !!creature, xpKnown: !!creature, current: false,
      ...(creature ? { subtitle: creature.size.map(size => SIZE_LABEL[size]).join(' / ') + ' · ' + npcCreatureTypeLabel(creature),
        creatureType: npcCreatureTypeLabel({ ...creature, tags: [] }), ac: creature.ac,
        hpFormula: creature.hp.formula, hp: { value: creature.hp.average, max: creature.hp.average } } : {}),
      ...(hpSummary ? { hpSummary, hpTooltip: maxes.map((max, i) => String(i+1) + ': ' + String(max) + ' PV').join(' · ') } : {}),
      ...(block && variant.rolledQuantities?.[index] !== 0 ? { statistics: blockStatistics(id, name, image, block) } : {}),
    };
  });
}

/** Antes do combate, os tokens do mapa; durante, a ordem autoritativa de turnos. */
export function encounterTokenIds(view: TableView, mapId: string): string[] {
  const { combat, tokens } = view.state;
  return combat
    ? combat.combatants.map((entry) => entry.tokenId).filter((id) => tokens[id]?.mapId === mapId)
    : Object.values(tokens).filter((token) => token.mapId === mapId && !token.dead).map((token) => token.id);
}

export function buildEncounterData(view: TableView, mapId: string,
  blocks: ReadonlyMap<string, MonsterBlockView>, maxima: Readonly<Record<string, number>>, roster?: readonly string[], armorClasses: Readonly<Record<string, number>> = {}, npcViews:Readonly<Record<string,NpcDefenseView>>={},
): EncounterData {
  const { state } = view;
  const combat = state.combat;
  const initiative = new Map(combat?.combatants.map((entry) => [entry.tokenId, entry.initiative]));
  const currentId = combat?.preparing || combat?.hiddenTurn ? undefined : combat?.combatants[combat.turn]?.tokenId;
  const members = (!roster ? encounterTokenIds(view, mapId) : roster.filter((id) => state.tokens[id]?.mapId === mapId)).flatMap((id): EncounterMember[] => {
    const token = state.tokens[id];
    if (!token) return [];
    const character = token.characterId === null ? undefined : state.characters[token.characterId];
    const monsterId = token.form?.monsterId ?? token.monsterId;
    const effective=npcViews[token.id];
    const activeBlock=effective?.resolved?.key===npcBlockKey(token)?effective.resolved.block:undefined;
    const published=monsterId===null?undefined:blocks.get(monsterId);
    const resolved=activeBlock??published;
    const block = resolved?.creature;
    const hpMax = character && Object.hasOwn(maxima, character.id) ? maxima[character.id] : token.hp?.max;
    const hpState = character ? character.hp : token.hp;
    const earnsXp = !character && token.monsterId !== null && token.summon === null;
    const hash = character ? character.portrait ?? token.image : token.npcPortrait === undefined ? token.image ?? resolved?.artwork : token.npcPortrait;
    const image = hash ? 'vtt-asset://' + hash : null;
    return [{
      id: token.id, tokenId: token.id, name: token.name, image, quantity: 1,
      ...(block && !character ? { subtitle: SIZE_LABEL[token.size] + ' · ' + npcCreatureTypeLabel(block), creatureType: npcCreatureTypeLabel({ ...block, tags: [] }) } : { subtitle: character ? 'Personagem' : SIZE_LABEL[token.size] }),
      ...(resolved && !character ? { statistics: blockStatistics(token.id, token.name, image, resolved,effective) } : {}),
      cr: block?.cr ?? 0, crKnown: block !== undefined && !character,
      xp: earnsXp ? published?.creature.xp ?? block?.xp ?? 0 : 0, xpKnown: !earnsXp || block !== undefined,
      initiative: initiative.get(id) ?? null, current: id === currentId,
      ...(hpMax !== undefined && hpState ? { hp: { value: currentHitPoints(hpMax, hpState), max: hpMax }, hpTooltip: 'PV: ' + String(currentHitPoints(hpMax,hpState)) + '/' + String(hpMax) + ' · Temporários: ' + String(hpState.temp) } : {}),
      ...(token.monsterId ? { monsterId: token.monsterId } : {}), ...(block ? { hpFormula: block.hp.formula } : {}),
      ...(armorClasses[token.id] !== undefined ? { ac: armorClasses[token.id] } : block && !character ? { ac: block.ac } : {}),
    }];
  });
  const hasCombat = combat !== null;
  return {
    id: JSON.stringify([state.campaign.id, mapId, 'encounter']),
    name: `Encontro · ${state.maps[mapId]?.name ?? 'Mapa'}`,
    description: 'Resumo do mapa e do combate atual. ND, CA e XP de monstros são dados do compêndio; o Host resolve as ações. O saque não tem cadastro neste encontro.',
    members, inventory: [], currency: { pp: 0, gp: 0, ep: 0, sp: 0, cp: 0 },
    inCombat: hasCombat, supportsTreasure: false,
    ...(combat ? { round: combat.round } : {}),
  };
}
