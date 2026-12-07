import { describe, expect, it } from 'vitest';
import {
  attackedByEffects,
  creatureAc,
  creatureAttacksAgainst,
  creatureD20,
  creatureReminders,
  creatureTraitAttacksAgainst,
  creatureTraitRoll,
  creatureTraits,
  deriveSheet,
  evaluatePredicate,
  hasUnsupportedCreatureEffect,
  type NamedEffects,
  resolveAttack,
  rollD20,
  withEffectDefenses,
} from '../../src/engine';
import fixtureJson from '../fixtures/elf-wizard-7.json';
import { loadSrdCompendium } from '../../src/srd';
import { CharacterSchema, type Effect, InventorySchema } from '../../src/schemas';

const compendium = loadSrdCompendium();

const named = (name: string, ...effects: Effect[]): NamedEffects => ({ name, effects });
const NONE = { conditions: new Set<never>(), exhaustion: 0 };
const spell = (id: string) => compendium.spells.find((s) => s.id === id)?.resolution[0];
const saveEffects = (id: string): Effect[] => {
  const part = spell(id);
  return part?.kind === 'save' ? part.onFailEffects : [];
};

describe('spell effects on a creature', () => {
  it('Bane subtracts 1d4 from attacks and saves, not from initiative', () => {
    const bane = [named('Bane (Morg)', ...saveEffects('bane'))];
    const save = creatureD20({ label: 'Salvaguarda', modifier: 2 }, NONE, { kind: 'save', ability: 'wis' }, {}, bane);
    const rolls = [10, 3];
    const result = rollD20(save.input, { roll: () => rolls.shift() ?? 1 });
    expect(result.total).toBe(9);
    expect(creatureD20({ label: 'Ataque', modifier: 4 }, NONE, { kind: 'attack', attackKind: 'melee' }, {}, bane).input.bonusDice).toHaveLength(1);
    expect(creatureD20({ label: 'Iniciativa', modifier: 2 }, NONE, { kind: 'initiative' }, {}, bane).input.bonusDice).toBeUndefined();
  });

  it('Slow: -2 to AC and to Dexterity saves only, with a reminder (the repeated save is the Host; note 0144)', () => {
    const slow = [named('Slow (Morg)', ...saveEffects('slow'))];
    expect(creatureAc(15, slow)).toBe(13);
    expect(creatureD20({ label: 'Salvaguarda', modifier: 2 }, NONE, { kind: 'save', ability: 'dex' }, {}, slow).input.modifier).toBe(0);
    expect(creatureD20({ label: 'Salvaguarda', modifier: 2 }, NONE, { kind: 'save', ability: 'con' }, {}, slow).input.modifier).toBe(2);
    expect(creatureReminders(slow, 'turn_start')).toHaveLength(1);
    expect(creatureReminders(slow, 'turn_end')).toHaveLength(0);
  });

  it('minimum AC is applied after the bonuses and never lowers the AC', () => {
    const bark = named('Barkskin', { type: 'minimum_ac', value: 17 });
    const shield = named('Shield of Faith', { type: 'flat_bonus', target: 'ac', value: 2 });
    expect(creatureAc(13, [bark, shield])).toBe(17);
    expect(creatureAc(18, [bark])).toBe(18);
    expect(creatureAc(13, [])).toBe(13);
  });

  it('adds defenses without duplicating the ones in the block', () => {
    const base = { damageReductions: [], resistances: [], vulnerabilities: [], damageImmunities: [], conditionImmunities: [] };
    const out = withEffectDefenses(base, [named('Stoneskin', { type: 'resistance', damageType: 'slashing' }, { type: 'immunity', condition: 'frightened' }), named('X', { type: 'resistance', damageType: 'slashing' })]);
    expect(out.resistances).toHaveLength(1);
    expect(out.conditionImmunities).toHaveLength(1);
    expect(base.resistances).toEqual([]);
  });

  it('conditional and unknown effects are left to the GM', () => {
    expect(hasUnsupportedCreatureEffect([{ type: 'extra_damage', dice: '2d6', scope: 'weapon' }])).toBe(true);
    // Enlarge/Reduce (nota 0143): o dano extra nas ações de ataque e o tamanho do token.
    expect(hasUnsupportedCreatureEffect([{ type: 'extra_damage', dice: '1d4' }, { type: 'size_change', steps: 1 }])).toBe(false);
    const conditional: Effect = { type: 'advantage', target: 'save.all', when: { against: { condition: 'poisoned' } } };
    expect(hasUnsupportedCreatureEffect([conditional])).toBe(true);
    expect(creatureD20({ label: 'Salvaguarda', modifier: 0 }, NONE, { kind: 'save', ability: 'con' }, {}, [named('P', conditional)]).input.mode).toBe('normal');
    expect(hasUnsupportedCreatureEffect(saveEffects('bane'))).toBe(false);
  });
});

