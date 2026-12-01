import { describe, expect, it } from 'vitest';
import { attacksPerAction, lightAttackDamageBonus } from '../../src/engine/attack';
import { EffectSchema } from '../../src/schemas/effect';
import { derive, fighterSteps, sel } from './helpers';

/** Ataques no turno (docs/effects-spec.md 3.49 a 3.51; nota 0104). */

const fighterLevels = (n: number) => fighterSteps(Array.from({ length: n - 1 }, () => ({ kind: 'class_level' as const, classId: 'fighter', selections: [] })));
const adjustment = (effects: unknown[]) => ({ id: 'a', name: 'Teste', effects });

describe('schemas', () => {
  it('validates extra_attack, two_weapon_fighting and pact_weapon', () => {
    expect(EffectSchema.safeParse({ type: 'extra_attack', attacks: 2 }).success).toBe(true);
    expect(EffectSchema.safeParse({ type: 'extra_attack', attacks: 1 }).success).toBe(false);
    expect(EffectSchema.safeParse({ type: 'two_weapon_fighting' }).success).toBe(true);
    expect(EffectSchema.safeParse({ type: 'pact_weapon', ability: 'cha', damageTypes: ['radiant'] }).success).toBe(true);
    expect(EffectSchema.safeParse({ type: 'pact_weapon', ability: 'cha', damageTypes: [] }).success).toBe(false);
  });
});

describe('attacks per Attack action', () => {
  it('one attack without Extra Attack; the largest one counts, and the pact one only with the pact weapon', () => {
    expect(derive({}).attackAction).toEqual({ attacks: 1, pactAttacks: 1, twoWeaponFighting: false });
    const sheet = derive({ adjustments: [adjustment([{ type: 'extra_attack', attacks: 2 }, { type: 'extra_attack', attacks: 3, pactWeapon: true }])] });
    expect(sheet.attackAction).toEqual({ attacks: 2, pactAttacks: 3, twoWeaponFighting: false });
    expect(attacksPerAction(sheet.attackAction, {})).toBe(2);
    expect(attacksPerAction(sheet.attackAction, { pact: { damageTypes: [] } })).toBe(3);
  });

  it('the Fighter gets 2 attacks at level 5, 3 at 11 and 4 at 20', () => {
    expect(derive({ steps: fighterLevels(4) }).attackAction.attacks).toBe(1);
    expect(derive({ steps: fighterLevels(5) }).attackAction.attacks).toBe(2);
    expect(derive({ steps: fighterLevels(11) }).attackAction.attacks).toBe(3);
    expect(derive({ steps: fighterLevels(20) }).attackAction.attacks).toBe(4);
  });

  it('Action Surge is a feature use that spends its resource', () => {
    const use = derive({ steps: fighterLevels(2) }).featureUses.find((u) => u.id === 'action_surge');
    expect(use).toMatchObject({ cost: { resourceId: 'action_surge', amount: 1 }, parts: [{ kind: 'extra_action' }] });
  });
});

describe('the Light extra attack', () => {
  it('drops a positive ability modifier from the damage, keeps a negative one, and keeps both with Two-Weapon Fighting', () => {
    expect(lightAttackDamageBonus(4, 3, false)).toBe(1);
    expect(lightAttackDamageBonus(-1, -1, false)).toBe(-1);
    expect(lightAttackDamageBonus(4, 3, true)).toBe(4);
  });

  it('marks Light weapons on the sheet, and the Two-Weapon Fighting feat sets the flag', () => {
    const sheet = derive({
      steps: fighterSteps().map((s) => (s.kind === 'class_level' ? { ...s, selections: [...(s.selections ?? []).filter((x) => x.choiceId !== 'fighting_style'), sel('class', 'fighter', 'fighting_style', 'two_weapon_fighting')] } : s)),
      inventory: { items: [{ instanceId: 'd', itemId: 'dagger', equipped: true }, { instanceId: 'l', itemId: 'longsword', equipped: true }] },
    });
    expect(sheet.attackAction.twoWeaponFighting).toBe(true);
    expect(sheet.attacks.find((a) => a.instanceId === 'd')?.light).toBe(true);
    expect(sheet.attacks.find((a) => a.instanceId === 'l')?.light).toBe(false);
  });
});

describe('the pact weapon', () => {
  const pact = adjustment([{ type: 'pact_weapon', ability: 'cha', damageTypes: ['necrotic', 'psychic', 'radiant'] }]);

  it('only the bound melee weapon gets the pact ability, proficiency and the damage types', () => {
    const sheet = derive({
      baseScores: { method: 'manual', scores: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 18 } },
      adjustments: [pact],
      inventory: { items: [{ instanceId: 'w', itemId: 'warhammer', equipped: true, pact: true }, { instanceId: 'm', itemId: 'mace', equipped: true }] },
    });
    expect(sheet.pactWeapon).toMatchObject({ ability: 'cha', instanceId: 'w' });
    expect(sheet.attacks.find((a) => a.instanceId === 'w')).toMatchObject({ ability: 'cha', proficient: true, pact: { damageTypes: ['necrotic', 'psychic', 'radiant'] } });
    expect(sheet.attacks.find((a) => a.instanceId === 'm')).toMatchObject({ ability: 'str' });
    expect(sheet.attacks.find((a) => a.instanceId === 'm')?.pact).toBeUndefined();
  });

  it('a bond without the feature does nothing', () => {
    const sheet = derive({ inventory: { items: [{ instanceId: 'w', itemId: 'warhammer', equipped: true, pact: true }] } });
    expect(sheet.pactWeapon).toBeUndefined();
    expect(sheet.attacks.find((a) => a.instanceId === 'w')?.pact).toBeUndefined();
  });

  it('a rider with pactWeapon only shows on the pact weapon (Lifedrinker)', () => {
    const rider = { type: 'attack_rider', id: 'lifedrinker', name: 'Lifedrinker', dice: '1d6', mode: 'choice', damageType: ['necrotic', 'psychic', 'radiant'], pactWeapon: true };
    const sheet = derive({ adjustments: [adjustment([...pact.effects, rider])], inventory: { items: [{ instanceId: 'w', itemId: 'warhammer', equipped: true, pact: true }, { instanceId: 'm', itemId: 'mace', equipped: true }] } });
    expect(sheet.attacks.find((a) => a.instanceId === 'w')?.riders.map((r) => r.id)).toEqual(['lifedrinker']);
    expect(sheet.attacks.find((a) => a.instanceId === 'm')?.riders).toEqual([]);
  });
});
