import { canReadSheet, canReadNpc } from '../../../shared/sheet-access';
import type { TableView } from '../../../shared/ipc';
import type { SessionCharacter, Token } from '../../../shared/protocol';
import type { TidyActorLimitedData } from '../tidy';

/** A ficha completa exige leitura do personagem (ou papel de mestre). */
export function canOpenFullCharacter(view: TableView, character: SessionCharacter): boolean {
  return view.info.role === 'gm' || canReadSheet(character, view.info.playerId);
}

/** Não abrir fichas a partir de uma detecção imprecisa ou de um token fora da visão. */
export function canInspectToken(view: TableView, token: Token): boolean {
  if (view.info.role === 'gm') return true;
  if (token.hidden || token.detectionLevel === 'imprecise') return false;
  return token.mapId === view.state.activeMapId || (!!token.monsterId && canReadNpc(token, view.info.playerId));
}

export function canOpenFullNpc(view: TableView, token: Token): boolean {
  return canInspectToken(view, token) && token.monsterId !== null &&
    (view.info.role === 'gm' || canReadNpc(token, view.info.playerId));
}

/** Somente dados públicos já presentes no estado filtrado; sem consulta ao compêndio. */
export function limitedCharacter(character: SessionCharacter): TidyActorLimitedData {
  const sharedJournal = (character.journal ?? []).filter((entry) => entry.visibility === 'shared');
  return {
    id: JSON.stringify(['character', character.id]),
    name: character.name,
    image: character.portrait === null ? null : `vtt-asset://${character.portrait}`,
    subtitle: 'Personagem · Visualização limitada',
    biography: sharedJournal.map((entry) => entry.title + '\n' + entry.content).join('\n\n'),
    sharedJournal,
  };
}

export function limitedToken(token: Token): TidyActorLimitedData {
  return {
    id: JSON.stringify(['token', token.id]),
    name: token.name,
    image: token.image === null ? null : `vtt-asset://${token.image}`,
    subtitle: 'Visualização limitada',
    ...(token.monsterId !== null ? { publicBiography: token.npcPublicBiography ?? '', sharedJournal: (token.npcJournal ?? []).filter(entry => entry.visibility === 'shared') } : {}),
  };
}
