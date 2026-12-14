import type { ChatEntry, SessionState, Token } from '../../shared/protocol';
import { type SessionContext, violation } from './context';
import { reactionSourceVisible, redactEntry } from './visibility';

type DamageEvent = Extract<ChatEntry, { kind: 'damage_applied' }>;
type DamageSource = NonNullable<DamageEvent['damageSource']>;

/** Resolve only recorded actor IDs. Never guess from display names or the GM
 * who applied a proposal. A character with multiple tokens is ambiguous. */
export function damageSourceFor(state: Pick<SessionState, 'chat' | 'tokens' | 'combat'>, entryId: string, victim: Token): DamageSource | undefined {
  const source = state.chat.find(e => e.id === entryId);
  let tokenId: string | undefined;
  if (source?.kind === 'attack_roll') tokenId = source.attackerTokenId;
  else if (source?.kind === 'trait_damage') tokenId = source.sourceTokenId;
  else if ((source?.kind === 'save_roll' || source?.kind === 'spell_damage') && source.spellOf) {
    const cast = state.chat.find(e => e.id === source.spellOf?.entryId);
    if (cast?.kind === 'spell_cast') {
      tokenId = cast.tokenId;
      if (!tokenId && cast.characterId) {
        const candidates = Object.values(state.tokens).filter(t => t.characterId === cast.characterId && t.mapId === victim.mapId);
        if (candidates.length === 1) tokenId = candidates[0]?.id;
      }
    }
  }
  const actor = tokenId && state.tokens[tokenId];
  if (!actor || actor.id === victim.id || actor.mapId !== victim.mapId || (actor.characterId === null && actor.monsterId === null)) return undefined;
  const combat = state.combat;
  const turn = combat?.combatants[combat.turn];
  return { entryId, tokenId: actor.id, ...(combat && turn ? { turn: { round: combat.round, tokenId: turn.tokenId } } : {}) };
}

/** Bounded transitional window pending P7.7e. No old or replayed damage,
 * including an event from a previous combat with matching initiative. */
export function damageReactionOpen(state: Pick<SessionState, 'chat' | 'combat'>, event: DamageEvent): boolean {
  const index = state.chat.findIndex(e => e.id === event.id);
  if (index < 0 || index < state.chat.length - 40 || event.amount <= 0 || !event.damageSource) return false;
  const later = state.chat.slice(index + 1);
  if (later.some(e => e.kind === 'combat_event' || (e.kind === 'spell_reaction' && e.entryOf === event.id))) return false;
  const turn = event.damageSource.turn;
  const combat = state.combat;
  if (turn) return combat !== null && combat.round === turn.round && combat.combatants[combat.turn]?.tokenId === turn.tokenId;
  return combat === null;
}

export function retaliationTarget(ctx: SessionContext, playerId: string, role: 'gm' | 'player', characterId: string, entryId: string, rangeFeet: number): Token {
  const reject = (): never => { throw violation('Evento de dano indisponível para esta reação'); };
  const event = ctx.current.chat.find(e => e.id === entryId);
  if (event?.kind !== 'damage_applied' || !damageReactionOpen(ctx.current, event)) return reject();
  const origin = event.damageSource;
  if (!origin) return reject();
  const victim = ctx.current.tokens[event.targetTokenId];
  const actor = ctx.current.tokens[origin.tokenId];
  const source = ctx.current.chat.find(e => e.id === origin.entryId);
  if (!victim || victim.characterId !== characterId || victim.mapId !== ctx.current.activeMapId || !actor || !source ||
      actor.id === victim.id || actor.mapId !== victim.mapId) return reject();
  if (role !== 'gm' && redactEntry(source, { role, playerId }, ctx.current.tokens).kind === 'hidden_roll') return reject();
  const distance = ctx.distanceBetween(victim, actor);
  if (distance === undefined || distance > rangeFeet || !reactionSourceVisible(ctx.current, victim, actor, ctx.vision)) return reject();
  return actor;
}