describe('attacks against the target', () => {
  it('Faerie Fire gives Advantage, with the caveat as a reminder', () => {
    const out = attackedByEffects(creatureAttacksAgainst([named('Faerie Fire (Morg)', ...saveEffects('faerie_fire'))]), undefined);
    expect(out).toEqual({ advantage: ['Faerie Fire (Morg)'], disadvantage: [], noAdvantage: [], miss: [], reminders: ['Faerie Fire (Morg): se o atacante puder ver o alvo'] });
  });

  it('Protection from Evil and Good depends on the attacker type', () => {
    const part = spell('protection_from_evil_and_good');
    const list = creatureAttacksAgainst([named('Protection', ...(part?.kind === 'buff' ? part.effects : []))]);
    expect(attackedByEffects(list, 'fiend').disadvantage).toEqual(['Protection']);
    expect(attackedByEffects(list, 'humanoid')).toEqual({ advantage: [], disadvantage: [], noAdvantage: [], miss: [], reminders: [] });
    expect(attackedByEffects(list, undefined).reminders).toHaveLength(1);
  });

  it('the sheet carries attacks_against and the minimum AC', () => {
    const fixture = fixtureJson as { character: unknown };
    const sheet = deriveSheet({
      character: CharacterSchema.parse(fixture.character),
      inventory: InventorySchema.parse({}),
      adjustments: [{ id: 'bark', name: 'Barkskin', effects: [{ type: 'minimum_ac', value: 17 }, { type: 'attacks_against', mode: 'disadvantage' }] }],
      compendium,
    });
    expect(sheet.ac.total).toBe(17);
    expect(sheet.attacksAgainst).toMatchObject([{ mode: 'disadvantage' }]);
  });
});

/** Traços do bloco nas rolagens (nota 0093). */
describe('monster traits', () => {
  const traitsOf = (id: string) => {
    const creature = compendium.creatures.find((c) => c.id === id);
    if (!creature) throw new Error(id);
    return creatureTraits(creature);
  };
  const base = { shield: false, conditions: new Set<never>() };

  it('evaluates the new predicates, unknown without the context', () => {
    expect(evaluatePredicate({ bloodied: true }, { ...base, bloodied: true })).toBe(true);
    expect(evaluatePredicate({ bloodied: true }, base)).toBeUndefined();
    expect(evaluatePredicate({ targetInjured: true }, { ...base, roll: { target: { injured: false } } })).toBe(false);
    expect(evaluatePredicate({ allyNearTarget: true }, { ...base, roll: {} })).toBeUndefined();
    expect(evaluatePredicate({ attackRange: 'ranged' }, { ...base, roll: { attack: { kind: 'spell', properties: [], range: 'ranged' } } })).toBe(true);
  });

  it('Pack Tactics gives Advantage with an ally near the target, a reminder when unknown', () => {
    const wolf = traitsOf('wolf');
    const roll = { kind: 'attack', attackKind: 'melee' } as const;
    expect(creatureTraitRoll(wolf, roll, { ...base, roll: { target: { allyNear: true } } }).advantage.map((s) => s.name)).toEqual(['Pack Tactics']);
    expect(creatureTraitRoll(wolf, roll, { ...base, roll: { target: { allyNear: false } } }).advantage).toEqual([]);
    expect(creatureTraitRoll(wolf, roll, { ...base, roll: {} }).reminders).toEqual(['Vantagem possível: Pack Tactics']);
    // Não pesa nas salvaguardas.
    expect(creatureTraitRoll(wolf, { kind: 'save', ability: 'dex' }, base)).toEqual({ advantage: [], disadvantage: [], rules: [], reminders: [] });
  });

  it('Magic Resistance in a save against a spell; the sunlight stays as a reminder', () => {
    const save = creatureD20({ label: 'Salvaguarda', modifier: 0 }, NONE, { kind: 'save', ability: 'dex' }, {}, [], creatureTraitRoll(traitsOf('balor'), { kind: 'save', ability: 'dex' }, { ...base, roll: { against: { source: 'spell' } } }));
    expect(save.input.mode).toBe('advantage');
    const drider = creatureTraitRoll(traitsOf('drider'), { kind: 'attack', attackKind: 'melee' }, { ...base, roll: {} });
    expect(drider).toMatchObject({ disadvantage: [], reminders: ['Desvantagem possível: Sunlight Sensitivity (Na luz do sol)'] });
  });

  it('Greater Magic Resistance succeeds on saves against magic and spell attacks miss it', () => {
    const rakshasa = traitsOf('rakshasa');
    const save = creatureD20({ label: 'Salvaguarda', modifier: 0 }, NONE, { kind: 'save', ability: 'wis' }, {}, [], creatureTraitRoll(rakshasa, { kind: 'save', ability: 'wis' }, { ...base, roll: { against: { source: 'magic' } } }));
    expect(rollD20({ ...save.input, dc: 30 }, { roll: () => 1 }).success).toBe(true);
    const spellAttack = creatureTraitAttacksAgainst(rakshasa, { ...base, roll: { attack: { kind: 'spell', properties: [], range: 'ranged' } } });
    expect(attackedByEffects(spellAttack.list, undefined).miss).toEqual(['Greater Magic Resistance']);
    expect(creatureTraitAttacksAgainst(rakshasa, { ...base, roll: { attack: { kind: 'melee', properties: [], range: 'melee' } } }).list).toEqual([]);
    const result = resolveAttack({ d20: { modifier: 10, mode: 'normal' }, targetAc: 5, rollDamage: () => ({ groups: [], bonus: 0 }), defenses: { damageReductions: [], resistances: [], vulnerabilities: [], damageImmunities: [], conditionImmunities: [] }, autoMiss: true }, { roll: () => 20 });
    expect(result).toMatchObject({ hit: false, critical: false });
  });
});
