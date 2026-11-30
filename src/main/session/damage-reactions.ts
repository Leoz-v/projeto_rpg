import { applyDamageReaction, availableUses, type DamageReactionResult, damageReactionProblem, type Defenses, effectiveConditions } from 'rules-engine';
import { type Combat, type IntentData, type PatchOp, type Role, type TimedEffect, type Token, toPointer } from '../../shared/protocol';
import { proposalOf } from './attacks';
import { timedEffectEntry } from './combat';
import { type SessionContext, violation } from './context';
import { changeResource } from './resources';
import { inCombat } from './vitality';

/**
 * Reações ao sofrer dano (nota 0088): o dono do personagem alvo ou o mestre
 * usa uma reação da ficha numa proposta de dano, antes de o mestre aplicar.
 * Uma por proposta; no combate, uma Reação por rodada, que volta no início do
 * próximo turno do personagem. Funções do executor da sessão (`HostSession`).
 */

const withoutChat = (ops: PatchOp[]): PatchOp[] => ops.filter((op) => !op.path.startsWith('/chat/'));

export function reactToDamage(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'damage.react'>): PatchOp[] {
  const proposal = proposalOf(ctx, data.proposalId);
  const token = ctx.current.tokens[proposal.targetTokenId];
  if (!token) throw violation('O alvo não está mais no mapa');
  if (token.characterId === null) throw violation('Só personagens usam reações ao dano');
  const { character, sheet } = ctx.sheetOf(playerId, role, token.characterId);
  if (proposal.reaction) throw violation(`Esta proposta já teve uma reação (${proposal.reaction.name})`);
  const reaction = sheet.damageReactions.find((r) => r.id === data.reactionId);
  if (!reaction) throw violation('Esta reação não está na ficha');
  if (character.deathSaves.dead) throw violation(`${character.name} está morto`);
  if (effectiveConditions(character.conditions.active.map((c) => c.condition)).has('incapacitated')) throw violation(`${character.name} está Incapacitado: sem Reação`);
  const source = ctx.current.chat.find((e) => e.id === proposal.entryId);
  const attackHit = source?.kind === 'attack_roll' && source.hit;
  const problem = damageReactionProblem(reaction, { attackHit, parts: proposal.parts, amount: proposal.amount });
  if (problem) throw violation(problem);
  if (data.damageType !== undefined && reaction.reduce.kind !== 'resistance') throw violation(`${reaction.name} não escolhe tipo de dano`);

  // Uma Reação por rodada, controlada só no combate.
  const combat = ctx.current.combat;
  const fighting = combat !== null && inCombat(ctx, character.id) ? combat : undefined;
  if (fighting?.usedReactions?.some((r) => r.characterId === character.id)) {
    throw violation(`${character.name} já usou a Reação: ela volta no início do próximo turno`);
  }

  const ops: PatchOp[] = [];
  const notes: string[] = [];
  if (reaction.resourceId !== undefined) {
    const resource = sheet.resources.find((r) => r.id === reaction.resourceId);
    if (!resource) throw violation(`${reaction.name}: o recurso não está na ficha`);
    const left = availableUses(resource.max, character.resourcesSpent, resource.id);
    if (left < 1) throw violation(`${reaction.name}: sem usos de ${resource.name}`);
    ops.push(...withoutChat(changeResource(ctx, playerId, role, { kind: 'resource.spend', data: { characterId: character.id, resourceId: resource.id, amount: 1 } })));
    notes.push(`${resource.name}: ${left - 1}/${resource.max}`);
  }

  let result: DamageReactionResult;
  try {
    result = applyDamageReaction(proposal.amount, proposal.parts, reaction.reduce, ctx.deps.rng, data.damageType);
  } catch (error) {
    throw violation(error instanceof Error ? error.message : String(error));
  }
  notes.unshift(...result.notes);
  if (reaction.note !== undefined) notes.push(reaction.note);
  if (!fighting) notes.push('Fora do combate: confiram se a Reação já foi usada nesta rodada');

  ops.push({ op: 'replace', path: toPointer('proposals', proposal.id), value: { ...proposal, amount: result.after, reaction: { characterId: character.id, name: reaction.name.slice(0, 100) } } });
  if (fighting) ops.push(...reactionInCombat(ctx, playerId, fighting, character.id, token, result));
  else if (result.damageType !== undefined) notes.push('A Resistência vale até o fim do turno: o mestre a aplica nos outros danos do tipo');
  return [
    ctx.appendChat({
      kind: 'damage_reaction',
      ...ctx.entryBase(playerId),
      proposalId: proposal.id,
      characterId: character.id,
      characterName: character.name,
      targetTokenId: token.id,
      reactionName: reaction.name.slice(0, 100),
      before: result.before,
      after: result.after,
      ...(result.roll ? { roll: { dice: result.roll.expression, values: result.roll.rolls.map((r) => r.value), total: result.roll.total } } : {}),
      ...(result.damageType !== undefined ? { damageType: result.damageType } : {}),
      notes: notes.slice(0, 50),
    }),
    ...ops,
  ];
}

/** Anota a Reação usada e, com Resistência, o efeito até o fim do turno da vez. */
function reactionInCombat(ctx: SessionContext, playerId: string, combat: Combat, characterId: string, token: Token, result: DamageReactionResult): PatchOp[] {
  const ops: PatchOp[] = [];
  let effects = combat.effects;
  const turnTokenId = combat.combatants[combat.turn]?.tokenId;
  if (result.damageType !== undefined && turnTokenId !== undefined) {
    const effect: TimedEffect = {
      id: ctx.deps.newId(),
      kind: 'resistance',
      sourceTokenId: token.id,
      targetTokenId: token.id,
      until: { at: 'turn_end', tokenId: turnTokenId, round: combat.round },
      damageType: result.damageType,
    };
    effects = [...effects, effect];
    ops.push(ctx.appendChat(timedEffectEntry(ctx, playerId, 'started', effect)));
  }
  ops.push(ctx.replaceCombat({ ...combat, effects, usedReactions: [...(combat.usedReactions ?? []), { characterId, round: combat.round }] }));
  return ops;
}

/** O personagem do token, ou o monstro (nota 0095), volta a ter a Reação no início do próprio turno. */
export function regainReaction(ctx: SessionContext, combat: Combat, tokenId: string | undefined): Pick<Combat, 'usedReactions'> {
  const characterId = tokenId !== undefined ? (ctx.current.tokens[tokenId]?.characterId ?? undefined) : undefined;
  const used = combat.usedReactions;
  if (!used || tokenId === undefined) return used ? { usedReactions: used } : {};
  return { usedReactions: used.filter((r) => r.tokenId !== tokenId && (characterId === undefined || r.characterId !== characterId)) };
}

/** As defesas com a Resistência temporária do combate (Superior Hunter's Defense), que não soma com a que já existe. */
export function withTimedResistance(ctx: SessionContext, token: Token, defenses: Defenses): Defenses {
  const timed = (ctx.current.combat?.effects ?? []).filter((e) => e.kind === 'resistance' && e.targetTokenId === token.id);
  const added = timed.flatMap((e) => (e.damageType !== undefined && !defenses.resistances.some((r) => r.damageType === e.damageType) ? [e.damageType] : []));
  if (added.length === 0) return defenses;
  return {
    ...defenses,
    resistances: [...defenses.resistances, ...[...new Set(added)].map((damageType) => ({ damageType, sources: [{ kind: 'rule' as const, id: 'reaction', name: 'Reação ao dano' }] }))],
  };
}
