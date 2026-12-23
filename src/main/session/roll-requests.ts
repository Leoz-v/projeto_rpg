import type { IntentData, PatchOp, Role, RollRequest } from '../../shared/protocol';
import { postChecks } from './roll-advantage';
import { rollFromSheet } from './attacks';
import { notAllowed, type SessionContext, violation } from './context';

function publish(request: RollRequest): PatchOp {
  return { op: 'add', path: '/rollRequest', value: request };
}

export function requestRoll(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'roll.request'>): PatchOp[] {
  ctx.requireGm(role);
  const previous = ctx.current.rollRequest;
  // Mesmo depois da última resposta, um reenvio atrasado não inicia outro pedido.
  if ((previous?.id ?? null) !== data.previousId || previous?.recipients.some(r => r.status === 'pending')) {
    throw violation('Confira o pedido de rolagem atual antes de enviar outro.');
  }
  if (!data.characterIds.length) throw violation('Escolha ao menos uma ficha.');
  const owners = new Set<string>();
  const recipients = data.characterIds.map(characterId => {
    const { character } = ctx.sheetOf(playerId, role, characterId);
    const owner = ctx.current.players[character.ownerId];
    if (!owner?.connected || owner.role !== 'player') throw violation('Escolha fichas de jogadores conectados.');
    if (owners.has(character.ownerId)) throw violation('Escolha apenas uma ficha por jogador.');
    owners.add(character.ownerId);
    return { playerId: character.ownerId, characterId, status: 'pending' as const };
  });
  return [publish({ id: ctx.deps.newId(), target: data.target, visibility: data.visibility, recipients })];
}

function currentRequest(ctx: SessionContext, id: string): RollRequest {
  const request = ctx.current.rollRequest;
  if (request?.id !== id) throw violation('O pedido de rolagem mudou.');
  return request;
}

export function answerRoll(ctx: SessionContext, playerId: string, role: Role, requestId: string): PatchOp[] {
  const request = currentRequest(ctx, requestId);
  const recipient = request.recipients.find(r => r.playerId === playerId);
  if (!recipient || role !== 'player') throw notAllowed('Este pedido não é para você.');
  if (recipient.status !== 'pending') throw violation('Esta rolagem não está mais pendente.');
  // A ficha e as regras são as do momento da resposta. Chat e baixa saem no mesmo patch.
  const entry = rollFromSheet(ctx, playerId, role, {
    characterId: recipient.characterId, target: request.target, visibility: request.visibility,
  });
  return [...postChecks(ctx, [entry]), publish({
    ...request, recipients: request.recipients.map(r => r === recipient ? { ...r, status: 'rolled' } : r),
  })];
}

function cancelPending(request: RollRequest, characterId?: string): PatchOp[] {
  const matches = (r: RollRequest['recipients'][number]) =>
    r.status === 'pending' && (characterId === undefined || r.characterId === characterId);
  if (!request.recipients.some(matches)) return [];
  return [publish({
    ...request, recipients: request.recipients.map(r => matches(r) ? { ...r, status: 'cancelled' } : r),
  })];
}

export function cancelRoll(ctx: SessionContext, requestId: string): PatchOp[] {
  const ops = cancelPending(currentRequest(ctx, requestId));
  if (!ops.length) throw violation('Nenhuma rolagem pendente.');
  return ops;
}

export function cancelCharacterRoll(ctx: SessionContext, characterId: string): PatchOp[] {
  return ctx.current.rollRequest ? cancelPending(ctx.current.rollRequest, characterId) : [];
}
