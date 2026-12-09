import { describe, expect, it } from 'vitest';
import { loadSrdCompendium, npcInventorySaveEffects, creatureRollEffects, type Inventory, type InventoryEntry } from '../../src';
const compendium = loadSrdCompendium();
const lookup = (id: string) => compendium.items.find(i => i.id === id);
const entry = (itemId: string, instanceId: string, attuned = true): InventoryEntry => ({ itemId, instanceId, quantity: 1, equipped: true, attuned });
const stock: Inventory = { items: [entry('ring_of_protection', 'one'), entry('ring_of_protection', 'two'), entry('cloak_of_protection', 'three'), entry('mantle_of_spell_resistance', 'four'), entry('stone_of_good_luck', 'five', false)], currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 } };
describe('NPC equipment saving throw effects', () => {
  it('requires approval and activation, excludes conditional effects, and does not stack duplicate definitions', () => {
    expect(npcInventorySaveEffects(stock, [], lookup)).toEqual([]);
    const effects = npcInventorySaveEffects(stock, ['one', 'two', 'three', 'four', 'five'], lookup);
    expect(effects).toHaveLength(2);
    expect(creatureRollEffects(effects, { kind: 'save', ability: 'wis' }).parts.reduce((sum, part) => sum + part.value, 0)).toBe(2);
    expect(creatureRollEffects(effects, { kind: 'attack', attackKind: 'melee' }).parts).toEqual([]);
  });
});
