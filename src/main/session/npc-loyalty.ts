import { type IntentData, type PatchOp, toPointer } from '../../shared/protocol';
import { type SessionContext, violation } from './context';
import { independentNpc } from './npc-death';

/** Registro manual do mestre, não uma regra que altera as ações do PdM. */
export function setNpcLoyalty(ctx: SessionContext, data: IntentData<'monster.loyalty'>): PatchOp[] {
  const token = ctx.token(data.tokenId);
  if (!independentNpc(token) || !token.npcDeathSaves) throw violation('Lealdade disponível apenas para PdMs importantes');
  const previous = token.npcLoyalty ?? null;
  if (previous !== data.expected) throw violation('A lealdade mudou. Confira o valor atualizado.');
  if (previous === data.value) return [];
  const path = toPointer('tokens', token.id, 'npcLoyalty');
  return data.value === null ? [{ op: 'remove', path }] : [{ op: 'add', path, value: data.value }];
}
