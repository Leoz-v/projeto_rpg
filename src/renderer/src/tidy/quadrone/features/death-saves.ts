import type { DeathSaves, TableView } from '../host-api';

/** Match the Host's linked-token combat lookup, not merely an open initiative tracker. */
export function characterInCombat(state: TableView['state'], characterId: string): boolean {
  return state.combat?.combatants.some(entry => state.tokens[entry.tokenId]?.characterId === characterId) ?? false;
}

export function deathSaveTrayState(hp: { value: number; max: number }, death: DeathSaves, inCombat: boolean, canEdit: boolean) {
  if (death.dead) return { label: 'Morto', hint: 'Somente o mestre pode reviver o personagem.', canRoll: false, dying: false };
  if (death.stable) return { label: 'Estável', hint: 'O personagem não faz salvaguardas enquanto está estável.', canRoll: false, dying: false };
  if (hp.max <= 0 || hp.value > 0) return { label: 'Sem teste', hint: 'Uma salvaguarda contra a morte só conta com 0 PV.', canRoll: false, dying: false };
  if (inCombat) return { label: 'Automática', hint: 'O Host rola a salvaguarda no início do turno.', canRoll: false, dying: true };
  return { label: 'Morrendo', hint: 'Rolar salvaguarda contra a morte', canRoll: canEdit, dying: true };
}

export interface DeathTrayPreference { actorId: string; automatic: boolean; visible: boolean }

/** An automatic opening is a new default, not a permanent override of the toggle. */
export function deathTrayPreference(previous: DeathTrayPreference | null, actorId: string, automatic: boolean): DeathTrayPreference {
  return previous?.actorId === actorId && previous.automatic === automatic ? previous : { actorId, automatic, visible: automatic };
}
