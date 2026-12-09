import { chargedItem, InventorySchema } from 'rules-engine';
import { MAX_PARTY_GROUPS, MAX_COINS, MAX_INVENTORY_ITEMS, toPointer, type Intent, type PatchOp, type PartyGroup, type Role } from '../../shared/protocol';
import { type SessionContext, violation, notAllowed } from './context';
import { startRest } from './rest';

type GroupIntent = Extract<Intent, { kind: 'group.create' | 'group.update' | 'group.remove' | 'group.transfer' | 'group.coins' | 'group.rest' }>;

export function mutateGroup(ctx: SessionContext, playerId: string, role: Role, intent: GroupIntent): PatchOp[] {
  if (role !== 'gm') throw notAllowed('Somente o mestre organiza grupos e estoque coletivo');
  const groups = ctx.current.groups ?? {};
  const membersExist = (ids: readonly string[]) => {
    if (ids.some((id) => !ctx.current.characters[id])) throw violation('Personagem não encontrado');
  };
  if (intent.kind === 'group.create') {
    if (Object.keys(groups).length >= MAX_PARTY_GROUPS) throw violation('Limite de grupos atingido');
    membersExist(intent.data.memberIds);
    const group: PartyGroup = { ...intent.data, id: ctx.deps.newId(), revision: 1,
      inventory: { items: [], currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 } } };
    return [{ op: 'add', path: '/groups', value: { ...groups, [group.id]: group } }];
  }
  const group = groups[intent.data.groupId];
  if (!group) throw violation('Grupo não encontrado');
  if (group.revision !== intent.data.expectedRevision) throw violation('Grupo alterado; revise a versão atual');
  const path = toPointer('groups', group.id);
  if (intent.kind === 'group.update') {
    const { name, description, memberIds } = intent.data;
    membersExist(memberIds);
    return [{ op: 'replace', path, value: { ...group, name, description, memberIds, revision: group.revision + 1 } }];
  }
  if (intent.kind === 'group.remove') {
    if (group.inventory.items.length || Object.values(group.inventory.currency).some((n) => n > 0)) throw violation('Distribua o estoque e o tesouro antes de excluir o grupo');
    return [{ op: 'remove', path }];
  }
  if (intent.kind === 'group.rest') {
    if (!group.memberIds.length) throw violation('Grupo sem membros');
    return startRest(ctx, playerId, { kind: intent.data.kind, characterIds: group.memberIds });
  }
  const data = intent.data;
  const character = ctx.current.characters[data.characterId];
  if (!character || !group.memberIds.includes(character.id)) throw violation('Personagem não pertence ao grupo');
  if (ctx.current.combat || character.form) throw violation('Organize o estoque fora do combate e da transformação');
  const groupInventory = structuredClone(group.inventory);
  const characterInventory = structuredClone(character.inventory);
  const source = data.direction === 'deposit' ? characterInventory : groupInventory;
  const target = data.direction === 'deposit' ? groupInventory : characterInventory;
  if (intent.kind === 'group.transfer') {
    const { instanceId, quantity, expectedQuantity } = intent.data;
    const index = source.items.findIndex((entry) => entry.instanceId === instanceId);
    const entry = source.items[index];
    if (!entry || entry.quantity !== expectedQuantity || quantity > entry.quantity) throw violation('Quantidade alterada');
    if (entry.equipped || entry.attuned || entry.pact) throw violation('Desequipe e desvincule o item antes de transferir');
    if (quantity !== entry.quantity && (entry.chargesSpent !== undefined || chargedItem(ctx.deps.item(entry.itemId)))) throw violation('Transfira a entrada com cargas inteira');
    const moved = { ...entry, quantity };
    if (quantity === entry.quantity) source.items.splice(index, 1);
    else { entry.quantity -= quantity; moved.instanceId = ctx.deps.newId(); }
    target.items.push(moved);
  } else {
    const { coin, quantity, expectedQuantity } = intent.data;
    if (source.currency[coin] !== expectedQuantity || source.currency[coin] < quantity || target.currency[coin] + quantity > MAX_COINS) throw violation('Saldo alterado ou inválido');
    source.currency[coin] -= quantity;
    target.currency[coin] += quantity;
  }
  for (const inventory of [groupInventory, characterInventory]) {
    const count = inventory.items.length + (inventory.containers ?? []).reduce((sum, c) => sum + 1 + c.items.length, 0);
    if (count > MAX_INVENTORY_ITEMS || !InventorySchema.safeParse(inventory).success) throw violation('Limite ou identidade de inventário inválida');
  }
  return [
    { op: 'replace', path, value: { ...group, inventory: groupInventory, revision: group.revision + 1 } },
    { op: 'replace', path: toPointer('characters', character.id, 'inventory'), value: characterInventory },
  ];
}
