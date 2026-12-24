import type { ItemActivityCost } from '../schemas/item-use';
import type { Item } from '../schemas/item';
import type { Inventory, InventoryEntry } from '../schemas/inventory';
import { availableSpellSlots, withSpentSlot, type SpellSlotsSpent } from './spell-slots';
import { availableUses, type ResourcesSpent } from './resources';
import { hasActivityUses } from './item-use';

export interface ActivityCostStatus { label: string; amount: number; available: number }
export interface ActivityCostPlan {
  statuses: ActivityCostStatus[];
  materials: ReadonlyMap<string, number>;
  slots?: SpellSlotsSpent;
  resources?: ResourcesSpent;
  problem?: string;
}

/** Selecionável como material sem apagar a identidade de uma variante,
 * carga, pergaminho ou recipiente aberto. A cópia que executa fica de fora. */
export function materialDefinitionAllowed(item: Item): boolean {
  if (hasActivityUses(item, undefined)) return false;
  if (item.kind === 'gear') return item.service === undefined;
  if (item.kind === 'magic_item') return !item.charges && !item.base && !item.variants.length;
  return true;
}
export function eligibleActivityMaterial(entry: InventoryEntry, sourceId: string): boolean {
  return entry.instanceId !== sourceId && !entry.equipped && !entry.attuned && !entry.pact &&
    entry.chargesSpent === undefined && entry.activityUsesSpent === undefined && entry.variantId === undefined && entry.baseItemId === undefined &&
    entry.spellId === undefined && entry.appearance === undefined && entry.trainingOverride === undefined && entry.toolProficiencyOverride === undefined && entry.identification?.identified !== false;
}

/** Determinístico: apenas planeja as despesas contra o mesmo estado.
 * O Host só aplica o plano inteiro se todos os custos forem pagáveis. */
export function planActivityCosts(
  costs: readonly ItemActivityCost[],
  sourceId: string,
  inventory: Inventory,
  sheet: { resources: readonly { id: string; name: string; max: number }[]; spellcasting: Parameters<typeof availableSpellSlots>[0] } | null | undefined,
  spentSlots: SpellSlotsSpent,
  spentResources: ResourcesSpent,
  lookup: (id: string) => Item | undefined,
): ActivityCostPlan {
  let slots = spentSlots;
  let resources = spentResources;
  const materials = new Map<string, number>();
  const statuses: ActivityCostStatus[] = [];
  const add = (label: string, amount: number, available: number): boolean => {
    statuses.push({ label: label.slice(0, 100), amount, available });
    return available >= amount;
  };
  for (const cost of costs) {
    if (cost.kind === 'material') {
      const definition = lookup(cost.itemId);
      const entries = definition && materialDefinitionAllowed(definition) ? inventory.items.filter(row => row.itemId === cost.itemId && eligibleActivityMaterial(row, sourceId)) : [];
      const available = entries.reduce((sum, row) => sum + row.quantity - (materials.get(row.instanceId) ?? 0), 0);
      if (!add(definition?.name ?? cost.itemId, cost.quantity, available)) continue;
      let remaining = cost.quantity;
      for (const row of entries) {
        const previous = materials.get(row.instanceId) ?? 0;
        const amount = Math.min(remaining, row.quantity - previous);
        if (amount > 0) materials.set(row.instanceId, previous + amount);
        remaining -= amount;
        if (!remaining) break;
      }
    } else if (cost.kind === 'resource') {
      const resource = sheet?.resources.find(row => row.id === cost.resourceId);
      const spent = resource && Object.hasOwn(resources, resource.id) ? resources[resource.id] ?? 0 : 0;
      const available = resource ? availableUses(resource.max, { [resource.id]: spent }, resource.id) : 0;
      if (add(resource?.name ?? cost.resourceId, cost.amount, available) && resource) {
        resources = { ...resources, [resource.id]: spent + cost.amount };
      }
    } else {
      const pools = sheet ? availableSpellSlots(sheet.spellcasting, slots) : undefined;
      const pool = cost.kind === 'pact_slot' ? pools?.pact : pools?.levels.find(row => row.level === cost.level);
      const label = cost.kind === 'pact_slot' ? 'Espaço de Pacto' : `Espaço de ${cost.level}º círculo`;
      if (add(label, cost.quantity, pool?.available ?? 0)) {
        for (let i = 0; i < cost.quantity; i++) slots = withSpentSlot(slots, cost.kind === 'pact_slot' ? 'pact' : { level: cost.level });
      }
    }
  }
  const blocked = statuses.find(row => row.amount > row.available);
  return { statuses, materials, ...(slots !== spentSlots ? { slots } : {}), ...(resources !== spentResources ? { resources } : {}),
    ...(blocked ? { problem: `${blocked.label}: custo ${blocked.amount}, disponíveis ${blocked.available}` } : {}) };
}
