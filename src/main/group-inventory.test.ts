import { describe, expect, it } from 'vitest';
import { loadSrdCompendium } from 'rules-engine';
import type { PartyGroup } from '../shared/protocol';
import type { InventoryEntry } from 'rules-engine/schemas';
import { groupInventoryView } from './group-inventory';

const entry = (itemId: string, extra: Partial<InventoryEntry> = {}): InventoryEntry =>
  ({ instanceId: itemId, itemId, quantity: 1, equipped: false, attuned: false, ...extra });
const group = (items: InventoryEntry[]): PartyGroup => ({
  id: 'group', name: 'Grupo', description: '', revision: 7, memberIds: [],
  inventory: { items, currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 } },
});

describe('group inventory metadata', () => {
  const compendium = loadSrdCompendium();
  it('preserves quantity and revision and resolves ordinary item price', () => {
    const result = groupInventoryView(group([entry('rope', { quantity: 3 })]), compendium);
    expect(result.revision).toBe(7);
    expect(result.items[0]).toMatchObject({ id: 'rope', name: 'Rope', quantity: 3, kind: 'equipment', price: { value: 1, denomination: 'gp' } });
  });
  it('categorizes a magical weapon by its resolved physical base', () => {
    const result = groupInventoryView(group([entry('weapon_plus', { variantId: 'plus_1', baseItemId: 'longsword' })]), compendium);
    expect(result.items[0]).toMatchObject({ id: 'weapon_plus', kind: 'weapon', rarity: 'uncommon' });
    expect(result.items[0]?.name).toContain('Longsword');
  });
  it('normalizes published lot prices to the item quantity unit', () => {
    const catalog = { ...compendium, items: compendium.items.map(item => item.id === 'rope'
      ? {...item, perPurchase: 5, cost: {amount: 10, coin:'gp' as const}} : item) };
    expect(groupInventoryView(group([entry('rope')]), catalog).items[0]?.price).toEqual({value:2,denomination:'gp'});
  });
  it('does not substitute the mundane base price for an unpriced magic item', () => {
    const catalog = { ...compendium, items: compendium.items.map(item => item.id === 'weapon_plus' && item.kind === 'magic_item'
      ? {...item, cost:undefined, variants:item.variants.map(variant => ({...variant,cost:undefined}))} : item) };
    expect(groupInventoryView(group([entry('weapon_plus', {variantId:'plus_1',baseItemId:'longsword'})]), catalog).items[0]?.price).toBeUndefined();
  });
  it('keeps unresolved inventory rows without fabricating price or weight', () => {
    const result = groupInventoryView(group([entry('not_in_compendium')]), compendium);
    expect(result.items).toEqual([{ id: 'not_in_compendium', name: 'not in compendium', quantity: 1 }]);
  });
});
