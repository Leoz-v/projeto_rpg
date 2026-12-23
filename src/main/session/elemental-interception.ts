import { DAMAGE_NAME, interceptDamage, interceptionChoices, nextTurnRound } from 'rules-engine';
import type { Spell } from 'rules-engine/schemas';
import { MAX_COMBATANTS, toPointer, type IntentData, type PatchOp, type Role, type SessionCharacter, type TimedEffect, type Token } from '../../shared/protocol';
import { timedEffectEntry } from './combat';
import { type SessionContext, violation } from './context';
import { redactEntry } from './visibility';

/** Confere o evento antes de gastar o espaço. Só a proposta fornece os
 * componentes de dano e só o Host escolhe os momentos de expiração. */
export function prepareInterception(ctx: SessionContext, playerId: string, role: Role, character: SessionCharacter,
  spell: Spell, data: IntentData<'spell.cast'>): ((level: number) => PatchOp[]) | undefined {
  const profile = spell.reaction;
  const request = data.intercept;
  if (profile?.kind !== 'damage_interception') {
    if (request) throw violation('Esta magia não intercepta dano');
    return;
  }
  if (!request || data.trigger || data.counter || data.effects || data.metamagic || data.overchannel || data.using === 'ritual') {
    throw violation('Escolha a reação na proposta de dano elemental pendente');
  }
  const combat = ctx.current.combat;
  if (!combat || combat.preparing) throw violation('A interceptação elemental precisa de turnos de combate');
  const { proposalId, damageType } = request;
  const proposal = ctx.current.proposals[proposalId];
  const token = proposal && ctx.current.tokens[proposal.targetTokenId];
  const index = combat.combatants.findIndex(c => c.tokenId === token?.id);
  const source = proposal && ctx.current.chat.findLast(e =>
    e.id === proposal.entryId || (e.kind === 'combat_event' && e.event === 'started'));
  if (!proposal || !source || !token || token.characterId !== character.id || index < 0 ||
      source.id !== proposal.entryId || token.mapId !== ctx.current.activeMapId || proposal.reaction || proposal.amount <= 0 ||
      (role !== 'gm' && redactEntry(source, { role, playerId }, ctx.current.tokens).kind === 'hidden_roll') ||
      !interceptionChoices(profile, proposal.parts).includes(damageType)) {
    throw violation('Proposta indisponível para esta reação');
  }
  if (combat.effects.length + 2 > MAX_COMBATANTS * 4) throw violation('Limite de efeitos de combate atingido');
  const round = nextTurnRound(combat, index);
  const name = spell.name.slice(0, 100);
  return level => {
    const result = interceptDamage(profile, proposal, damageType, level);
    const current = ctx.current.combat;
    if (!result || !current) throw violation('Não foi possível interceptar o dano');
    const common = { sourceTokenId: token.id, targetTokenId: token.id };
    const effects: TimedEffect[] = [
      { ...common, id: ctx.deps.newId(), kind: 'resistance', damageType,
        until: { at: 'turn_start', tokenId: token.id, round } },
      { ...common, id: ctx.deps.newId(), kind: 'stored_element', stored: { type: damageType, dice: result.dice },
        until: { at: 'turn_end', tokenId: token.id, round } },
    ];
    return [
      { op: 'replace', path: toPointer('proposals', proposalId), value: {
        ...proposal, parts: result.parts, amount: result.amount, reaction: { characterId: character.id, name },
      } },
      ctx.replaceCombat({ ...current, effects: [...current.effects, ...effects] }),
      ctx.appendChat({ kind: 'damage_reaction', ...ctx.entryBase(playerId), proposalId,
        characterId: character.id, characterName: character.name, targetTokenId: token.id, reactionName: name,
        before: proposal.amount, after: result.amount, damageType,
        notes: ['Resistência a ' + DAMAGE_NAME[damageType] + ' até o início do próximo turno',
          'Primeiro acerto corpo a corpo nesse turno: +' + result.dice + ' de ' + DAMAGE_NAME[damageType]] }),
      ...effects.map(effect => ctx.appendChat(timedEffectEntry(ctx, playerId, 'started', effect))),
    ];
  };
}

/** O conjunto de gastos é compartilhado entre os ataques da mesma ação. */
export function storedElements(ctx: SessionContext, attacker: Token | undefined, range: string,
  spent: ReadonlySet<string>) {
  const combat = ctx.current.combat;
  if (!attacker || range !== 'melee' || !combat || combat.combatants[combat.turn]?.tokenId !== attacker.id) return [];
  return combat.effects.flatMap(effect => effect.kind === 'stored_element' && effect.stored &&
    effect.targetTokenId === attacker.id && effect.until.round === combat.round && !spent.has(effect.id)
    ? [{ ...effect.stored, id: effect.id, source: 'Carga elemental' }] : []);
}
