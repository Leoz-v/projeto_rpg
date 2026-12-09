import { CONTAINER_RULES, containerViews, isExtradimensional, InventorySchema, MAX_CONTAINERS, chargedItem, type InventoryEntry } from 'rules-engine';
import { MAX_COINS, MAX_INVENTORY_ITEMS, toPointer, type Intent, type PatchOp, type Role } from '../../shared/protocol';
import { type SessionContext, violation } from './context';

type ContainerIntent = Extract<Intent, { kind: 'container.open' | 'container.close' | 'container.move' | 'container.transfer' | 'container.coins' }>;
const emptyCoins = () => ({ cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 });

export function mutateContainer(ctx: SessionContext, playerId: string, role: Role, intent: ContainerIntent): PatchOp[] {
  const character = ctx.ownCharacter(playerId, role, intent.data.characterId);
  if (ctx.current.combat || character.form) throw violation('Organize recipientes fora do combate e da transformação.');
  const before = new Map(containerViews(character.inventory, (id) => ctx.deps.item(id)).map((c) => [c.id, c]));
  const inventory = structuredClone(character.inventory);
  const containers = inventory.containers ??= [];
  const get = (id: string) => {
    const c = containers.find((entry) => entry.shell.instanceId === id);
    if (!c) throw violation('Recipiente não encontrado');
    return c;
  };
  const location = (id: string | null) => id === null ? inventory : get(id);
  const free = (entry: InventoryEntry) => {
    if (entry.equipped || entry.attuned || entry.pact) throw violation('Desequipe e desvincule o item antes de guardar.');
  };
  const d = intent.data;
  switch (intent.kind) {
    case 'container.open': {
      const index = inventory.items.findIndex((entry) => entry.instanceId === intent.data.instanceId);
      const entry = inventory.items[index];
      if (!entry || !ctx.deps.item(entry.itemId) || !Object.hasOwn(CONTAINER_RULES, entry.itemId)) throw violation('Item não é um recipiente suportado');
      free(entry);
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
      const { sourceId, destinationId, instanceId, quantity, expectedQuantity } = intent.data;
      if (sourceId === destinationId) throw violation('Escolha outro destino');
      const source = location(sourceId), target = location(destinationId);
      const index = source.items.findIndex((entry) => entry.instanceId === instanceId);
      const entry = source.items[index];
      if (!entry || entry.quantity !== expectedQuantity || quantity > entry.quantity) throw violation('Quantidade mudou; atualize a seleção');
      free(entry);
      if (destinationId !== null && isExtradimensional(entry.itemId)) throw violation('Item extradimensional deve ficar na raiz');
      if (quantity !== entry.quantity && (entry.chargesSpent !== undefined || chargedItem(ctx.deps.item(entry.itemId)))) throw violation('Transfira a entrada com cargas inteira');
      const moved = { ...entry, quantity };
      if (quantity === entry.quantity) source.items.splice(index, 1);
      else { entry.quantity -= quantity; moved.instanceId = ctx.deps.newId(); }
      target.items.push(moved);
      break;
    }
    case 'container.coins': {
      const { sourceId, destinationId, coin, quantity, expectedQuantity } = intent.data;
      if (sourceId === destinationId) throw violation('Escolha outro destino');
      const source = location(sourceId).currency, target = location(destinationId).currency;
      if (source[coin] !== expectedQuantity || source[coin] < quantity || target[coin] + quantity > MAX_COINS) throw violation('Saldo mudou ou quantidade inválida');
      source[coin] -= quantity; target[coin] += quantity;
      break;
    }
  }
  const parsed = InventorySchema.safeParse(inventory);
  if (!parsed.success) throw violation('Hierarquia, tamanho ou identidade do inventário inválida');
  const count = parsed.data.items.length + containers.reduce((sum, c) => sum + 1 + c.items.length, 0);
  if (count > MAX_INVENTORY_ITEMS) throw violation('Limite de entradas do inventário atingido');
  for (const view of containerViews(parsed.data, (id) => ctx.deps.item(id))) {
    if (view.capacity === undefined || (view.contentWeight <= view.capacity && view.unknownItems === 0)) continue;
    const old = before.get(view.id);
    // Deixe retirar conteúdo de um recipiente que ficou inválido após alteração do catálogo.
    if (old && (old.contentWeight > view.capacity || old.unknownItems > 0) &&
      view.contentWeight <= old.contentWeight && view.unknownItems <= old.unknownItems) continue;
    throw violation(`${view.name}: capacidade excedida ou peso desconhecido`);
  }
  return [{ op: 'replace', path: toPointer('characters', d.characterId, 'inventory'), value: parsed.data }];
}
