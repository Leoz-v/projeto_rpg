import { describe, expect, it } from 'vitest';
import { applyDamage } from '../../src/engine/damage';
import { applyDamageReaction, type DamagePart, damagePartsOf, damageReactionProblem, interceptDamage, interceptionChoices, resistibleTypes } from '../../src/engine/damage-reactions';
import { EffectSchema } from '../../src/schemas/effect';
import { loadSrdCompendium } from '../../src/srd';
import { derive } from './helpers';

/** Reações ao sofrer dano, na proposta de dano (docs/effects-spec.md 3.38; nota 0088). */

const rng = (values: number[]) => ({ roll: (sides: number) => Math.min(sides, values.shift() ?? 1) });
const part = (type: DamagePart['type'], amount: number, extra: Partial<DamagePart> = {}): DamagePart => ({ type, amount, resisted: false, vulnerable: false, ...extra });
const NO_DEFENSES = { resistances: [], vulnerabilities: [], damageImmunities: [], damageReductions: [], conditionImmunities: [] };

describe('elemental interception', () => {
  const profile = { kind: 'damage_interception' as const, damageTypes: ['fire' as const, 'cold' as const], die: '1d6' as const };
  it('preserves previous reductions, already resisted parts and the adjustment to the final amount', () => {
    const parts = [part('fire', 10, { incoming: 9, vulnerable: true }), part('fire', 3, { resisted: true }),
      part('cold', 0, { resisted: true }), part('force', 4)];
    expect(interceptionChoices(profile, parts)).toEqual(['fire']);
    const result = interceptDamage(profile, { parts, amount: 16 }, 'fire', 9);
    expect(result?.parts.map(p => p.amount)).toEqual([4, 3, 0, 4]);
    expect(result?.amount).toBe(10);
    expect(result?.dice).toBe('9d6');
    expect(interceptDamage(profile, { parts, amount: 16 }, 'cold', 1)).toBeUndefined();
    expect(interceptDamage(profile, { parts, amount: 16 }, 'fire', 10)).toBeUndefined();
    expect(interceptDamage(profile, { parts, amount: 0 }, 'fire', 1)).toBeUndefined();
    expect(parts[0]?.amount).toBe(10);
  });
});

describe('schema', () => {
  it('reads the three kinds of reduction', () => {
    const base = { type: 'damage_reaction', id: 'x', name: 'X', trigger: 'damage' };
    expect(EffectSchema.safeParse({ ...base, reduce: { kind: 'halve' } }).success).toBe(true);
    expect(EffectSchema.safeParse({ ...base, reduce: { kind: 'roll', dice: '1d10', bonus: [{ ability: 'dex' }] } }).success).toBe(true);
    expect(EffectSchema.safeParse({ ...base, reduce: { kind: 'resistance' }, damageTypes: ['fire'] }).success).toBe(true);
    expect(EffectSchema.safeParse({ ...base, reduce: { kind: 'roll' } }).success).toBe(false);
    expect(EffectSchema.safeParse({ ...base, trigger: 'heal', reduce: { kind: 'halve' } }).success).toBe(false);
  });
});

describe('damagePartsOf', () => {
  it('keeps the final amount per type and whether the target already resists or is vulnerable', () => {
    const defenses = {
      ...NO_DEFENSES,
      resistances: [{ damageType: 'fire' as const, sources: [] }],
      vulnerabilities: [{ damageType: 'cold' as const, sources: [] }],
      damageImmunities: [{ damageType: 'poison' as const, sources: [] }],
    };
    const applied = applyDamage(defenses, [{ amount: 9, type: 'fire' }, { amount: 4, type: 'cold' }, { amount: 5, type: 'poison' }, { amount: 3, type: 'slashing' }], rng([]));
    // `incoming`: o dano antes das defesas (absorção dos monstros, nota 0094).
    expect(damagePartsOf(applied.instances)).toEqual([
      { ...part('fire', 4, { resisted: true }), incoming: 9 },
      { ...part('cold', 8, { vulnerable: true }), incoming: 4 },
      { ...part('poison', 0, { resisted: true }), incoming: 5 },
      { ...part('slashing', 3), incoming: 3 },
    ]);
  });
});

describe('damageReactionProblem', () => {
  const hit = { attackHit: true, parts: [part('slashing', 8)], amount: 8 };
  it('attack reactions need a hit; damage reactions take any damage', () => {
    expect(damageReactionProblem({ name: 'Uncanny Dodge', trigger: 'attack_hit' }, hit)).toBeUndefined();
    expect(damageReactionProblem({ name: 'Uncanny Dodge', trigger: 'attack_hit' }, { ...hit, attackHit: false })).toBe('Uncanny Dodge só vale no dano de um ataque que acertou');
    expect(damageReactionProblem({ name: "Stone's Endurance", trigger: 'damage' }, { ...hit, attackHit: false })).toBeUndefined();
  });

  it('a type limit needs that type with damage left; no damage, no reaction', () => {
    const deflect = { name: 'Deflect Attacks', trigger: 'attack_hit' as const, damageTypes: ['bludgeoning' as const, 'piercing' as const, 'slashing' as const] };
    expect(damageReactionProblem(deflect, { ...hit, parts: [part('fire', 6), part('piercing', 2)] })).toBeUndefined();
    expect(damageReactionProblem(deflect, { ...hit, parts: [part('fire', 6)] })).toBe('Deflect Attacks só vale contra dano Concussão, Perfurante, Cortante');
    expect(damageReactionProblem({ name: 'X', trigger: 'damage' }, { ...hit, amount: 0 })).toBe('Não há dano a reduzir');
  });
});

