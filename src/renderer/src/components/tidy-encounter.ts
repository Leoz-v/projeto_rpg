import type { MonsterBlockView, TableView } from '../../../shared/ipc';
import type { TidyEncounterMember, TidyEncounterSheetData } from '../tidy';
import { currentHitPoints } from 'rules-engine/hit-points';

export type EncounterMember = TidyEncounterMember & { crKnown: boolean; xpKnown: boolean; current: boolean };
export type EncounterData = Omit<TidyEncounterSheetData, 'members'> & {
  members: EncounterMember[];
  round?: number;
  supportsTreasure: false;
};

/** Antes do combate, os tokens do mapa; durante, a ordem autoritativa de turnos. */
export function encounterTokenIds(view: TableView, mapId: string): string[] {
  const { combat, tokens } = view.state;
  return combat
    ? combat.combatants.map((entry) => entry.tokenId).filter((id) => tokens[id]?.mapId === mapId)
    : Object.values(tokens).filter((token) => token.mapId === mapId && !token.dead).map((token) => token.id);
}

export function buildEncounterData(view: TableView, mapId: string,
  blocks: ReadonlyMap<string, MonsterBlockView>, maxima: Readonly<Record<string, number>>, roster?: readonly string[],
): EncounterData {
  const { state } = view;
  const combat = state.combat;
  const initiative = new Map(combat?.combatants.map((entry) => [entry.tokenId, entry.initiative]));
  const currentId = combat?.preparing || combat?.hiddenTurn ? undefined : combat?.combatants[combat.turn]?.tokenId;
  const members = (combat || !roster ? encounterTokenIds(view, mapId) : roster.filter((id) => state.tokens[id]?.mapId === mapId)).flatMap((id): EncounterMember[] => {
    const token = state.tokens[id];
    if (!token) return [];
    const character = token.characterId === null ? undefined : state.characters[token.characterId];
    const monsterId = token.form?.monsterId ?? token.monsterId;
    const block = monsterId === null ? undefined : blocks.get(monsterId)?.creature;
    const hpMax = character && Object.hasOwn(maxima, character.id) ? maxima[character.id] : token.hp?.max;
    const hpState = character ? character.hp : token.hp;
    const earnsXp = !character && token.monsterId !== null && token.summon === null;
    return [{
      id: token.id, tokenId: token.id, name: token.name, quantity: 1,
      cr: block?.cr ?? 0, crKnown: block !== undefined && !character,
      xp: earnsXp ? block?.xp ?? 0 : 0, xpKnown: !earnsXp || block !== undefined,
      initiative: initiative.get(id) ?? null, current: id === currentId,
      ...(hpMax !== undefined && hpState ? { hp: { value: currentHitPoints(hpMax, hpState), max: hpMax } } : {}),
      ...(block && !character ? { ac: block.ac } : {}),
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
