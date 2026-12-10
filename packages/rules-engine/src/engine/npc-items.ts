import type { Item } from '../schemas/item';
import { homebrewPassiveEffects } from '../schemas/homebrew-passive-effects';
import type { Inventory, InventoryEntry } from '../schemas/inventory';
import type { Effect } from '../schemas/effect';
import type { ItemUsePart } from '../schemas/item-use';
import { isConsumed, itemUse, usedItemName } from './item-use';
import type { NamedEffects } from './creature-effects';

/** Cura simples e autocontida: outras partes exigem um executor de itens de NPC mais amplo. */
export function npcHealingUse(item: Item, variantId?: string): Extract<ItemUsePart, { kind: 'heal' }> | undefined {
  if (!isConsumed(item) || item.activation === 'attuned') return undefined;
  if (item.kind === 'magic_item' && (item.charges || item.attunement || item.base || (item.variants.length > 0 && !item.variants.some(v => v.id === variantId)))) return undefined;
  const use = itemUse(item, variantId);
  const part = use?.parts[0];
  return use?.targets === 'one' && !use.area && use.charges === undefined && use.maxCharges === undefined && use.parts.length === 1 && part?.kind === 'heal' ? part : undefined;
}

/** Somente acessórios adicionais, sem armadura/arma base e sem restrições de sintonização não modeladas. */
export function npcAccessoryDefenses(item: Item, variantId?: string): Effect[] {
  if (item.kind !== 'magic_item' || !['ring', 'wondrous'].includes(item.category) || item.base || item.consumable) return [];
  if (item.attunement && (item.attunement.by || item.attunement.classes.length || item.attunement.spellcaster)) return [];
  const variant = item.variants.find(v => v.id === variantId);
  if ((item.variants.length > 0 && !variant) || (variantId !== undefined && !variant)) return [];
  return [...item.effects, ...(variant?.effects ?? [])].filter(effect => {
    if (effect.when !== undefined || ('note' in effect && effect.note !== undefined)) return false;
    return (effect.type === 'flat_bonus' && effect.target === 'ac' && typeof effect.value === 'number')
      || effect.type === 'minimum_ac' || effect.type === 'resistance' || effect.type === 'vulnerability'
      || (effect.type === 'immunity' && effect.damageType !== undefined);
  });
}

export function npcAccessoryActive(item: Item, entry: InventoryEntry): boolean {
  return entry.quantity === 1 && (item.activation === 'carried' || (item.activation === 'equipped' && entry.equipped) || (item.activation === 'attuned' && entry.attuned));
}

/** Aprovação explícita por instância; cópias da mesma definição não acumulam. */
export function npcInventoryDefenses(inventory: Inventory, approvedIds: readonly string[], lookup: (id: string) => Item | undefined): NamedEffects[] {
  const approved = new Set(approvedIds);
  const seen = new Set<string>();
  const result: NamedEffects[] = [];
  for (const entry of inventory.items) {
    if (!approved.has(entry.instanceId) || seen.has(entry.itemId)) continue;
    const item = lookup(entry.itemId);
    if (!item || !npcAccessoryActive(item, entry)) continue;
    const effects = npcAccessoryDefenses(item, entry.variantId);
    if (!effects.length) continue;
    seen.add(entry.itemId);
    result.push({ name: usedItemName(item, entry.variantId), effects });
  }
  return result;
}

/** Aprovação de salvaguardas separada da autorização defensiva anterior. */
export function npcAccessorySaveEffects(item: Item, variantId?: string): Effect[] {
  if (item.kind !== 'magic_item' || !['ring', 'wondrous'].includes(item.category) || item.base || item.consumable) return [];
  if (item.attunement && (item.attunement.by || item.attunement.classes.length || item.attunement.spellcaster)) return [];
  const variant = item.variants.find(v => v.id === variantId);
  if ((item.variants.length > 0 && !variant) || (variantId !== undefined && !variant)) return [];
  return [...item.effects, ...(variant?.effects ?? [])].filter(effect => {
    if (effect.when !== undefined || ('note' in effect && effect.note !== undefined)) return false;
    return effect.type === 'flat_bonus' && typeof effect.value === 'number' && effect.target.startsWith('save.');
  });
}

export function npcInventorySaveEffects(inventory: Inventory, approvedIds: readonly string[], lookup: (id: string) => Item | undefined): NamedEffects[] {
  const seen = new Set<string>();
  const approved = new Set(approvedIds);
  const result: NamedEffects[] = [];
  for (const entry of inventory.items) {
    if (!approved.has(entry.instanceId) || seen.has(entry.itemId) || entry.pact) continue;
    const item = lookup(entry.itemId);
    if (!item || !npcAccessoryActive(item, entry)) continue;
    const effects = npcAccessorySaveEffects(item, entry.variantId);
    if (!effects.length) continue;
    seen.add(entry.itemId);
    result.push({ name: usedItemName(item, entry.variantId), effects });
  }
  return result;
}

/** Autorização nova e explícita; não amplia aprovações defensivas ou de salvaguarda antigas. */
export function npcAccessoryPassiveEffects(item: Item, variantId?: string): Effect[] {
  if (!item.id.startsWith('homebrew_') || variantId !== undefined) return [];
  return (homebrewPassiveEffects(item) ?? []).filter(effect =>
    (effect.type === 'flat_bonus' && effect.target === 'initiative') ||
    (effect.type === 'immunity' && 'condition' in effect));
}

export function npcInventoryPassiveEffects(inventory: Inventory, approvedIds: readonly string[], lookup: (id: string) => Item | undefined): NamedEffects[] {
  const approved = new Set(approvedIds);
  const seen = new Set<string>();
  const result: NamedEffects[] = [];
  for (const entry of inventory.items) {
    if (!approved.has(entry.instanceId) || seen.has(entry.itemId) || entry.pact || entry.baseItemId !== undefined || entry.spellId !== undefined) continue;
    const item = lookup(entry.itemId);
    if (!item || !npcAccessoryActive(item, entry)) continue;
    const effects = npcAccessoryPassiveEffects(item, entry.variantId);
    if (!effects.length) continue;
    seen.add(entry.itemId);
    result.push({ name: usedItemName(item, entry.variantId), effects });
  }
  return result;
}
