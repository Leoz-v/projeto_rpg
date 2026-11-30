import { describe, expect, it } from 'vitest';
import {
  absorbedHealing,
  aurasOf,
  contactDamageOf,
  creatureTraits,
  type DamagePart,
  damageTakenEffects,
  monsterTurnStartHeal,
  noHealingTrait,
  suppressedHealing,
  turnStartRolls,
  zeroHpSaveOf,
} from '../../src/engine';
import { EffectSchema } from '../../src/schemas';
import { loadSrdCompendium } from '../../src/srd';

/** Traços de monstro que reagem ao dano e ao turno (nota 0094). */

const compendium = loadSrdCompendium();
const traitsOf = (id: string) => {
  const creature = compendium.creatures.find((c) => c.id === id);
  if (!creature) throw new Error(id);
  return creatureTraits(creature);
};
const part = (type: DamagePart['type'], amount: number, incoming = amount): DamagePart => ({ type, amount, resisted: incoming !== amount, vulnerable: false, incoming });

describe('monster traits on damage and turns', () => {
  it('absorption heals by the damage before the immunity, only of its type', () => {
    expect(absorbedHealing(traitsOf('flesh_golem'), [part('lightning', 0, 9), part('slashing', 4)])).toEqual([{ name: 'Lightning Absorption', amount: 9 }]);
    expect(absorbedHealing(traitsOf('flesh_golem'), [part('fire', 5)])).toEqual([]);
    // Sem `incoming` (propostas antigas), o valor depois das defesas.
    expect(absorbedHealing(traitsOf('iron_golem'), [{ type: 'fire', amount: 3, resisted: false, vulnerable: false }])).toEqual([{ name: 'Fire Absorption', amount: 3 }]);
  });

  it('Undead Fortitude: DC 5 plus the damage, not against Radiant nor a Critical Hit', () => {
    const zombie = traitsOf('zombie');
    expect(zeroHpSaveOf(zombie, { parts: [part('slashing', 7)], critical: false, damage: 7 })).toEqual({ name: 'Undead Fortitude', ability: 'con', dc: 12 });
    expect(zeroHpSaveOf(zombie, { parts: [part('slashing', 4), part('radiant', 3)], critical: false, damage: 7 })).toMatchObject({ blocked: 'Undead Fortitude não vale: dano Radiante' });
    expect(zeroHpSaveOf(zombie, { parts: [part('slashing', 7)], critical: true, damage: 7 })).toMatchObject({ blocked: 'Undead Fortitude não vale: Acerto Crítico' });
    expect(zeroHpSaveOf(traitsOf('goblin_warrior'), { parts: [part('slashing', 7)], critical: false, damage: 7 })).toBeUndefined();
  });

  it('Aversion to Fire and the suppressed Regeneration need damage of the type after the defenses', () => {
    const aversion = damageTakenEffects(traitsOf('flesh_golem'), [part('fire', 6)]);
    expect(aversion.map((a) => a.name)).toEqual(['Aversion to Fire']);
    expect(aversion[0]?.effects[0]).toEqual({ type: 'disadvantage', target: 'attack.all' });
    expect(damageTakenEffects(traitsOf('flesh_golem'), [part('fire', 0, 6)])).toEqual([]);
    expect(suppressedHealing(traitsOf('troll'), [part('acid', 2)])).toEqual(['Regeneration']);
    expect(suppressedHealing(traitsOf('oni'), [part('acid', 2)])).toEqual([]);
  });

  it('Regeneration: from 0 HP only with fromZero, not while suppressed', () => {
    expect(monsterTurnStartHeal(traitsOf('troll'), { max: 94, damage: 94, temp: 0 }, () => false)).toEqual([{ name: 'Regeneration', amount: 15 }]);
    expect(monsterTurnStartHeal(traitsOf('troll'), { max: 94, damage: 10, temp: 0 }, () => true)).toEqual([]);
    expect(monsterTurnStartHeal(traitsOf('oni'), { max: 119, damage: 119, temp: 0 }, () => false)).toEqual([]);
    expect(monsterTurnStartHeal(traitsOf('oni'), { max: 119, damage: 50, temp: 0 }, () => false)).toEqual([{ name: 'Regeneration', amount: 10 }]);
  });

  it('Swarm, Corrosive Form, Barbed Hide and Berserk', () => {
    expect(noHealingTrait(traitsOf('swarm_of_rats'))).toBe('Swarm');
    expect(noHealingTrait(traitsOf('troll'))).toBeUndefined();
    expect(contactDamageOf(traitsOf('black_pudding'), 'melee_hit')).toEqual([{ name: 'Corrosive Form', dice: '1d8', damageType: 'acid' }]);
    expect(contactDamageOf(traitsOf('gray_ooze'), 'melee_hit')).toEqual([]);
    expect(contactDamageOf(traitsOf('gray_ooze'), 'hit')).toHaveLength(1);
    expect(contactDamageOf(traitsOf('barbed_devil'), 'grapple_turn_start')).toEqual([{ name: 'Barbed Hide', dice: '1d10', damageType: 'piercing' }]);
    const base = { shield: false, conditions: new Set<never>() };
    expect(turnStartRolls(traitsOf('clay_golem'), { ...base, bloodied: true })).toMatchObject([{ effect: { name: 'Berserk', dice: '1d6', min: 6 }, holds: true }]);
    expect(turnStartRolls(traitsOf('clay_golem'), base)[0]?.holds).toBeUndefined();
  });

  it('the schema: contact damage needs dice and type together, or a note', () => {
    expect(EffectSchema.safeParse({ type: 'contact_damage', on: 'hit', dice: '1d8' }).success).toBe(false);
    expect(EffectSchema.safeParse({ type: 'contact_damage', on: 'hit' }).success).toBe(false);
    expect(EffectSchema.safeParse({ type: 'contact_damage', on: 'hit', note: 'Arma corroída' }).success).toBe(true);
    expect(EffectSchema.safeParse({ type: 'on_damage', damageTypes: ['fire'], effects: [{ type: 'grant_spell', spellId: 'x' }] }).success).toBe(false);
  });

  it('auras (note 0100): the damage at the end of the owner turn and the save at the start of the turn inside', () => {
    expect(aurasOf(traitsOf('balor'), 'owner_turn_end')).toMatchObject([{ name: 'Fire Aura', aura: { radius: 5, damage: [{ dice: '3d8', type: 'fire' }] } }]);
    expect(aurasOf(traitsOf('balor'), 'turn_start')).toEqual([]);
    expect(aurasOf(traitsOf('pit_fiend'), 'turn_start')).toMatchObject([{ aura: { radius: 20, save: { ability: 'wis', dc: 21 }, conditions: ['frightened'], immuneOnSuccess: true, enemiesOnly: true } }]);
    expect(EffectSchema.safeParse({ type: 'aura', radius: 5, on: 'turn_start' }).success).toBe(false);
    expect(EffectSchema.safeParse({ type: 'aura', radius: 5, on: 'owner_turn_end', damage: [{ dice: '1d6', type: 'fire' }], conditions: ['poisoned'] }).success).toBe(false);
  });
});
