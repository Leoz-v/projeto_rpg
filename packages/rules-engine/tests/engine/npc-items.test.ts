import { describe, expect, it } from 'vitest';
import { loadSrdCompendium, npcHealingUse, npcInventoryDefenses, npcAccessoryDefenses, type Inventory } from '../../src';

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
