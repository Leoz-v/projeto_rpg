import { describe, expect, it } from 'vitest';
import { ItemSchema, loadSrdCompendium, npcArmorDefense, npcArmorDefinition, type Inventory, type InventoryEntry } from '../../src';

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
    const medium = ac(entry('half_plate_armor'), entry('shield'));
    expect(medium.breakdown.map(part => [part.kind, part.value])).toEqual([['base', 15], ['bonus', 2], ['bonus', 2]]);
    expect(medium.breakdown.reduce((total, part) => total + part.value, 0)).toBe(medium.ac);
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

it('removes shield AC when untrained and reports armor speed penalty independently of AC', () => {
  const armor = entry('plate_armor');
  const shield = entry('shield');
  const result = npcArmorDefense(creature, inventory(armor, shield), { armorId: armor.instanceId, shieldId: shield.instanceId, armorTrained: false, shieldTrained: false }, lookup);
  expect(result.ac).toBe(18);
  expect(result.untrained).toBe(true);
  expect(result.walkPenalty).toBe(10);
  expect(result.reminders.join(' ')).toContain('Escudo sem treinamento');
  expect(npcArmorDefense(creature, inventory(shield), { armorId: null, shieldId: shield.instanceId, shieldTrained: false }, lookup).untrained).toBe(false);
});

describe('NPC fixed homebrew magical armor', () => {
  const magic = (id: string, baseId: string, value: number) => ItemSchema.parse({
    id, name: id, kind: 'magic_item', category: 'armor', rarity: 'uncommon', activation: 'equipped',
    base: { kind: 'armor', ids: [baseId] }, effects: [{ type: 'flat_bonus', target: 'ac', value }],
  });
  it('derives armor and shield separately, rejecting mismatches and unsupported bonuses', () => {
    const plate = magic('homebrew_plate', 'plate_armor', 2);
    const shield = magic('homebrew_shield', 'shield', 1);
    const find = (id: string) => [plate, shield].find(i => i.id === id) ?? lookup(id);
    const a = entry(plate.id), s = entry(shield.id);
    expect(npcArmorDefense(creature, inventory(a, s), { armorId: a.instanceId, shieldId: s.instanceId }, find).ac).toBe(23);
    expect(npcArmorDefense(creature, inventory({ ...a, equipped: false }, s), { armorId: a.instanceId, shieldId: s.instanceId }, find).ac).toBe(17);
    expect(npcArmorDefinition({ ...a, baseItemId: 'chain_mail' }, plate, find)).toBeUndefined();
    expect(npcArmorDefinition({ ...s, variantId: 'plus_1' }, shield, find)).toBeUndefined();
    expect(npcArmorDefinition(a, magic(plate.id, 'plate_armor', 4), find)).toBeUndefined();
    expect(npcArmorDefinition(a, ItemSchema.parse({ ...plate, activation: 'carried' }), find)).toBeUndefined();
  });
});
