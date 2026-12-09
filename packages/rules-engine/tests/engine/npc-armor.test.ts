import { describe, expect, it } from 'vitest';
import { loadSrdCompendium, npcArmorDefense, npcArmorDefinition, type Inventory, type InventoryEntry } from '../../src';

const compendium = loadSrdCompendium();
const base = compendium.creatures.find(c => c.id === 'goblin_warrior');
if (!base) throw new Error('Missing creature');
const creature = { ...base, abilities: { ...base.abilities, dex: 18, str: 10 } };
const lookup = (id: string) => compendium.items.find(i => i.id === id);
const entry = (itemId: string, fields: Partial<InventoryEntry> = {}): InventoryEntry => ({ itemId, instanceId: itemId, quantity: 1, equipped: true, attuned: false, ...fields });
const inventory = (...items: InventoryEntry[]): Inventory => ({ items, currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 } });
const ac = (armor: InventoryEntry | null, shield: InventoryEntry | null = null, actor = creature) => npcArmorDefense(actor, inventory(...[armor, shield].filter((e): e is InventoryEntry => e !== null)), { armorId: armor?.instanceId ?? null, shieldId: shield?.instanceId ?? null }, lookup);
describe('NPC armor replacement', () => {
  it('uses one formula, caps medium armor Dexterity, includes negative modifiers and ignores Dexterity for heavy armor', () => {
    expect(ac(null).ac).toBe(14);
    expect(ac(entry('leather_armor')).ac).toBe(15);
    expect(ac(entry('half_plate_armor'), entry('shield')).ac).toBe(19);
    expect(ac(entry('plate_armor'), entry('shield')).ac).toBe(20);
    expect(ac(entry('chain_shirt'), null, { ...creature, abilities: { ...creature.abilities, dex: 8 } }).ac).toBe(12);
    expect(ac(entry('plate_armor')).reminders.join(' ')).toContain('Força insuficiente');
  });
  it('supports magic enhancement and resistance only for active matching slots', () => {
    const armor = entry('armor_plus', { baseItemId: 'plate_armor', variantId: 'plus_2' });
    const shield = entry('shield_plus', { variantId: 'plus_1' });
    expect(ac(armor, shield).ac).toBe(23);
    expect(ac({ ...armor, equipped: false }, shield).ac).toBe(17);
    const resistant = entry('armor_of_resistance', { baseItemId: 'chain_shirt', variantId: 'fire', attuned: true });
    expect(ac(resistant).effects[0]?.effects).toMatchObject([{ type: 'resistance', damageType: 'fire' }]);
    expect(ac({ ...resistant, attuned: false }).effects).toEqual([]);
    expect(ac(shield, armor).ac).toBe(14);
    const invalid = lookup('armor_plus');
    if (!invalid) throw new Error('Missing magic armor');
    expect(npcArmorDefinition({ ...armor, baseItemId: 'shield' }, invalid, lookup)).toBeUndefined();
  });
});
