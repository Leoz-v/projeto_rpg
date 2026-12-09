import { describe, expect, it } from 'vitest';
import { loadSrdCompendium, npcScrollReading, type InventoryEntry } from '../../src';
const compendium = loadSrdCompendium();
const creature = compendium.creatures.find(c => c.id === 'goblin_warrior');
if (!creature) throw new Error('Missing NPC');
const item = compendium.items.find(i => i.id === 'spell_scroll');
const spell = compendium.spells.find(s => s.id === 'fireball');
const entry: InventoryEntry = { itemId: 'spell_scroll', instanceId: 'scroll', variantId: 'level_3', spellId: 'fireball', quantity: 2, equipped: false, attuned: false };
const permission = { instanceId: 'scroll', ability: 'int' as const, maxLevel: 2 };
describe('NPC scroll eligibility', () => {
  it('requires an exact scroll and explicit permission; calculates check and caster values', () => {
    expect(npcScrollReading(creature, entry, item, spell, undefined)).toBeUndefined();
    expect(npcScrollReading(creature, { ...entry, variantId: 'level_2' }, item, spell, permission)).toBeUndefined();
    expect(npcScrollReading(creature, entry, item, spell, { ...permission, instanceId: 'other' })).toBeUndefined();
    expect(npcScrollReading(creature, entry, item, spell, permission)).toMatchObject({ ability: 'int', checkDc: 13, saveDc: 15, attackBonus: 7 });
    expect(npcScrollReading(creature, entry, item, spell, { ...permission, maxLevel: 3 })?.checkDc).toBeUndefined();
  });
});