describe('applyDamageReaction', () => {
  it('halves the total, rounding down', () => {
    expect(applyDamageReaction(13, [part('slashing', 13)], { kind: 'halve' }, rng([]))).toMatchObject({ before: 13, after: 6 });
  });

  it('reduces by the roll plus the bonus, down to 0', () => {
    const result = applyDamageReaction(20, [part('piercing', 20)], { kind: 'roll', dice: '1d10', bonus: 8 }, rng([7]));
    expect(result).toMatchObject({ before: 20, after: 5, roll: { total: 7 } });
    expect(applyDamageReaction(10, [part('piercing', 10)], { kind: 'roll', dice: '1d10', bonus: 8 }, rng([7])).after).toBe(0);
    // CON negativa não aumenta o dano.
    expect(applyDamageReaction(10, [part('fire', 10)], { kind: 'roll', dice: '1d12', bonus: -2 }, rng([1])).after).toBe(10);
  });

  it('resistance halves only the chosen type, and not a type already resisted', () => {
    const parts = [part('slashing', 9), part('fire', 5)];
    expect(applyDamageReaction(14, parts, { kind: 'resistance' }, rng([]), 'fire')).toMatchObject({ after: 11, damageType: 'fire' });
    expect(applyDamageReaction(14, parts, { kind: 'resistance' }, rng([]), 'slashing').after).toBe(9);
    expect(() => applyDamageReaction(14, parts, { kind: 'resistance' }, rng([]))).toThrow('Escolha o tipo de dano da Resistência');
    expect(() => applyDamageReaction(14, [part('fire', 7, { resisted: true })], { kind: 'resistance' }, rng([]))).toThrow('O alvo já resiste a todo o dano desta proposta');
    expect(() => applyDamageReaction(14, parts, { kind: 'resistance' }, rng([]), 'cold')).toThrow('Resistência a Frio não muda este dano');
  });

  it('with one type, resistance needs no choice; with vulnerability, resistance comes first', () => {
    expect(applyDamageReaction(9, [part('fire', 9)], { kind: 'resistance' }, rng([])).after).toBe(4);
    // 7 de Frio com Vulnerabilidade = 14; com Resistência, 7 → 3 → 6.
    expect(applyDamageReaction(14, [part('cold', 14, { vulnerable: true })], { kind: 'resistance' }, rng([])).after).toBe(6);
    expect(resistibleTypes([part('fire', 3), part('fire', 2), part('cold', 0), part('acid', 4, { resisted: true })])).toEqual(['fire']);
  });
});

describe('the sheet and the SRD', () => {
  it('resolves the bonus on the sheet; a later one with the same id replaces', () => {
    const effect = { type: 'damage_reaction', id: 'x', name: 'X', trigger: 'attack_hit', reduce: { kind: 'roll', dice: '1d10', bonus: [{ ability: 'dex' }, { perLevel: 1 }] }, damageTypes: ['slashing'] };
    const sheet = derive({ adjustments: [{ id: 'a', name: 'Teste', effects: [effect, { ...effect, damageTypes: undefined }] }] });
    expect(sheet.damageReactions).toEqual([
      { id: 'x', name: 'X', trigger: 'attack_hit', reduce: { kind: 'roll', dice: '1d10', bonus: 1 + sheet.level }, source: expect.anything() as unknown },
    ]);
  });

  const srd = loadSrdCompendium();
  const effectsOf = (list: readonly { levels: { grants: unknown[] }[] }[], featureId: string) =>
    list.flatMap((c) => c.levels.flatMap((l) => l.grants)).flatMap((g) => {
      const grant = g as { kind: string; feature?: { id: string; effects: { type: string }[] } };
      return grant.kind === 'feature' && grant.feature?.id === featureId ? grant.feature.effects : [];
    });

  it('Uncanny Dodge, Deflect Attacks, Deflect Energy and Superior Hunter’s Defense', () => {
    expect(effectsOf(srd.classes, 'uncanny_dodge')).toMatchObject([{ type: 'damage_reaction', trigger: 'attack_hit', reduce: { kind: 'halve' } }]);
    expect(effectsOf(srd.classes, 'deflect_attacks')).toMatchObject([
      { type: 'damage_reaction', id: 'deflect_attacks', damageTypes: ['bludgeoning', 'piercing', 'slashing'], reduce: { kind: 'roll', dice: '1d10', bonus: [{ ability: 'dex' }, { perLevel: 1 }] } },
      { type: 'feature_use', id: 'deflect_attacks_redirect', cost: { resource: 'focus_points' }, targets: 'one' },
    ]);
    const energy = effectsOf(srd.classes, 'deflect_energy');
    expect(energy).toMatchObject([{ type: 'damage_reaction', id: 'deflect_attacks' }, { type: 'feature_use', id: 'deflect_attacks_redirect' }]);
    expect(energy[0]).not.toHaveProperty('damageTypes');
    expect(effectsOf(srd.subclasses, 'superior_hunters_defense')).toMatchObject([{ type: 'damage_reaction', trigger: 'damage', reduce: { kind: 'resistance' } }]);
  });

  it("Stone's Endurance spends a Giant Ancestry use", () => {
    const goliath = srd.species.find((s) => s.id === 'goliath');
    expect(JSON.stringify(goliath)).toContain('"type":"damage_reaction","id":"stones_endurance","name":"Stone\'s Endurance","trigger":"damage","reduce":{"kind":"roll","dice":"1d12","bonus":[{"ability":"con"}]},"resource":"giant_ancestry"');
  });
});
