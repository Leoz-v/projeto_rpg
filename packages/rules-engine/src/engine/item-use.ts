import type { Ability, CreatureType } from '../schemas/common';
import type { InventoryEntry } from '../schemas/inventory';
import type { Item } from '../schemas/item';
import type { ItemActivity, ItemUse, ItemUsePart } from '../schemas/item-use';

/** Usar um item (nota 0074): o que o item faz, com a CD de quem usa. Quem rola e aplica é o Host. */

/** O uso do item: o da variante (cada Potion of Healing), ou o do próprio item. */
/** Atividades disponíveis na variante concreta; variante declarada substitui a lista. */
export function itemActivities(item: Item, variantId: InventoryEntry['variantId']): readonly ItemActivity[] {
  if (item.kind === 'magic_item') return item.variants.find(v => v.id === variantId)?.activities ?? item.activities ?? [];
  return item.kind === 'gear' ? item.activities ?? [] : [];
}

/** Usos de uma atividade são da cópia, não da reserva de cargas compartilhada. */
export function activityUsesAvailable(activity: ItemActivity, entry: InventoryEntry): number {
  const spent = entry.activityUsesSpent;
  return Math.max(0, (activity.uses?.max ?? 0) - (spent && Object.hasOwn(spent, activity.id) ? spent[activity.id] ?? 0 : 0));
}

export function hasActivityUses(item: Item | undefined, variantId: InventoryEntry['variantId']): boolean {
  return item !== undefined && itemActivities(item, variantId).some(activity => activity.uses !== undefined);
}

export function activityUsesAfterRecovery(item: Item, entry: InventoryEntry, event: 'short' | 'long' | 'dawn'): { entry: InventoryEntry; recovered: { name: string; amount: number; available: number; max: number }[] } {
  let spent = { ...entry.activityUsesSpent };
  const recovered: { name: string; amount: number; available: number; max: number }[] = [];
  for (const activity of itemActivities(item, entry.variantId)) {
    const rule = activity.uses;
    if (!rule || !Object.hasOwn(spent, activity.id)) continue;
    if (!(rule.recovery === 'short_rest' && (event === 'short' || event === 'long') ||
      rule.recovery === 'long_rest' && event === 'long' || rule.recovery === 'dawn' && event === 'dawn')) continue;
    const missing = Math.min(rule.max, spent[activity.id] ?? 0);
    const amount = Math.min(missing, rule.amount ?? rule.max);
    if (!amount) continue;
    const left = missing - amount;
    if (left === 0) spent = Object.fromEntries(Object.entries(spent).filter(([id]) => id !== activity.id)); else spent[activity.id] = left;
    recovered.push({ name: activity.name, amount, available: rule.max - left, max: rule.max });
  }
  return recovered.length ? { entry: { ...entry, activityUsesSpent: spent }, recovered } : { entry, recovered };
}

export function itemActivityProblem(item: Item, entry: InventoryEntry, activity: ItemActivity): string | undefined {
  if ((activity.activation === 'attuned' || item.activation === 'attuned') && !entry.attuned) return 'Exige sintonização';
  if (activity.activation === 'equipped' && !entry.equipped) return 'Exige que o item esteja equipado';
  if (activity.uses && entry.quantity !== 1) return 'Separe as cópias com usos independentes';
  if (activity.uses && activityUsesAvailable(activity, entry) === 0) return 'Usos da atividade esgotados';
  if (entry.quantity < activity.quantity) return 'Quantidade insuficiente';
  if (activity.use.charges !== undefined && (item.kind !== 'magic_item' || !item.charges || Math.max(0, item.charges.max - (entry.chargesSpent ?? 0)) < activity.use.charges)) return 'Cargas insuficientes';
  return undefined;
}

/** Sem id, preserva o uso legado; id inválido nunca cai no legado. */
export function itemUse(item: Item, variantId: InventoryEntry['variantId'], activityId?: string): ItemUse | undefined {
  if (activityId !== undefined) return itemActivities(item, variantId).find(activity => activity.id === activityId)?.use;
  if (item.kind === 'magic_item') return item.variants.find((v) => v.id === variantId)?.use ?? item.use;
  return item.kind === 'gear' ? item.use : undefined;
}

/** Nome da unidade usada: o da variante, se houver. */
export function usedItemName(item: Item, variantId: InventoryEntry['variantId']): string {
  return (item.kind === 'magic_item' ? item.variants.find((v) => v.id === variantId)?.name : undefined) ?? item.name;
}

/** O item é gasto ao ser usado. */
export const isConsumed = (item: Item): boolean => (item.kind === 'gear' || item.kind === 'magic_item') && item.consumable;

/** As opções à escolha de quem usa (a parte `buff` com `options`; no máximo uma por item). */
export function itemUseOptions(use: ItemUse): string[] {
  return use.parts.flatMap((p) => (p.kind === 'buff' ? p.options.map((o) => o.label) : []));
}

/** Alguma parte causa dano (precisa de um token para a proposta). */
export const itemUseDamages = (use: ItemUse): boolean => use.parts.some((p) => (p.kind === 'damage' && p.damage.length > 0) || (p.kind === 'save' && (p.damage.length > 0 || p.successDamage !== undefined)));

/** CD da salvaguarda (SRD 5.2.1, Acid e Holy Water: 8 + modificador + bônus de proficiência). */
export function itemSaveDc(dc: Extract<ItemUsePart, { kind: 'save' }>['dc'], user: { proficiencyBonus: number; modifier: (ability: Ability) => number }): number {
  return typeof dc === 'number' ? dc : 8 + user.modifier(dc.ability) + user.proficiencyBonus;
}

/** Como o tipo da criatura muda a salvaguarda: rola, não é afetada, ou passa sem rolar. Sem tipo conhecido, rola. */
export function itemSaveApplies(part: Extract<ItemUsePart, { kind: 'save' }>, type: CreatureType | undefined): 'roll' | 'unaffected' | 'auto_success' {
  if (type === undefined) return 'roll';
  if (part.onlyTypes && !part.onlyTypes.includes(type)) return 'unaffected';
  if (part.exceptTypes?.includes(type)) return 'auto_success';
  return 'roll';
}
