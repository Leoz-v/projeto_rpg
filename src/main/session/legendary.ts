import type { IntentData, PatchOp, PendingSave, Token } from '../../shared/protocol';
import { toPointer } from '../../shared/protocol';
import { applySpellFailure } from './casting';
import { applyCounter } from './counterspell';
import { type SessionContext, violation } from './context';
import { formFromSave } from './forms';
import { gainExhaustion } from './hazards';
import { afflictionFromSave } from './afflictions';
import { applyItemFailure } from './items';
import { endTokenConcentration } from './monster-concentration';
import { worthProposing, zeroHpFlipped } from './monster-damage';
import { spendMonsterUse } from './monsters';
import { ConditionLedger, imposeFromAction } from './spell-effects';
import { proposalOp } from './proposals';
import { repeatFailed, repeatSucceeded } from './repeat-saves';

/** Resistência Lendária (nota 0069): a falha espera o mestre. Funções do executor da sessão (`HostSession`), sobre o `SessionContext`. */

export const addPendingSave = (pending: PendingSave): PatchOp => ({ op: 'add', path: toPointer('pendingSaves', pending.id), value: pending });

/** Decide a falha: com a resistência, gasta o uso e vale o sucesso; aceita, as consequências entram. */
export function resolvePendingSave(ctx: SessionContext, playerId: string, data: IntentData<'save.resolve'>): PatchOp[] {
  const pending = ctx.current.pendingSaves[data.pendingId];
  if (!pending) throw violation('Falha não encontrada (já decidida)');
  const token = ctx.token(pending.targetTokenId);
  const ops: PatchOp[] = [{ op: 'remove', path: toPointer('pendingSaves', pending.id) }];
  // Gasta antes do resto: sem usos, nada muda.
  if (data.useResistance) ops.push(...spendMonsterUse(ctx, token, 'legendary_resistance'));
  ops.push(
    ctx.appendChat({ kind: 'legendary_resistance', ...ctx.entryBase(playerId), saveEntryId: pending.entryId, tokenId: token.id, name: token.name, label: pending.label, used: data.useResistance }),
  );
  return [...ops, ...settleSave(ctx, playerId, pending, data.useResistance)];
}

/**
 * Aplica a salvaguarda que esperava: no sucesso, o dano do sucesso; na falha,
 * o dano da falha, as condições e os efeitos. Também usada pela inspiração (nota 0080).
 */
export function settleSave(ctx: SessionContext, playerId: string, pending: Omit<PendingSave, 'id'>, saved: boolean): PatchOp[] {
  const token = ctx.current.tokens[pending.targetTokenId];
  if (!token) return [];
  const ops: PatchOp[] = [];
  if (pending.damage) {
    const amount = saved ? pending.damage.saved : pending.damage.failed;
    const parts = saved ? pending.damage.savedParts : pending.damage.failedParts;
    if (worthProposing(ctx, token, { total: amount, parts })) ops.push(proposalOp(pending.damage.proposalId, pending.entryId, token, { total: amount, parts }));
  }
  if (!saved) ops.push(...failure(ctx, playerId, pending, token));
  // A salvaguarda repetida (nota 0144): no sucesso, o que veio dela acaba; com etapas (nota 0145), conta.
  const repeatId = pending.repeat?.id;
  if (repeatId !== undefined) return ctx.inSequence(ops, [() => (saved ? repeatSucceeded : repeatFailed)(ctx, playerId, token.id, repeatId)]);
  return ops;
}

function failure(ctx: SessionContext, playerId: string, pending: Omit<PendingSave, 'id'>, token: Token): PatchOp[] {
  const ops: PatchOp[] = [];
  if (pending.impose) {
    const actor = ctx.current.tokens[pending.impose.actorTokenId];
    const { actionId } = pending.impose;
    const action = actor ? ctx.blockOf(actor)?.actions.find((a) => a.id === actionId) : undefined;
    if (actor && action?.kind === 'save') ops.push(...imposeFromAction(ctx, playerId, action.imposes, actor, token, `${action.name} (${actor.name})`, pending.entryId, { ability: action.ability, dc: action.dc }).ops);
  }
  if (pending.spell) ops.push(...applySpellFailure(ctx, playerId, pending.spell, [token], pending.entryId));
  if (pending.item) ops.push(...applyItemFailure(ctx, playerId, pending.item, [token], pending.entryId));
  // A Exaustão de um perigo (nota 0132).
  if (pending.exhaustion) ops.push(...gainExhaustion(ctx, playerId, new ConditionLedger(ctx), token, pending.exhaustion.cause, pending.exhaustion.label).ops);
  // O contágio que pega ou o riso que começa (nota 0133).
  if (pending.affliction) ops.push(...afflictionFromSave(ctx, playerId, pending.affliction, token));
  // A forma da magia (Polymorph; nota 0124).
  if (pending.form) ops.push(...formFromSave(ctx, playerId, pending.form, token, pending.entryId));
  // O Counterspell (nota 0138): a magia se dissipa.
  if (pending.counter) ops.push(...applyCounter(ctx, playerId, pending.counter, pending.entryId));
  // Undead Fortitude (nota 0094): o monstro com 1 PV cai a 0.
  if (pending.zeroHp) ops.push(...zeroHpFlipped(ctx, token, false).ops);
  // A magia pode ter trocado enquanto a falha esperava.
  if (pending.concentration !== undefined && token.concentration?.spellId === pending.concentration && token.concentration.castingId === pending.concentrationCastingId) ops.push(...endTokenConcentration(ctx, playerId, token, 'failed_save', undefined, pending.entryId));
  return ops;
}

/** O token saiu: as falhas dele não têm mais o que decidir. */
export function dropPendingSaves(ctx: SessionContext, tokenId: string): PatchOp[] {
  return Object.values(ctx.current.pendingSaves)
    .filter((p) => p.targetTokenId === tokenId)
    .map((p) => ({ op: 'remove', path: toPointer('pendingSaves', p.id) }));
}
