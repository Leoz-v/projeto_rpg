import { describe, expect, it } from 'vitest';
import { loadSrdCompendium, npcWeaponAttack, npcWeaponSupported, type InventoryEntry } from '../../src';

const compendium = loadSrdCompendium();
const base = compendium.creatures.find(c => c.id === 'goblin_warrior');
if (!base) throw new Error('Missing goblin');
const creature = { ...base, abilities: { ...base.abilities, str: 10, dex: 16 } };
function item(id: string) {
  const result = compendium.items.find(i => i.id === id);
  if (!result) throw new Error('Missing item ' + id);
  return result;
}
const entry = (itemId: string): InventoryEntry => ({ instanceId: 'weapon', itemId, quantity: 1, equipped: true, attuned: false });
describe('NPC melee weapon derivation', () => {
  it('uses finesse and only adds proficiency when explicitly authorized', () => {
    const weapon = item('scimitar');
    expect(npcWeaponAttack(creature, entry(weapon.id), weapon, false, false)).toMatchObject({ toHit: 3, reach: 5, damage: [{ dice: '1d6+3', type: 'slashing' }] });
    expect(npcWeaponAttack(creature, entry(weapon.id), weapon, true, false)?.toHit).toBe(5);
    expect(npcWeaponAttack({ ...creature, cr: 30 }, entry(weapon.id), weapon, true, false)?.toHit).toBe(12);
  });
  it('uses versatile dice and reach, rejects invalid instances and unsupported weapons', () => {
    const sword = item('longsword');
    expect(npcWeaponAttack(creature, entry(sword.id), sword, false, true)?.damage[0]?.dice).toBe('1d10');
    expect(npcWeaponAttack(creature, entry('glaive'), item('glaive'), false, false)?.reach).toBe(10);
    expect(npcWeaponAttack(creature, { ...entry(sword.id), equipped: false }, sword, false, false)).toBeUndefined();
    expect(npcWeaponAttack(creature, { ...entry(sword.id), quantity: 2 }, sword, false, false)).toBeUndefined();
    expect(npcWeaponSupported(item('shortbow'))).toBe(false);
    expect(npcWeaponSupported(item('weapon_plus'))).toBe(false);
    expect(npcWeaponAttack(creature, entry('glaive'), item('glaive'), false, true)).toBeUndefined();
  });
});
