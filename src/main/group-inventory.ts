import { availableCharges, chargedItem, inventoryUnitWeight, resolveInventory, type Compendium } from 'rules-engine';
import type { GroupInventoryView, GroupInventoryRow } from '../shared/ipc';
import type { PartyGroup } from '../shared/protocol';

/** Resolve collective stock against the campaign compendium without assigning
 * it to a synthetic character. Invalid/unresolved entries remain visible. */
export function groupInventoryView(group: Pick<PartyGroup, 'inventory' | 'revision'>, compendium: Compendium, reveal = true): GroupInventoryView {
  const resolved = new Map(resolveInventory(group.inventory, compendium, { classIds: [], spellcaster: false }, []).map(row => [row.entry.instanceId, row]));
  const spells = new Map(compendium.spells.map(spell => [spell.id, spell.name]));
  const items = group.inventory.items.map((entry): GroupInventoryRow => {
    const row = resolved.get(entry.instanceId);
    if (!reveal && entry.identification?.identified === false) return { id: entry.instanceId, name: entry.identification.name, quantity: entry.quantity };
    if (!row) return { id: entry.instanceId, name: entry.appearance?.name ?? entry.itemId.replaceAll('_', ' '), quantity: entry.quantity };
    const definition = row.magic?.item ?? row.item;
    const magic = definition.kind === 'magic_item' ? definition : undefined;
    const variant = magic?.variants.find(v => v.id === entry.variantId);
    // A base weapon's mundane price is not the price of an unpriced magic variant.
    const cost = variant?.cost ?? definition.cost;
    const weight = inventoryUnitWeight(row);
    const charges = chargedItem(definition);
    const rarity = variant?.rarity ?? magic?.rarity;
    const kind = row.item.kind === 'weapon' ? 'weapon' : row.item.kind === 'tool' ? 'tool'
      : ((definition.kind === 'gear' || definition.kind === 'magic_item') && definition.consumable) || entry.spellId !== undefined ? 'consumable' : 'equipment';
    const name = [row.magic?.name ?? definition.name, row.magic && row.item.id !== definition.id ? row.item.name : undefined,
      entry.spellId === undefined ? undefined : spells.get(entry.spellId) ?? entry.spellId].filter(Boolean).join(' · ');
    return { id: entry.instanceId, name: entry.appearance?.name ?? name, quantity: entry.quantity, kind,
      ...(entry.appearance?.artwork ? { image: `vtt-asset://${entry.appearance.artwork}` } : {}),
      ...(weight === undefined ? {} : { weight }),
      ...(cost === undefined ? {} : { price: { value: cost.amount / (definition.perPurchase ?? 1), denomination: cost.coin } }),
      ...(rarity === undefined ? {} : { rarity }),
      ...(charges === undefined ? {} : { uses: { value: availableCharges(charges.max, entry), max: charges.max } }),
    };
  });
  return { revision: group.revision, items };
}
