import { describe, expect, it } from 'vitest';
import { ItemSchema, weaponReach, loadSrdCompendium, npcWeaponAttack, npcWeaponDefinition, npcWeaponSupported, type InventoryEntry } from '../../src';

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
  it('replaces property-derived melee reach without changing ranged distances', () => {
    const glaive = item('glaive');
    const custom = ItemSchema.parse({ ...glaive, reach: 15 });
    if (custom.kind !== 'weapon') throw new Error('missing weapon');
    expect(weaponReach(custom)).toBe(15);
    expect(npcWeaponAttack(creature, entry(custom.id), custom, false, false)?.reach).toBe(15);
    const dagger = ItemSchema.parse({ ...item('dagger'), reach: 10 });
    expect(npcWeaponAttack(creature, entry(dagger.id), dagger, false, false)?.reach).toBe(10);
    expect(npcWeaponAttack(creature, entry(dagger.id), dagger, false, false, 'ranged')).toMatchObject({ range: 20, longRange: 60 });
    for (const reach of [0, 7, 505]) expect(ItemSchema.safeParse({ ...glaive, reach }).success).toBe(false);
    expect(ItemSchema.safeParse({ ...item('shortbow'), reach: 10 }).success).toBe(false);
  });
  it('uses versatile dice and reach, rejects invalid instances and unsupported weapons', () => {
    const sword = item('longsword');
    expect(npcWeaponAttack(creature, entry(sword.id), sword, false, true)?.damage[0]?.dice).toBe('1d10');
    expect(npcWeaponAttack(creature, entry('glaive'), item('glaive'), false, false)?.reach).toBe(10);
    expect(npcWeaponAttack(creature, { ...entry(sword.id), equipped: false }, sword, false, false)).toBeUndefined();
    expect(npcWeaponAttack(creature, { ...entry(sword.id), quantity: 2 }, sword, false, false)).toBeUndefined();
    expect(npcWeaponSupported(item('shortbow'))).toBe(true);
    expect(npcWeaponSupported(item('weapon_plus'))).toBe(false);
    expect(npcWeaponAttack(creature, entry('glaive'), item('glaive'), false, true)).toBeUndefined();
  });
});


describe('NPC ranged weapon derivation', () => {
  it('derives a native homebrew ranged weapon exactly as an SRD weapon', () => {
    const bow = item('shortbow');
    if (bow.kind !== 'weapon') throw new Error('missing bow');
    const custom = { ...bow, id: 'homebrew_bow', name: 'Custom bow', damage: { ...bow.damage, dice: '1d8' } };
    expect(npcWeaponAttack(creature, entry(custom.id), custom, true, false)).toMatchObject({
      attackKind: 'ranged', toHit: 5, range: 80, longRange: 320, damage: [{ dice: '1d8+3', type: 'piercing' }],
    });
  });
  it('uses Dexterity for bows, Strength for thrown melee weapons, and Finesse for daggers', () => {
    expect(npcWeaponAttack(creature, entry('shortbow'), item('shortbow'), true, false)).toMatchObject({
      attackKind: 'ranged', toHit: 5, range: 80, longRange: 320, damage: [{ dice: '1d6+3', type: 'piercing' }],
    });
    expect(npcWeaponAttack(creature, entry('javelin'), item('javelin'), false, false, 'ranged')).toMatchObject({ attackKind: 'ranged', toHit: 0, range: 30, longRange: 120, damage: [{ dice: '1d6', type: 'piercing' }] });
    expect(npcWeaponAttack(creature, entry('dagger'), item('dagger'), false, false, 'ranged')).toMatchObject({ attackKind: 'ranged', toHit: 3, range: 20, longRange: 60 });
    expect(npcWeaponAttack(creature, entry('shortbow'), item('shortbow'), false, false, 'melee')).toBeUndefined();
    expect(npcWeaponAttack(creature, entry('longsword'), item('longsword'), false, false, 'ranged')).toBeUndefined();
    expect(npcWeaponAttack(creature, entry('spear'), item('spear'), false, true, 'ranged')).toBeUndefined();
  });
});


