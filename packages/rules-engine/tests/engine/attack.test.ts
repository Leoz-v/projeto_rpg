import { monsterSaveBreakdown, monsterSkillBreakdown } from '../../src/engine/math';
import { describe, expect, it } from 'vitest';
import { creatureDefenses, creatureSaveBonus, creatureSaveContributions, criticalDice, resolveAttack, resolveSave, rollActionDamage } from '../../src/engine/attack';
import { damageNotes } from '../../src/engine/damage';
import type { Rng } from '../../src/engine/dice';
import { loadSrdCompendium } from '../../src/srd';

const compendium = loadSrdCompendium();
const creature = (id: string) => {
  const c = compendium.creatures.find((x) => x.id === id);
  if (!c) throw new Error(id);
  return c;
};
const fixed = (values: number[]): Rng => {
  let i = 0;
  return { roll: () => values[i++ % values.length] ?? 1 };
};
const NONE = { damageReductions: [], resistances: [], vulnerabilities: [], damageImmunities: [], conditionImmunities: [] };

describe('monster defenses and damage', () => {
  it('reads resistances, vulnerabilities and immunities from the stat block', () => {
    const { defenses } = creatureDefenses(creature('skeleton'));
    expect(defenses.vulnerabilities.map((v) => v.damageType)).toEqual(['bludgeoning']);
    expect(defenses.damageImmunities.map((v) => v.damageType)).toEqual(['poison']);
    expect(defenses.conditionImmunities.map((c) => c.condition)).toEqual(['exhaustion', 'poisoned']);
  });

  it('doubles only the dice on a critical hit', () => {
    expect(criticalDice('1d6+2')).toBe('2d6+2');
    expect(criticalDice('2d8+1d4-1')).toBe('4d8+2d4-1');
    const [scimitar] = creature('goblin_warrior').actions.filter((a) => a.kind === 'attack');
    const groups = rollActionDamage(scimitar?.kind === 'attack' ? scimitar.damage : [], true, fixed([3, 4]));
    expect(groups).toEqual([{ dice: '2d6+2', type: 'slashing', rolls: [{ sides: 6, value: 3 }, { sides: 6, value: 4 }], total: 9 }]);
  });
});

describe('attack against a target', () => {
  const damage = (critical: boolean) => ({ groups: [{ dice: critical ? '2d8' : '1d8', type: 'bludgeoning' as const, rolls: [], total: critical ? 10 : 5 }], bonus: 3 });

  it('hits on AC or more and applies the target defenses', () => {
    const { defenses } = creatureDefenses(creature('skeleton'));
    const result = resolveAttack({ d20: { modifier: 5, mode: 'normal' }, targetAc: 14, rollDamage: damage, defenses }, fixed([9]));
    expect(result).toMatchObject({ hit: true, critical: false });
    // 5 + 3 de concussão, vulnerável: 16.
    expect(result.damage?.applied.total).toBe(16);
    expect(damageNotes(result.damage?.applied ?? { total: 0, instances: [] })).toEqual(['Vulnerabilidade a Concussão: 8 → 16 (Skeleton)']);
  });

  it('misses below AC and on a natural 1; a natural 20 always hits as a critical', () => {
    expect(resolveAttack({ d20: { modifier: 5, mode: 'normal' }, targetAc: 14, rollDamage: damage, defenses: NONE }, fixed([8])).hit).toBe(false);
    expect(resolveAttack({ d20: { modifier: 30, mode: 'normal' }, targetAc: 14, rollDamage: damage, defenses: NONE }, fixed([1])).hit).toBe(false);
    const crit = resolveAttack({ d20: { modifier: -5, mode: 'normal' }, targetAc: 30, rollDamage: damage, defenses: NONE }, fixed([20]));
    expect(crit).toMatchObject({ hit: true, critical: true });
    expect(crit.damage?.applied.total).toBe(13);
  });
});

describe('half damage on a miss (Acid Arrow)', () => {
  const acid = (critical: boolean) => ({ groups: [{ dice: critical ? '8d4' : '4d4', type: 'acid' as const, rolls: [], total: 11 }], bonus: 0 });

  it('a miss still deals half the damage, rounded down and without a critical', () => {
    const miss = resolveAttack({ d20: { modifier: 5, mode: 'normal' }, targetAc: 20, rollDamage: acid, defenses: NONE, onMiss: 'half' }, fixed([2]));
    expect(miss).toMatchObject({ hit: false, critical: false });
    expect(miss.damage?.groups[0]?.dice).toBe('4d4');
    expect(miss.damage?.applied.total).toBe(5);
  });

  it('a hit deals the full damage', () => {
    expect(resolveAttack({ d20: { modifier: 5, mode: 'normal' }, targetAc: 10, rollDamage: acid, defenses: NONE, onMiss: 'half' }, fixed([9])).damage?.applied.total).toBe(11);
  });
});

