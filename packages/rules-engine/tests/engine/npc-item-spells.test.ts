import { describe, expect, it } from 'vitest';
import { loadSrdCompendium, npcItemCastingSupported, npcItemCastingProblems, npcItemCaster, npcItemSpellChoices, lastChargeOutcome, type InventoryEntry } from '../../src';

const compendium = loadSrdCompendium();
const creature = compendium.creatures.find(c => c.id === 'goblin_warrior');
if (!creature) throw new Error('Missing goblin');
function item(id: string) {
  const found = compendium.items.find(i => i.id === id);
  if (!found || !npcItemCastingSupported(found)) throw new Error('Missing supported casting item ' + id);
  return found;
}
const entry = (id: string): InventoryEntry => ({ itemId: id, instanceId: id, quantity: 1, equipped: true, attuned: false });
describe('NPC item spell derivation', () => {
  it('validates eligibility and cost/level options', () => {
    const wand = item('wand_of_magic_missiles');
    expect(npcItemSpellChoices(wand, 'magic_missile', 1)).toEqual([{ charges: 1, level: 1 }, { charges: 2, level: 2 }, { charges: 3, level: 3 }]);
    expect(npcItemSpellChoices(wand, 'fireball', 3)).toEqual([]);
    expect(npcItemCastingProblems(wand, { ...entry(wand.id), equipped: false })).not.toEqual([]);
    const binding = item('wand_of_binding');
    expect(npcItemCastingProblems(binding, entry(binding.id))).not.toEqual([]);
    expect(npcItemCastingProblems(binding, { ...entry(binding.id), attuned: true })).toEqual([]);
    const restricted = item('wand_of_fireballs');
    expect(npcItemCastingProblems(restricted, { ...entry(restricted.id), attuned: true }, creature)).not.toEqual([]);
    const caster = compendium.creatures.find(c => c.actions.some(a => a.kind === 'spellcasting'));
    if (!caster) throw new Error('Missing spellcasting creature');
    expect(npcItemCastingProblems(restricted, { ...entry(restricted.id), attuned: true }, caster)).toEqual([]);
    const classRestricted = compendium.items.find(i => i.id === 'staff_of_fire');
    expect(classRestricted && npcItemCastingSupported(classRestricted)).toBe(false);
  });
  it('uses fixed item spell numbers and the common last-charge outcome rule', () => {
    expect(npcItemCaster(creature, item('circlet_of_blasting')).attackBonus).toBe(5);
    expect(npcItemCaster(creature, item('wand_of_binding')).saveDc).toBe(17);
    expect(lastChargeOutcome('destroyed_on_1', 1)).toBe('destroyed');
    expect(lastChargeOutcome('destroyed_on_1', 2)).toBe('kept');
    expect(lastChargeOutcome('destroyed', 20)).toBe('destroyed');
  });
});