describe('NPC magical weapons', () => {
  const lookup = (id: string) => compendium.items.find(i => i.id === id);
  it('uses validated base and variant, with enhancement bonuses only on the chosen weapon', () => {
    const magic = item('weapon_plus');
    const ref = { ...entry(magic.id), baseItemId: 'scimitar', variantId: 'plus_2' };
    expect(npcWeaponAttack(creature, ref, magic, true, false, 'melee', lookup)).toMatchObject({
      name: 'Weapon, +2 (Scimitar)', toHit: 7, damage: [{ dice: '1d6+5', type: 'slashing' }],
    });
    expect(npcWeaponAttack(creature, { ...ref, baseItemId: 'shortbow' }, magic, true, false, 'ranged', lookup)).toMatchObject({ toHit: 7, range: 80, longRange: 320 });
    expect(npcWeaponDefinition({ ...ref, baseItemId: 'rope' }, magic, lookup)).toBeUndefined();
    expect(npcWeaponDefinition({ ...ref, variantId: 'wrong' }, magic, lookup)).toBeUndefined();
    expect(npcWeaponAttack(creature, { ...ref, equipped: false }, magic, true, false, 'melee', lookup)).toBeUndefined();
  });
  it('adds independent damage groups, requires attunement and rejects special unsupported weapons', () => {
    const vicious = item('vicious_weapon');
    expect(npcWeaponAttack(creature, { ...entry(vicious.id), baseItemId: 'scimitar' }, vicious, false, false, 'melee', lookup)?.damage).toEqual([{ dice: '1d6+3', type: 'slashing' }, { dice: '2d6', type: 'slashing' }]);
    const frost = item('frost_brand');
    const ref = { ...entry(frost.id), baseItemId: 'scimitar' };
    expect(npcWeaponAttack(creature, ref, frost, false, false, 'melee', lookup)).toBeUndefined();
    expect(npcWeaponAttack(creature, { ...ref, attuned: true }, frost, false, false, 'melee', lookup)?.damage).toEqual([{ dice: '1d6+3', type: 'slashing' }, { dice: '1d6', type: 'cold' }]);
    expect(npcWeaponDefinition(ref, frost, lookup)?.manual).toBe(true);
    expect(npcWeaponDefinition({ ...entry('energy_bow'), baseItemId: 'shortbow' }, item('energy_bow'), lookup)).toBeUndefined();
  });
});

describe('NPC fixed homebrew magic weapons', () => {
  const item = ItemSchema.parse({ id: 'homebrew_bow', name: 'Custom bow', kind: 'magic_item', category: 'weapon',
    rarity: 'uncommon', activation: 'equipped', base: { kind: 'weapon', ids: ['shortbow'] },
    effects: [{ type: 'flat_bonus', target: 'attack.weapon', value: 2 }, { type: 'flat_bonus', target: 'damage.weapon', value: 2 }] });
  const lookup = (id: string) => compendium.items.find(i => i.id === id);
  it('uses the same bounded bonuses and fixed base as publication', () => {
    const ref = entry(item.id);
    expect(npcWeaponAttack(creature, ref, item, true, false, 'ranged', lookup)).toMatchObject({
      toHit: 7, range: 80, longRange: 320, damage: [{ dice: '1d6+5', type: 'piercing' }],
    });
    expect(npcWeaponDefinition({ ...ref, baseItemId: 'longbow' }, item, lookup)).toBeUndefined();
    expect(npcWeaponDefinition({ ...ref, variantId: 'plus_3' }, item, lookup)).toBeUndefined();
    expect(npcWeaponAttack(creature, { ...ref, equipped: false }, item, true, false, 'ranged', lookup)).toBeUndefined();
    expect(npcWeaponDefinition(ref, ItemSchema.parse({ ...item, effects: [{ type: 'flat_bonus', target: 'attack.weapon', value: 99 }] }), lookup)).toBeUndefined();
    expect(npcWeaponDefinition(ref, ItemSchema.parse({ ...item, activation: 'carried' }), lookup)).toBeUndefined();
  });
});
