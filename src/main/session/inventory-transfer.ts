import { chargedItem, InventorySchema, type Inventory, type InventoryEntry } from 'rules-engine';
import { MAX_COINS, MAX_INVENTORY_ITEMS, MAX_ITEM_QUANTITY } from '../../shared/protocol';
import { type SessionContext, violation } from './context';

/** Operações sobre cópias de trabalho, nunca sobre o estado autoritativo.
 * Cada chamador valida acesso, revisões e capacidade antes de publicar os patches. */
type Stock = Pick<Inventory, 'items' | 'currency'>;
type ItemTransfer = { instanceId: string; quantity: number; expectedQuantity: number };
type CoinTransfer = { coin: keyof Inventory['currency']; quantity: number; expectedQuantity: number };
export function requireInactiveItem(entry: InventoryEntry): void {
  if (entry.equipped || entry.attuned || entry.pact) throw violation('Desequipe e desvincule o item antes de transferir');
}
export function transferItem(ctx: Pick<SessionContext, 'deps'>, source: Stock, target: Stock, data: ItemTransfer, check?: (entry: InventoryEntry) => void): void {
  if (source === target || source.items === target.items) throw violation('Escolha outro destino');
  const { instanceId, quantity, expectedQuantity } = data;
  const index = source.items.findIndex((entry) => entry.instanceId === instanceId);
  const entry = source.items[index];
  if (!entry || entry.quantity !== expectedQuantity || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > MAX_ITEM_QUANTITY || quantity > entry.quantity) throw violation('Quantidade alterada ou inválida');
  requireInactiveItem(entry);
  check?.(entry);
  if (quantity !== entry.quantity && (entry.chargesSpent !== undefined || Object.values(entry.activityUsesSpent ?? {}).some(spent => spent > 0) || chargedItem(ctx.deps.item(entry.itemId)))) throw violation('Transfira a entrada com cargas ou usos gastos inteira');
  const moved = { ...entry, quantity, instanceId: quantity === entry.quantity ? entry.instanceId : ctx.deps.newId() };
  if (target.items.some((item) => item.instanceId === moved.instanceId)) throw violation('Instância repetida no destino');
  if (quantity === entry.quantity) source.items.splice(index, 1);
  else entry.quantity -= quantity;
  target.items.push(moved);
}
export function transferCoins(source: Stock, target: Stock, data: CoinTransfer): void {
  if (source === target || source.currency === target.currency) throw violation('Escolha outro destino');
  const { coin, quantity, expectedQuantity } = data;
  if (!Number.isSafeInteger(quantity) || quantity < 1 || source.currency[coin] !== expectedQuantity || source.currency[coin] < quantity || target.currency[coin] + quantity > MAX_COINS) throw violation('Saldo alterado ou quantidade inválida');
  source.currency[coin] -= quantity;
  target.currency[coin] += quantity;
}
export function validateTransferredInventory(inventory: Inventory): Inventory {
  const parsed = InventorySchema.safeParse(inventory);
  if (!parsed.success) throw violation('Hierarquia ou identidade de inventário inválida');
  const count = parsed.data.items.length + (parsed.data.containers ?? []).reduce((sum, c) => sum + 1 + c.items.length, 0);
  if (count > MAX_INVENTORY_ITEMS) throw violation('Limite de entradas do inventário atingido');
  return parsed.data;
}
