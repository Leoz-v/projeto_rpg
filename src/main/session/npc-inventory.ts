import { chargedItem, MAX_ATTUNED_ITEMS, type Inventory, type InventoryEntry } from 'rules-engine';
import { toPointer, type IntentData, type PatchOp, type Role } from '../../shared/protocol';
import { type SessionContext, notAllowed, violation } from './context';
import { mutateInventoryContainers } from './containers';
import { validateTransferredInventory } from './inventory-transfer';

const empty = (): Inventory => ({ items: [], currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 } });

/** Inventário da instância, separado das ações e atributos do bloco. */
export function mutateNpcInventory(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'npc.inventory'>): PatchOp[] {
  const token = ctx.token(data.tokenId);
  if (role !== 'gm' && !token.ownerIds.includes(playerId)) throw notAllowed('Você não controla este token');
  if (token.characterId !== null || token.monsterId === null || token.summon !== null) throw violation('Inventário disponível para NPCs independentes não invocados');
  if (ctx.current.combat || token.form || token.shift) throw violation('Organize o inventário fora de combate e transformação');
  const current = token.npcInventory;
  if ((current?.revision ?? 0) !== data.expectedRevision) throw violation('Inventário alterado; revise a versão atual');
  const action = data.action;
  let inventory = structuredClone(current?.inventory ?? empty());
  const characterId = token.id; // Identificador exigido pelo tipo do comando compartilhado; não acessa personagem.
  switch (action.kind) {
    case 'add': {
      const { itemId, baseItemId, variantId, spellId, quantity } = action;
      const problems = ctx.deps.itemProblems(action);
      if (problems.length) throw violation(problems[0] ?? 'Item inválido');
      const definition = ctx.deps.item(itemId);
      if (!definition || (definition.kind === 'gear' && (definition.service || definition.vehicle))) throw violation('Item inválido');
      if (quantity > 1 && chargedItem(definition)) throw violation('Cadastre itens com cargas individualmente');
      const entry: InventoryEntry = { instanceId: ctx.deps.newId(), itemId, quantity, equipped: false, attuned: false,
        ...(baseItemId === undefined ? {} : { baseItemId }), ...(variantId === undefined ? {} : { variantId }), ...(spellId === undefined ? {} : { spellId }) };
      inventory.items.push(entry);
      break;
    }
    case 'remove':
    case 'update': {
      const index = inventory.items.findIndex(entry => entry.instanceId === action.instanceId);
      const entry = inventory.items[index];
      if (!entry) throw violation('Item não encontrado na raiz');
      if (action.kind === 'remove') { inventory.items.splice(index, 1); break; }
      const definition = ctx.deps.item(entry.itemId);
      if (!definition) throw violation('Item não encontrado no compêndio');
      if (action.quantity > 1 && chargedItem(definition)) throw violation('Itens com cargas devem ser individuais');
      if (action.equipped && !['weapon', 'armor', 'magic_item'].includes(definition.kind)) throw violation('Este item não pode ser equipado');
      if (action.attuned && (definition.kind !== 'magic_item' || !definition.attunement || action.quantity !== 1)) throw violation('Este item não pode ser sintonizado');
      if (action.attuned && inventory.items.filter(item => item.instanceId !== entry.instanceId && item.attuned).length >= MAX_ATTUNED_ITEMS) throw violation('Limite de sintonização atingido');
      entry.quantity = action.quantity; entry.equipped = action.equipped; entry.attuned = action.attuned;
      break;
    }
    case 'currency': inventory.currency = { ...action.currency }; break;
    case 'container.open': inventory = mutateInventoryContainers(ctx, inventory, { kind: action.kind, data: { characterId, instanceId: action.instanceId } }); break;
    case 'container.close': inventory = mutateInventoryContainers(ctx, inventory, { kind: action.kind, data: { characterId, containerId: action.containerId } }); break;
    case 'container.move': inventory = mutateInventoryContainers(ctx, inventory, { kind: action.kind, data: { characterId, containerId: action.containerId, destinationId: action.destinationId } }); break;
    case 'container.transfer': inventory = mutateInventoryContainers(ctx, inventory, { kind: action.kind, data: { characterId, instanceId: action.instanceId, sourceId: action.sourceId, destinationId: action.destinationId, quantity: action.quantity, expectedQuantity: action.expectedQuantity } }); break;
    case 'container.coins': inventory = mutateInventoryContainers(ctx, inventory, { kind: action.kind, data: { characterId, sourceId: action.sourceId, destinationId: action.destinationId, coin: action.coin, quantity: action.quantity, expectedQuantity: action.expectedQuantity } }); break;
  }
  return [{ op: 'add', path: toPointer('tokens', token.id, 'npcInventory'), value: { revision: data.expectedRevision + 1, inventory: validateTransferredInventory(inventory) } }];
}
