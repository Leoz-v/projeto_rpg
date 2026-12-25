import { describe, expect, it } from 'vitest';
import type { InventoryEntry } from 'rules-engine';
import { ItemSchema } from 'rules-engine/schemas';
import type { ItemSummary } from '../../../shared/ipc';
import { npcItemCapabilities, npcItemSheetData, type NpcItemCatalog } from './npc-item-activities';

const entry: InventoryEntry = { instanceId: 'one', itemId: 'wand', variantId: 'a', baseItemId: 'staff', quantity: 1, equipped: true, attuned: true };
const catalog: ItemSummary = {
  id: 'wand', name: 'Wand', kind: 'magic_item', attunement: true, variants: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], bases: [{ id: 'staff', name: 'Staff' }, { id: 'sword', name: 'Sword' }],
  npcCapabilities: [
    { variantId: 'a', baseItemId: 'staff', charges: { max: 7 }, casting: { requiresAttunement: true, requiresEquipped: true, spells: [{ spellId: 'fireball', name: 'Fireball', choices: [{ charges: 1, level: 3 }] }] } },
    { variantId: 'a', baseItemId: 'sword', weapon: { versatile: false, reach: 5 } },
    { variantId: 'b', baseItemId: 'staff', healing: true },
  ],
};
describe('NPC item sheet activity metadata', () => {
  it('uses the actual exact catalog definition in an NPC item sheet, including loot and alternate chat prose', () => {
    const gem = ItemSchema.parse({ id: 'gem', name: 'Gem', kind: 'gear', lootType: 'gem', lootSubtype: 'Jade', rarity: 'rare', description: 'Detailed gem', chatDescription: 'Short gem', weight: 2 });
    const owned = { ...entry, itemId: 'gem', variantId: undefined, baseItemId: undefined, quantity: 3 };
    const metadata: NpcItemCatalog = { id: 'gem', name: 'Gem', kind: 'gear', attunement: false, variants: [], bases: [], definition: gem };
    expect(npcItemSheetData('npc', owned, 'Gem', metadata)).toMatchObject({ subtype: 'loot', description: 'Detailed gem', chatDescription: 'Short gem', quantity: 3, weight: 2, rarity: 'rare', details: { lootType: 'gem', lootSubtype: 'Jade' } });
    expect(npcItemSheetData('npc', owned, 'Gem', { ...metadata, id: 'other' }).chatDescription).toBeUndefined();
  });
  it('uses only the exact variant and base, with live charges and stable instance identity', () => {
    const item = npcItemSheetData('npc-one', { ...entry, chargesSpent: 3 }, 'Wand', catalog);
    expect(item.activities?.map(row => row.id)).toEqual(['spell:fireball']);
    expect(item.details).toMatchObject({ usesValue: 4, usesMax: 7 });
    expect(npcItemSheetData('npc-one', entry, 'Wand', catalog).id).toBe(item.id);
    expect(npcItemSheetData('npc-two', entry, 'Wand', catalog).id).not.toBe(item.id);
    expect(npcItemSheetData('npc-one', { ...entry, baseItemId: 'sword' }, 'Sword', catalog).activities?.map(row => row.id)).toEqual(['attack']);
    expect(npcItemSheetData('npc-one', { ...entry, variantId: 'b' }, 'Wand', catalog).activities?.map(row => row.id)).toEqual(['heal']);
  });
  it('combines independent casting and charge metadata with only the selected base weapon', () => {
    const combined: ItemSummary = { ...catalog, npcCapabilities: [
      { variantId: 'a', charges: { max: 5 }, casting: { requiresAttunement: true, requiresEquipped: true, spells: [{ spellId: 'light', name: 'Light', choices: [{ charges: 0, level: 0 }] }] } },
      { variantId: 'a', baseItemId: 'staff', weapon: { versatile: true, reach: 5 } },
      { variantId: 'a', baseItemId: 'sword', armor: { category: 'shield', base: 0, dexterity: false, bonus: 2, stealth: false, requiresAttunement: false } },
    ] };
    const result = npcItemCapabilities(entry, combined);
    expect(result.chargeInfo?.max).toBe(5);
    expect(result.capability?.weapon?.versatile).toBe(true);
    expect(result.capability?.armor).toBeUndefined();
    expect(npcItemSheetData('npc', entry, 'Staff', combined).activities?.map(row => row.id)).toEqual(['attack', 'spell:light']);
    expect(npcItemCapabilities({ ...entry, baseItemId: 'unknown' }, combined).capability).toBeUndefined();
  });
  it('does not expose actions for an unknown or mismatched definition', () => {
    expect(npcItemCapabilities({ ...entry, baseItemId: 'unknown' }, catalog).chargeInfo).toBeUndefined();
    expect(npcItemSheetData('npc', entry, 'Wand', { ...catalog, id: 'other' }).activities).toEqual([]);
    expect(npcItemSheetData('npc', entry, 'Wand', null).activities).toEqual([]);
  });
  it('requires the selected scroll spell in the exact variant', () => {
    const scroll: ItemSummary = { id: 'scroll', name: 'Scroll', kind: 'magic_item', attunement: false, bases: [], variants: [{ id: 'level_3', name: 'Scroll', spells: [{ id: 'fireball', name: 'Fireball' }] }] };
    const copy: InventoryEntry = { instanceId: 'scroll-one', itemId: 'scroll', variantId: 'level_3', spellId: 'fireball', equipped: false, attuned: false, quantity: 1 };
    expect(npcItemSheetData('npc', copy, 'Scroll', scroll).activities?.map(row => row.id)).toEqual(['scroll']);
    expect(npcItemSheetData('npc', { ...copy, spellId: 'light' }, 'Scroll', scroll).activities).toEqual([]);
  });
});

it('projects restoration only for an exact live catalog capability', () => {
  const potion: ItemSummary = { id: 'homebrew_restore', name: 'Restore', kind: 'magic_item', attunement: false,
    variants: [], bases: [], npcCapabilities: [{ restoration: true }] };
  const ref: InventoryEntry = { instanceId: 'restore', itemId: potion.id, quantity: 2, equipped: false, attuned: false };
  expect(npcItemSheetData('npc', ref, potion.name, potion)).toMatchObject({ subtype: 'consumable', activities: [{ id: 'restore', type: 'utility' }] });
  expect(npcItemSheetData('npc', { ...ref, itemId: 'other' }, potion.name, potion).activities).toEqual([]);
  expect(npcItemSheetData('npc', { ...ref, variantId: 'invalid' }, potion.name, potion).activities).toEqual([]);
});
