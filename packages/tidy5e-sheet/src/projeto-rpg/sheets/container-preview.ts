import type { InventoryContainerView, TidyContainerSheetData } from '../host-api';

export function containerCapacity(container: InventoryContainerView): TidyContainerSheetData['capacity'] {
  if (container.capacity === undefined) return undefined;
  return { type: 'weight', value: container.contentWeight, max: container.capacity, units: 'lb',
    unknownItems: container.unknownItems, coinWeight: container.coinWeight };
}

/** Navigate only direct children, never a stored-item ID or an ancestor. */
export function childContainer(parent: InventoryContainerView, id: string, containers: readonly InventoryContainerView[],
  visited: readonly string[]): InventoryContainerView | undefined {
  if (parent.id === id || visited.includes(id) || parent.items.some(item => item.id === id)) return undefined;
  const matches = containers.filter(entry => entry.id === id);
  return matches.length === 1 && matches[0]?.parentId === parent.id ? matches[0] : undefined;
}

export function containerPreview(characterId: string, container: InventoryContainerView, containers: readonly InventoryContainerView[]): TidyContainerSheetData {
  const capacity = containerCapacity(container);
  return {
    id: JSON.stringify([characterId, container.id]), name: container.name,
    ...(container.description === undefined ? {} : { description: container.description }),
    currency: container.currency, weightlessContents: container.weightlessContents,
    ...(capacity === undefined ? {} : { capacity }),
    items: [...container.items, ...containers.filter(child => childContainer(container, child.id, containers, []) === child).map(child => ({
      id: child.id, name: child.name, kind: 'container', quantity: 1,
      ...(child.carriedUnknown ? {} : { weight: child.carriedWeight }),
    }))],
  };
}
