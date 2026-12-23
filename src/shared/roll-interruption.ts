import type { ChatEntry, SessionState } from './protocol';

export type InterruptibleRoll = Extract<ChatEntry, { kind: 'd20_roll' | 'npc_d20_roll' | 'attack_roll' | 'save_roll' }>;

export function sheetToken(state: SessionState, characterId: string) {
  return state.combat?.combatants.map(c => state.tokens[c.tokenId])
    .find(t => t?.characterId === characterId && t.mapId === state.activeMapId);
}

/** A mesa só pode informar a CD quando o teste avulso não tem resultado nativo. */
export function rollWindow(state: SessionState, entry: InterruptibleRoll, targetTokenId?: string) {
  const combat = state.combat;
  if (!combat || combat.preparing || entry.rollTurn?.round !== combat.round || entry.rollTurn.turn !== combat.turn) return;
  const index = state.chat.findLastIndex(e => e.id === entry.id || (e.kind === 'combat_event' && e.event === 'started'));
  if (index < 0 || state.chat[index]?.id !== entry.id) return;
  const recent = index >= state.chat.length - 10;
  const pending = (id: string | undefined) => {
    const proposal = id && state.proposals[id];
    return id ? !!proposal && proposal.entryId === entry.id && !proposal.reaction : recent;
  };
  if (entry.kind === 'save_roll') {
    const result = entry.results.find(r => r.targetTokenId === targetTokenId);
    if (!result?.success || !pending(result.damage?.proposalId)) return;
    return { actorId: result.targetTokenId, natural: result.natural, total: result.total, dc: entry.dc };
  }
  if (targetTokenId !== undefined) return;
  if (entry.kind === 'attack_roll') {
    if (!entry.hit || !entry.attackerTokenId || !pending(entry.damage?.proposalId)) return;
    return { actorId: entry.attackerTokenId, natural: entry.natural, total: entry.total };
  }
  if (!recent || !['ability', 'skill', 'tool', 'save'].includes(entry.target.kind)) return;
  const actorId = entry.kind === 'npc_d20_roll' ? entry.tokenId : sheetToken(state, entry.characterId)?.id;
  return actorId ? { actorId, natural: entry.natural, total: entry.total } : undefined;
}
