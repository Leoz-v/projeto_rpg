import type { Inventory } from 'rules-engine';
import type { IntentData } from '../../../shared/protocol';

export type ContainerTransfer = Omit<IntentData<'container.transfer'>, 'characterId'>;

/** Validate presentation-level identity and optimistic quantity; the Host
 * still decides capacity, merging, ownership and all rules.
 */
export function containedTransfer(inventory: Inventory, sourceId: string, instanceId: string, destinationId: string | null, expectedQuantity: number, text: string): ContainerTransfer | undefined {
  if (sourceId === destinationId || !/^\d+$/.test(text)) return undefined;
  const source = inventory.containers?.find(c => c.shell.instanceId === sourceId);
  const entry = source?.items.find(item => item.instanceId === instanceId);
  if (!entry || entry.equipped || entry.attuned || entry.pact || entry.quantity !== expectedQuantity) return undefined;
  if (destinationId !== null && !inventory.containers?.some(c => c.shell.instanceId === destinationId)) return undefined;
  const quantity = Number(text);
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > entry.quantity) return undefined;
  return { sourceId, destinationId, instanceId, quantity, expectedQuantity };
}
