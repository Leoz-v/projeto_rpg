import type { Inventory, InventoryEntry } from 'rules-engine';
import type { IntentData } from '../../../shared/protocol';
import { applyCustomSections, appendGlobalSections } from '../tidy/quadrone/features/custom-item-sections';
import { matchesItem, sortItems, type ItemTableControls } from '../tidy/quadrone/components/TidyItemTable';
import { NPC_INVENTORY_GROUPS, npcInventorySectionKey } from '../tidy/quadrone/components/NpcGearTable';

export type NpcInventoryFilter = 'all' | 'equipped' | 'attuned';
export const npcInventoryItemKey = (entry: InventoryEntry) => 'item:' + entry.instanceId;

export function npcInventorySections(items: readonly InventoryEntry[], kindOf: (entry: InventoryEntry) => string | undefined,
  label: (entry: InventoryEntry) => string, controls: Pick<ItemTableControls, 'search' | 'sort' | 'emptyGlobalSections'> & { customSections: { assignments: Readonly<Record<string, string>> } }, filter: NpcInventoryFilter) {
  const kind = (entry: InventoryEntry) => NPC_INVENTORY_GROUPS.find(([value]) => value === kindOf(entry))?.[0] ?? 'other';
  const groups = NPC_INVENTORY_GROUPS.map(([value, title]) => ({
    key: npcInventorySectionKey(value), title, rows: items.filter(entry => kind(entry) === value),
  })).filter(section => section.rows.length > 0);
  const assigned = applyCustomSections(groups, 'inventory', controls.customSections.assignments, npcInventoryItemKey);
  return appendGlobalSections(assigned.map(section => ({ ...section, rows: sortItems(section.rows.filter(entry =>
    (filter === 'all' || entry[filter]) &&
    matchesItem(controls.search, label(entry), entry.itemId, section.title)), controls.sort, label),
  })).filter(section => section.rows.length > 0), 'inventory', controls.emptyGlobalSections, filter === 'all' && !controls.search.trim());
}

/** Private in-sheet drag. Revalidate the actor, revision and source before dispatch. */
export const NPC_INVENTORY_DRAG_MIME = 'application/x-projeto-rpg-npc-inventory';
export type NpcInventoryDrag = { tokenId: string; revision: number; instanceId: string; sourceId: string | null; quantity: number; kind: 'item' | 'container' };
type Action = IntentData<'npc.inventory'>['action'];

export function npcInventoryDrop(inventory: Inventory, drag: NpcInventoryDrag, tokenId: string, revision: number, destinationId: string | null): Action | undefined {
  if (drag.tokenId !== tokenId || drag.revision !== revision || drag.sourceId === destinationId || drag.instanceId === destinationId) return undefined;
  const containers = inventory.containers ?? [];
  const target = destinationId === null ? undefined : containers.find(row => row.shell.instanceId === destinationId);
  if (destinationId !== null && !target) return undefined;
  if (drag.kind === 'item') {
    const source = drag.sourceId === null ? inventory : containers.find(row => row.shell.instanceId === drag.sourceId);
    const entry = source?.items.find(row => row.instanceId === drag.instanceId);
    if (!entry || entry.equipped || entry.attuned || entry.pact || entry.quantity !== drag.quantity || drag.quantity <= 0) return undefined;
    return { kind: 'container.transfer', instanceId: entry.instanceId, quantity: entry.quantity, expectedQuantity: entry.quantity, sourceId: drag.sourceId, destinationId };
  }
  const container = containers.find(row => row.shell.instanceId === drag.instanceId);
  if (!container || container.parentId !== drag.sourceId || drag.quantity !== 1) return undefined;
  const visited = new Set<string>();
  let cursor = target;
  while (cursor) {
    if (cursor.shell.instanceId === drag.instanceId || visited.has(cursor.shell.instanceId)) return undefined;
    visited.add(cursor.shell.instanceId);
    const parentId = cursor.parentId;
    cursor = containers.find(row => row.shell.instanceId === parentId);
  }
  return { kind: 'container.move', containerId: container.shell.instanceId, destinationId };
}
