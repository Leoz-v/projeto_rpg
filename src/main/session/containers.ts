import { type Inventory, CONTAINER_RULES, containerViews, isExtradimensional, MAX_CONTAINERS } from 'rules-engine';
import { toPointer, type Intent, type PatchOp, type Role } from '../../shared/protocol';
import { requireInactiveItem, transferItem, transferCoins, validateTransferredInventory } from './inventory-transfer';
import { type SessionContext, violation } from './context';

export type ContainerIntent = Extract<Intent, { kind: 'container.open' | 'container.close' | 'container.move' | 'container.transfer' | 'container.coins' }>;
const emptyCoins = () => ({ cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 });

export function mutateContainer(ctx: SessionContext, playerId: string, role: Role, intent: ContainerIntent): PatchOp[] {
  const character = ctx.ownCharacter(playerId, role, intent.data.characterId);
  if (ctx.current.combat || character.form) throw violation('Organize recipientes fora do combate e da transformação.');
  return [{ op: 'replace', path: toPointer('characters', character.id, 'inventory'), value: mutateInventoryContainers(ctx, character.inventory, intent) }];
}

/** Mesmas regras de hierarquia, capacidade e identidade para personagens e NPCs. */
export function mutateInventoryContainers(ctx: Pick<SessionContext, 'deps'>, original: Inventory, intent: ContainerIntent): Inventory {
  const before = new Map(containerViews(original, (id) => ctx.deps.item(id)).map((c) => [c.id, c]));
  const inventory = structuredClone(original);
  const containers = inventory.containers ??= [];
  const get = (id: string) => {
    const c = containers.find((entry) => entry.shell.instanceId === id);
    if (!c) throw violation('Recipiente não encontrado');
    return c;
  };
  const location = (id: string | null) => id === null ? inventory : get(id);
  switch (intent.kind) {
    case 'container.open': {
      const index = inventory.items.findIndex((entry) => entry.instanceId === intent.data.instanceId);
      const entry = inventory.items[index];
      if (!entry || !ctx.deps.item(entry.itemId) || !Object.hasOwn(CONTAINER_RULES, entry.itemId)) throw violation('Item não é um recipiente suportado');
      requireInactiveItem(entry);
      if (containers.length >= MAX_CONTAINERS) throw violation('Limite de recipientes atingido');
      const shell = { ...entry, quantity: 1 };
      if (entry.quantity === 1) inventory.items.splice(index, 1);
      else { entry.quantity--; shell.instanceId = ctx.deps.newId(); }
      containers.push({ shell, parentId: null, items: [], currency: emptyCoins() });
      break;
    }
    case 'container.close': {
      const c = get(intent.data.containerId);
      if (c.items.length || Object.values(c.currency).some((n) => n > 0) || containers.some((x) => x.parentId === c.shell.instanceId)) throw violation('Esvazie o recipiente primeiro');
      if (c.parentId !== null) throw violation('Retire o recipiente do pai primeiro');
      inventory.items.push(c.shell);
      containers.splice(containers.indexOf(c), 1);
      break;
    }
    case 'container.move': {
      const c = get(intent.data.containerId);
      const destination = intent.data.destinationId;
      if (destination !== null) get(destination);
      if (destination !== null && isExtradimensional(c.shell.itemId)) throw violation('Recipientes extradimensionais devem ficar na raiz');
      c.parentId = destination;
      break;
    }
    case 'container.transfer': {
      const { sourceId, destinationId } = intent.data;
      transferItem(ctx, location(sourceId), location(destinationId), intent.data, (entry) => {
        if (destinationId !== null && isExtradimensional(entry.itemId)) throw violation('Item extradimensional deve ficar na raiz');
      });
      break;
    }
    case 'container.coins': {
      const { sourceId, destinationId } = intent.data;
      transferCoins(location(sourceId), location(destinationId), intent.data);
      break;
    }
  }
  const parsed = validateTransferredInventory(inventory);
  for (const view of containerViews(parsed, (id) => ctx.deps.item(id))) {
    if (view.capacity === undefined || (view.contentWeight <= view.capacity && view.unknownItems === 0)) continue;
    const old = before.get(view.id);
    // Deixe retirar conteúdo de um recipiente que ficou inválido após alteração do catálogo.
    if (old && (old.contentWeight > view.capacity || old.unknownItems > 0) &&
      view.contentWeight <= old.contentWeight && view.unknownItems <= old.unknownItems) continue;
    throw violation(`${view.name}: capacidade excedida ou peso desconhecido`);
  }
  return parsed;
}