describe('declared NPC skill training', () => {
  it('calculates the selected ability and half proficiency, preserving explicit totals', () => {
    const goblin = creature('goblin_warrior');
    const trained = { ...goblin, cr: 5 as const, skills: { acrobatics: 0 },
      skillProficiencies: { acrobatics: 2 as const, stealth: 1 as const, arcana: 0.5 as const },
      skillAbilities: { stealth: 'wis' as const, arcana: 'dex' as const } };
    expect(monsterSkillBreakdown(trained, 'acrobatics')).toMatchObject({ total: 0, declared: 2, listed: true });
    expect(monsterSkillBreakdown(trained, 'arcana')).toMatchObject({ ability: 'dex', total: 3, proficiency: 1, listed: true });
    expect(monsterSkillBreakdown(trained, 'stealth')).toMatchObject({ ability: 'wis', total: 2, proficiency: 3 });
    expect(monsterSkillBreakdown(goblin, 'stealth').declared).toBeUndefined();
  });
});

describe('saving throws against an effect', () => {
  it('uses the published save bonus or the ability modifier', () => {
    expect(creatureSaveBonus(creature('adult_red_dragon'), 'dex')).toBe(6);
    // Goblin Warrior: DES 15, sem bônus publicado.
    expect(creatureSaveBonus(creature('goblin_warrior'), 'dex')).toBe(2);
  });

  it('uses an explicit proficiency but never infers it or adds it twice to a published bonus', () => {
    const goblin = creature('goblin_warrior');
    const legacy = { ...goblin, saves: { dex: 4 } };
    expect(monsterSaveBreakdown(legacy, 'dex')).toEqual({ base: 2, declared: undefined, published: 4, proficiency: 0, total: 4 });
    const trained = { ...goblin, cr: 5 as const, saveProficiencies: { dex: true, con: false } };
    expect(creatureSaveBonus(trained, 'dex')).toBe(5);
    expect(creatureSaveContributions(trained, 'dex')).toEqual([{ label: 'Modificador do atributo', value: 2 }, { label: 'Proficiência', value: 3 }]);
    expect(creatureSaveBonus({ ...trained, abilities: { ...trained.abilities, dex: 18 } }, 'dex')).toBe(7);
    expect(creatureSaveBonus({ ...trained, saves: { dex: 0 } }, 'dex')).toBe(0);
    expect(creatureSaveContributions({ ...trained, saves: { dex: 0 } }, 'dex')).toEqual([{ label: 'Salvaguarda do bloco', value: 0 }]);
    expect(creatureSaveBonus(trained, 'con')).toBe(0);
  });

  it('deals full damage on a failure and half (rounded down) on a success, then the defenses', () => {
    const fire = [{ amount: 15, type: 'fire' as const }];
    const fail = resolveSave({ d20: { modifier: 2, mode: 'normal' }, dc: 13, damage: fire, onSuccess: 'half', defenses: NONE }, fixed([5]));
    expect(fail).toMatchObject({ success: false });
    expect(fail.damage?.total).toBe(15);
    const success = resolveSave({ d20: { modifier: 2, mode: 'normal' }, dc: 13, damage: fire, onSuccess: 'half', defenses: NONE }, fixed([11]));
    expect(success).toMatchObject({ success: true });
    expect(success.damage?.total).toBe(7);
    const resisted = resolveSave(
      { d20: { modifier: 2, mode: 'normal' }, dc: 13, damage: fire, onSuccess: 'half', defenses: { ...NONE, resistances: [{ damageType: 'fire', sources: [] }] } },
      fixed([11]),
    );
    expect(resisted.damage?.total).toBe(3);
    expect(resolveSave({ d20: { modifier: 2, mode: 'normal' }, dc: 13, damage: fire, onSuccess: 'none', defenses: NONE }, fixed([11])).damage?.total).toBe(0);
  });

  it('has no special natural 20 or 1 on saving throws', () => {
    expect(resolveSave({ d20: { modifier: -5, mode: 'normal' }, dc: 16, damage: [], onSuccess: 'none', defenses: NONE }, fixed([20])).success).toBe(false);
    expect(resolveSave({ d20: { modifier: 20, mode: 'normal' }, dc: 16, damage: [], onSuccess: 'none', defenses: NONE }, fixed([1])).success).toBe(true);
  });
});

