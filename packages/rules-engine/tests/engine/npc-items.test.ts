import { describe, expect, it } from 'vitest';
import { ItemSchema, creatureRollEffects, npcAccessoryPassiveEffects, npcInventoryPassiveEffects, loadSrdCompendium, npcHealingUse, npcInventoryDefenses, npcAccessoryDefenses, type Inventory } from '../../src';

const compendium = loadSrdCompendium();
const lookup = (id: string) => compendium.items.find(item => item.id === id);
const item = (id: string) => {
  const result = lookup(id);
  if (!result) throw new Error('Missing item: ' + id);
  return result;
};
describe('NPC item subset', () => {
  it('supports healing variants and excludes unsupported ordinary equipment', () => {
    expect(npcHealingUse(item('potion_of_healing'), 'healing')).toMatchObject({ kind: 'heal', dice: '2d4+2' });
    expect(npcHealingUse(item('potion_of_healing'))).toBeUndefined();
    expect(npcHealingUse(item('rope'))).toBeUndefined();
    expect(npcAccessoryDefenses(item('weapon_plus'), 'plus_1')).toEqual([]);
    expect(npcAccessoryDefenses(item('ring_of_protection'))).toEqual([{ type: 'flat_bonus', target: 'ac', value: 1 }]);
  });
  it('requires approval and activation and does not stack duplicate copies', () => {
    const inventory: Inventory = { currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }, items: [
      { itemId: 'ring_of_protection', instanceId: 'one', quantity: 1, equipped: true, attuned: true },
      { itemId: 'ring_of_protection', instanceId: 'two', quantity: 1, equipped: true, attuned: true },
      { itemId: 'cloak_of_protection', instanceId: 'three', quantity: 1, equipped: false, attuned: false },
    ] };
    expect(npcInventoryDefenses(inventory, [], lookup)).toEqual([]);
    expect(npcInventoryDefenses(inventory, ['one', 'two', 'three'], lookup)).toHaveLength(1);
    expect(npcInventoryDefenses(inventory, ['three'], lookup)).toEqual([]);
  });
});

describe('NPC homebrew passive initiative and condition immunity', () => {
  const charm = ItemSchema.parse({ id: 'homebrew_charm', name: 'Charm', kind: 'magic_item', category: 'wondrous',
    rarity: 'uncommon', activation: 'equipped', effects: [{ type: 'flat_bonus', target: 'initiative', value: 2 },
      { type: 'immunity', condition: 'poisoned' }, { type: 'flat_bonus', target: 'ac', value: 1 }] });
  const find = (id: string) => id === charm.id ? charm : lookup(id);
  const inventory: Inventory = { currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }, items: [
    { itemId: charm.id, instanceId: 'one', quantity: 1, equipped: true, attuned: false },
    { itemId: charm.id, instanceId: 'two', quantity: 1, equipped: true, attuned: false },
  ] };
  it('requires a separate approval and does not stack or leak AC into the new channel', () => {
    expect(npcInventoryPassiveEffects(inventory, [], find)).toEqual([]);
    const effects = npcInventoryPassiveEffects(inventory, ['one', 'two'], find);
    expect(effects).toHaveLength(1);
    expect(effects[0]?.effects).toEqual([{ type: 'flat_bonus', target: 'initiative', value: 2 }, { type: 'immunity', condition: 'poisoned' }]);
    expect(creatureRollEffects(effects, { kind: 'initiative' }).parts.map(part => part.value)).toEqual([2]);
    expect(creatureRollEffects(effects, { kind: 'check', ability: 'dex' }).parts).toEqual([]);
    expect(npcInventoryPassiveEffects({ ...inventory, items: inventory.items.map(e => ({ ...e, equipped: false })) }, ['one', 'two'], find)).toEqual([]);
    expect(npcAccessoryPassiveEffects(charm, 'other')).toEqual([]);
    expect(npcAccessoryPassiveEffects(ItemSchema.parse({ ...charm, effects: [{ type: 'flat_bonus', target: 'initiative', value: 99 }] }))).toEqual([]);
    expect(npcAccessoryPassiveEffects(ItemSchema.parse({ ...charm, id: 'srd_unapproved' }))).toEqual([]);
  });
});
