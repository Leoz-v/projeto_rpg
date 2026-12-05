import { costInCp, payCoins, serviceOf, servicePrice } from 'rules-engine';
import { type IntentData, type PatchOp, type Role, toPointer } from '../../shared/protocol';
import { type SessionContext, violation } from './context';

/**
 * Pagar um serviço do compêndio (nota 0130): estilo de vida, hospedagem,
 * refeição, contratado, conjuração paga, passagem de navio. O Host confere o
 * item, desconta as moedas com troco (o motor) e registra no chat. O serviço
 * não vai para o inventário. Função do executor da sessão.
 */
export function payService(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'inventory.pay'>): PatchOp[] {
  const character = ctx.ownCharacter(playerId, role, data.characterId);
  const item = ctx.deps.item(data.itemId);
  const service = serviceOf(item);
  if (!item || !service) throw violation('Esse item não é um serviço');
  const total = servicePrice(service.cost, data.quantity);
  const after = payCoins(character.inventory.currency, costInCp(total));
  if (!after) throw violation(`${character.name} não tem moedas para pagar`);
  return [
    { op: 'replace', path: toPointer('characters', character.id, 'inventory', 'currency'), value: after },
    ctx.appendChat({
      kind: 'service_paid',
      ...ctx.entryBase(playerId),
      characterName: character.name,
      itemName: item.name.slice(0, 100),
      quantity: data.quantity,
      ...(service.per !== undefined ? { per: service.per } : {}),
      total,
    }),
  ];
}
