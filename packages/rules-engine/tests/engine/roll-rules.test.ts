import { describe, expect, it } from 'vitest';
import { saveDamage } from '../../src/engine/attack';
import { attackedByEffects } from '../../src/engine/creature-effects';
import { rollWeaponDamage } from '../../src/engine/sheet-roll';
import type { DerivedSheet } from '../../src/engine/types';
import type { CharacterInput } from '../../src/schemas/character';
import { EffectSchema } from '../../src/schemas/effect';
import { loadSrdCompendium } from '../../src/srd';
import tieflingRogue from '../fixtures/tiefling-rogue-5.json';
import { derive } from './helpers';

/** Regras passivas na rolagem: Evasion, Elusive e Savage Attacker (docs/effects-spec.md 3.26, 3.36 e 3.37; nota 0086). */

const NO_DEFENSES = { damageReductions: [], resistances: [], vulnerabilities: [], damageImmunities: [], conditionImmunities: [] };
const fire = [{ amount: 21, type: 'fire' as const }];
const rng = (values: number[]) => ({ roll: (sides: number) => Math.min(sides, values.shift() ?? 1) });
const NOT_INCAPACITATED = { not: { hasCondition: 'incapacitated' } };
const adjustment = (effects: unknown[]) => ({ id: 'a', name: 'Teste', effects });

type Fixture = { character: Pick<CharacterInput, 'steps' | 'baseScores'>; inventory: { items: { instanceId: string; itemId: string; equipped?: boolean }[] } };
const rogue = tieflingRogue as unknown as Fixture;
const rogueSheet = (): DerivedSheet => derive({ steps: rogue.character.steps, baseScores: rogue.character.baseScores, inventory: rogue.inventory });

describe('schema', () => {
  it('validates evasion, damage_twice and attacks_against without Advantage', () => {
    expect(EffectSchema.safeParse({ type: 'evasion', ability: 'dex', when: NOT_INCAPACITATED }).success).toBe(true);
    expect(EffectSchema.safeParse({ type: 'evasion' }).success).toBe(false);
    expect(EffectSchema.safeParse({ type: 'damage_twice', oncePerTurn: true }).success).toBe(true);
    expect(EffectSchema.safeParse({ type: 'attacks_against', mode: 'no_advantage' }).success).toBe(true);
  });
});

describe('Evasion', () => {
  const roll = { damage: fire, onSuccess: 'half' as const, defenses: NO_DEFENSES };

  it('no damage on a success and half on a failure, only where the save halves the damage', () => {
    expect(saveDamage({ ...roll, evasion: true }, true, rng([])).total).toBe(0);
    expect(saveDamage({ ...roll, evasion: true }, false, rng([])).total).toBe(10);
    expect(saveDamage(roll, true, rng([])).total).toBe(10);
    expect(saveDamage(roll, false, rng([])).total).toBe(21);
    // Sem "metade no sucesso" (nada no sucesso), a Evasion não muda a falha.
    expect(saveDamage({ ...roll, onSuccess: 'none', evasion: true }, false, rng([])).total).toBe(21);
  });

  it('the sheet lists the save, and not while Incapacitated', () => {
    const effects = [adjustment([{ type: 'evasion', ability: 'dex', when: NOT_INCAPACITATED }])];
    expect(derive({ adjustments: effects }).evasion).toEqual(['dex']);
    expect(derive({ adjustments: effects, conditions: { active: [{ condition: 'stunned' }], exhaustion: 0 } }).evasion).toEqual([]);
    expect(derive({}).evasion).toEqual([]);
  });
});

describe('Elusive', () => {
  it('attacks_against no_advantage blocks Advantage, from the sheet when not Incapacitated', () => {
    const effects = [adjustment([{ type: 'attacks_against', mode: 'no_advantage', when: NOT_INCAPACITATED }])];
    const sheet = derive({ adjustments: effects });
    expect(attackedByEffects(sheet.attacksAgainst, undefined).noAdvantage).toEqual(['Teste']);
    const incapacitated = derive({ adjustments: effects, conditions: { active: [{ condition: 'incapacitated' }], exhaustion: 0 } });
    expect(incapacitated.attacksAgainst).toEqual([]);
  });
});

describe('Savage Attacker', () => {
  it('the Rogue 5 (Savage Attacker) has it on weapons, not on the Unarmed Strike', () => {
    const sheet = rogueSheet();
    const twice = sheet.attacks.find((a) => a.instanceId === 'rapier')?.damageTwice;
    expect(twice?.oncePerTurn).toBe(true);
    expect(twice?.source.name).toContain('Savage Attacker');
    expect(sheet.attacks.find((a) => a.instanceId === 'unarmed')?.damageTwice).toBeUndefined();
  });

  it('rolls the weapon dice twice and keeps the higher, without rerolling the extra damage', () => {
    const rapier = rogueSheet().attacks.find((a) => a.instanceId === 'rapier');
    if (!rapier) throw new Error('rapier');
    const once = rollWeaponDamage(rapier, {}, rng([3]));
    expect(once.twice).toBeUndefined();
    const twice = rollWeaponDamage(rapier, { twice: true }, rng([3, 7]));
    expect(twice.groups[0]?.total).toBe(7);
    expect(twice.twice).toEqual({ kept: 7, discarded: 3, discardedRolls: [{ sides: 8, value: 3 }] });
    // Um crítico rola os dados dobrados nas duas vezes.
    const critical = rollWeaponDamage(rapier, { twice: true, critical: true }, rng([8, 8, 1, 1]));
    expect(critical.twice).toEqual({ kept: 16, discarded: 2, discardedRolls: [{ sides: 8, value: 1 }, { sides: 8, value: 1 }] });
    const minimum = { ...rapier, damage: { ...rapier.damage, dieMinimum: { value: 3, source: { kind: 'rule' as const, id: 'minimum', name: 'Minimum' } } } };
    const tie = rollWeaponDamage(minimum, { twice: true }, rng([1, 2]));
    expect(tie.groups[0]?.rolls).toEqual([{ sides: 8, value: 3, rolled: 1 }]);
    expect(tie.twice).toEqual({ kept: 3, discarded: 3, discardedRolls: [{ sides: 8, value: 3, rolled: 2 }] });
  });
});

describe('SRD curation', () => {
  const srd = loadSrdCompendium();
  const effectsOf = (classId: string, featureId: string) =>
    srd.classes.find((c) => c.id === classId)?.levels.flatMap((l) => l.grants.flatMap((g) => (g.kind === 'feature' && g.feature.id === featureId ? g.feature.effects : [])));

  it('Evasion of the Monk and the Rogue, Elusive of the Rogue, and the Assassin trait', () => {
    const evasion = [{ type: 'evasion', ability: 'dex', when: NOT_INCAPACITATED }];
    expect(effectsOf('monk', 'evasion')).toEqual(evasion);
    expect(effectsOf('rogue', 'evasion')).toEqual(evasion);
    expect(effectsOf('rogue', 'elusive')).toEqual([{ type: 'attacks_against', mode: 'no_advantage', when: NOT_INCAPACITATED }]);
    const assassin = srd.creatures.find((c) => c.id === 'assassin');
    expect(assassin?.traits.find((t) => t.id === 'evasion')?.effects).toEqual([{ type: 'evasion', ability: 'dex' }]);
  });
});
