import type { Inventory, InventoryEntry } from '../schemas/inventory';
import type { Item } from '../schemas/item';
import type { SpellMaterialRequirement } from '../schemas/spell';
import { costInCp } from './coins';
import { eligibleActivityMaterial, materialDefinitionAllowed } from './item-activity-costs';

export interface SpellMaterialStatus {
  itemId: string;
  label: string;
  quantity: number;
  available: number;
  costGp: number;
  consumed: boolean;
}
export interface SpellMaterialPlan {
  statuses: SpellMaterialStatus[];
  spent: ReadonlyMap<string, number>;
  problem?: string;
}

/** O preço declarado exige valor em bens, nunca debita moedas. O valor do
 * catálogo é por lote; a quantidade da ficha é por unidade. */
export function spellMaterialDefinitionProblem(requirement: SpellMaterialRequirement, item: Item | undefined): string | undefined {
  if (!item || (item.kind === 'gear' && item.service)) return 'Material de magia inexistente: ' + requirement.itemId;
  if (requirement.consumed && !materialDefinitionAllowed(item)) return 'Material de magia não consumível: ' + item.name;
  if (requirement.costGp > 0 && (!item.cost || costInCp(item.cost) * requirement.quantity < Math.round(requirement.costGp * 100) * (item.perPurchase ?? 1)))
    return 'Valor insuficiente do material de magia: ' + item.name;
  return undefined;
}

/** A reserva consumida segue a segurança dos custos de atividades. Material
 * reutilizável pode estar equipado, mas não pode estar não identificado,
 * transformado ou guardado num recipiente: é necessário apresentar a cópia física na raiz. */
function availableEntry(entry: InventoryEntry, requirement: SpellMaterialRequirement): boolean {
  if (entry.itemId !== requirement.itemId || entry.identification?.identified === false || entry.pact || entry.variantId || entry.baseItemId || entry.spellId)
    return false;
  return !requirement.consumed || eligibleActivityMaterial(entry, '');
}
export function planSpellMaterials(requirements: readonly SpellMaterialRequirement[], inventory: Inventory | undefined, lookup: (id: string) => Item | undefined): SpellMaterialPlan {
  const statuses: SpellMaterialStatus[] = [];
  const spent = new Map<string, number>();
  let problem: string | undefined;
  for (const requirement of requirements) {
    const definition = lookup(requirement.itemId);
    const issue = spellMaterialDefinitionProblem(requirement, definition);
    const items = issue ? [] : (inventory?.items ?? []).filter(entry => availableEntry(entry, requirement));
    const available = items.reduce((sum, entry) => sum + entry.quantity - (spent.get(entry.instanceId) ?? 0), 0);
    const label = (definition?.name ?? requirement.itemId).slice(0, 100);
    statuses.push({ ...requirement, label, available });
    problem ??= issue ?? (available < requirement.quantity ? label + ': material necessário ' + String(requirement.quantity) + ', disponível ' + String(available) : undefined);
    if (!requirement.consumed || available < requirement.quantity) continue;
    let remaining = requirement.quantity;
    for (const entry of items) {
      const previous = spent.get(entry.instanceId) ?? 0;
      const amount = Math.min(entry.quantity - previous, remaining);
      if (amount > 0) spent.set(entry.instanceId, amount + previous);
      remaining -= amount;
      if (remaining === 0) break;
    }
  }
  return { statuses, spent, ...(problem ? { problem } : {}) };
}

/** Resultado imutável. Só o Host aplica se a conjuração completa for válida. */
export function consumeSpellMaterials(inventory: Inventory, plan: SpellMaterialPlan): Inventory {
  if (plan.problem) throw new Error(plan.problem);
  if (!plan.spent.size) return inventory;
  return { ...inventory, items: inventory.items.flatMap(entry => {
    const amount = plan.spent.get(entry.instanceId);
    if (!amount) return [entry];
    if (amount > entry.quantity) throw new Error('Material de magia alterado');
    return amount === entry.quantity ? [] : [{ ...entry, quantity: entry.quantity - amount }];
  }) };
}
