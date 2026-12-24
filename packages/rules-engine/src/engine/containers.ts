import type { Inventory, InventoryEntry } from '../schemas/inventory';
import type { Item } from '../schemas/item';

export type ItemLookup = (id: string) => Item | undefined;
export interface ContainerRule { maxWeight?: number; weightless: boolean; note?: string }
export const CONTAINER_RULES: Readonly<Partial<Record<string, ContainerRule>>> = {
  backpack: { maxWeight: 30, weightless: false },
  basket: { maxWeight: 40, weightless: false },
  pouch: { maxWeight: 6, weightless: false },
  sack: { maxWeight: 30, weightless: false },
  chest: { weightless: false, note: 'Volume máximo: 12 pés cúbicos (verificação manual).' },
  barrel: { weightless: false, note: 'Volume máximo: 4 pés cúbicos de sólidos (verificação manual).' },
  bag_of_holding: { maxWeight: 500, weightless: true, note: 'Volume máximo: 64 pés cúbicos (verificação manual).' },
};
export const isExtradimensional = (id: string): boolean => ['bag_of_holding', 'handy_haversack', 'portable_hole'].includes(id);

export function storedUnitWeight(entry: InventoryEntry, lookup: ItemLookup): number | undefined {
  const item = lookup(entry.itemId);
  if (!item) return undefined;
  if (item.id === 'bag_of_holding') return 5;
  const physical = item.weight !== undefined ? item : lookup(entry.baseItemId ?? (item.kind === 'magic_item' && item.base?.ids.length === 1 ? item.base.ids[0] ?? '' : '')) ?? item;
  return physical.weight === undefined ? undefined : physical.weight / (physical.perPurchase ?? 1);
}

export interface StoredItemView { id: string; name: string; quantity: number; weight?: number; kind?: string }
export interface ContainerView {
  id: string; parentId: string | null; name: string; items: StoredItemView[];
  currency: Inventory['currency']; weightlessContents: boolean; contentWeight: number; unknownItems: number;
  carriedWeight: number; carriedUnknown: number; coinWeight: number; carriedCoinWeight: number;
  capacity?: number; description?: string;
}
export function containerViews(inventory: Inventory, lookup: ItemLookup): ContainerView[] {
  const containers = inventory.containers ?? [];
  const cache = new Map<string, ContainerView>();
  const visit = (id: string, seen: ReadonlySet<string>): ContainerView | undefined => {
    if (seen.has(id)) return undefined;
    const cached = cache.get(id);
    if (cached) return cached;
    const container = containers.find((c) => c.shell.instanceId === id);
    if (!container) return undefined;
    const rule = Object.hasOwn(CONTAINER_RULES, container.shell.itemId) ? CONTAINER_RULES[container.shell.itemId] : undefined;
    const shell = lookup(container.shell.itemId);
    const children = containers.filter((c) => c.parentId === id).flatMap((c) => {
      const view = visit(c.shell.instanceId, new Set([...seen, id]));
      return view ? [view] : [];
    });
    const items = container.items.map((entry): StoredItemView => {
      const unit = storedUnitWeight(entry, lookup);
      const item = lookup(entry.itemId);
      return { id: entry.instanceId, name: entry.appearance?.name ?? item?.name ?? entry.itemId, quantity: entry.quantity,
        ...(unit === undefined ? {} : { weight: unit * entry.quantity }), ...(item ? { kind: item.kind } : {}) };
    });
    const ownCoins = Object.values(container.currency).reduce((sum, n) => sum + n, 0) / 50;
    const coinWeight = ownCoins + children.reduce((sum, child) => sum + child.carriedCoinWeight, 0);
    const contentWeight = ownCoins + items.reduce((sum, item) => sum + (item.weight ?? 0), 0) + children.reduce((sum, child) => sum + child.carriedWeight, 0);
    const unknownItems = items.filter((item) => item.weight === undefined).length + children.reduce((sum, child) => sum + child.carriedUnknown, 0);
    const shellWeight = storedUnitWeight(container.shell, lookup);
    const weightlessContents = rule?.weightless ?? false;
    const view: ContainerView = {
      id, parentId: container.parentId, name: container.shell.appearance?.name ?? shell?.name ?? container.shell.itemId, items,
      currency: container.currency, weightlessContents, contentWeight, unknownItems, coinWeight,
      carriedWeight: (shellWeight ?? 0) + (weightlessContents ? 0 : contentWeight),
      carriedUnknown: Number(shellWeight === undefined) + (weightlessContents ? 0 : unknownItems),
      carriedCoinWeight: weightlessContents ? 0 : coinWeight,
      ...(rule?.maxWeight === undefined ? {} : { capacity: rule.maxWeight }),
      description: [container.shell.appearance?.description ?? shell?.description, rule?.note].filter(Boolean).join('\n\n'),
    };
    cache.set(id, view);
    return view;
  };
  return containers.flatMap((c) => { const v = visit(c.shell.instanceId, new Set()); return v ? [v] : []; });
}
