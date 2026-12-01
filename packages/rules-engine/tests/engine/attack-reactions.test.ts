import { describe, expect, it } from 'vitest';
import { applyDamageReaction } from '../../src/engine/damage-reactions';
import { seededRng } from '../../src/engine/dice';
import { EffectSchema } from '../../src/schemas/effect';
import { loadSrdCompendium } from '../../src/srd';
import { derive } from './helpers';

/** As reações e o resto dos ataques (nota 0106). */

const adjustment = (effects: unknown[]) => ({ id: 'a', name: 'Teste', effects });
const srd = loadSrdCompendium();

/** Os efeitos de uma característica do compêndio, por id. */
function featureEffects(id: string): unknown[] {
  const found: unknown[] = [];
  const walk = (o: unknown): void => {
    if (Array.isArray(o)) o.forEach(walk);
    else if (o !== null && typeof o === 'object') {
      const record = o as Record<string, unknown>;
      if (record.id === id && typeof record.description === 'string' && Array.isArray(record.effects)) found.push(...(record.effects as unknown[]));
      Object.values(record).forEach(walk);
    }
  };
  walk([srd.classes, srd.subclasses, srd.feats, srd.species]);
  return found;
}

describe('schemas', () => {
  it('a damage reaction reduces or strikes back (or both); hit_defense and ignore_resistance', () => {
    const base = { type: 'damage_reaction', id: 'x', name: 'X', trigger: 'damage' };
    expect(EffectSchema.safeParse(base).success).toBe(false);
    expect(EffectSchema.safeParse({ ...base, strikeBack: { kind: 'attack', within: 5 } }).success).toBe(true);
    expect(EffectSchema.safeParse({ ...base, strikeBack: { kind: 'damage', dice: '1d8', damageType: 'thunder', within: 60 } }).success).toBe(true);
    expect(EffectSchema.safeParse({ ...base, reduce: { kind: 'flat', bonus: [{ perLevel: 5 }] } }).success).toBe(true);
    expect(EffectSchema.safeParse({ type: 'hit_defense' }).success).toBe(true);
    expect(EffectSchema.safeParse({ type: 'ignore_resistance', damageTypes: ['slashing'] }).success).toBe(true);
  });

  it('feature uses on a second target, after a miss, with a mark, and the new parts', () => {
    const use = { type: 'feature_use', id: 'x', name: 'X', onHit: { miss: true, markedBy: 'hunters_mark', secondTarget: { within: 30 } }, parts: [{ kind: 'weapon_attack' }, { kind: 'hit_die' }, { kind: 'mark_damage', spellId: 'hunters_mark' }] };
    expect(EffectSchema.safeParse(use).success).toBe(true);
  });
});

describe('the sheet', () => {
  it('Slow Fall reduces five times the level; Retaliation and Storm’s Thunder strike back', () => {
    const sheet = derive({ adjustments: [adjustment([...featureEffects('slow_fall'), ...featureEffects('retaliation'), ...featureEffects('storms_thunder')])] });
    const reactions = Object.fromEntries(sheet.damageReactions.map((r) => [r.id, r]));
    // O guerreiro de nível 1 da ajuda: Slow Fall reduz 5.
    expect(reactions.slow_fall).toMatchObject({ reduce: { kind: 'flat', amount: 5 }, damageTypes: ['bludgeoning'] });
    expect(reactions.retaliation).toMatchObject({ strikeBack: { kind: 'attack', within: 5 } });
    expect(reactions.retaliation?.reduce).toBeUndefined();
    expect(reactions.storms_thunder).toMatchObject({ strikeBack: { kind: 'damage', dice: '1d8', damageType: 'thunder', within: 60 }, resourceId: 'giant_ancestry' });
    expect(applyDamageReaction(12, [], { kind: 'flat', amount: 5 }, seededRng(1))).toMatchObject({ before: 12, after: 7 });
    expect(applyDamageReaction(3, [], { kind: 'flat', amount: 5 }, seededRng(1)).after).toBe(0);
  });

  it('Multiattack Defense and Overcome Defenses on the sheet', () => {
    const sheet = derive({ adjustments: [adjustment([...featureEffects('multiattack_defense'), ...featureEffects('overcome_defenses')])] });
    expect(sheet.hitDefense).toBe(true);
    expect(sheet.ignoreResistance).toEqual(['bludgeoning', 'piercing', 'slashing']);
    expect(derive({}).hitDefense).toBe(false);
  });

  it('Tactical Mind adds 1d10 to a failed check with Second Wind, kept if it still fails', () => {
    const sheet = derive({ adjustments: [adjustment(featureEffects('tactical_mind'))] });
    expect(sheet.selfInspirations.find((s) => s.id === 'tactical_mind')).toMatchObject({ resourceId: 'second_wind', use: 'die', dice: '1d10', rolls: ['check'], keepOnFailure: true });
  });
});

describe('the compendium', () => {
  it('the monk focus uses, and Heightened Focus improves them', () => {
    const ids = (id: string) => featureEffects(id).map((e) => (e as { id?: string }).id);
    expect(ids('monks_focus')).toEqual(['focus_points', 'flurry_of_blows', 'patient_defense', 'step_of_the_wind']);
    expect(ids('heightened_focus')).toEqual(['flurry_of_blows', 'patient_defense', 'step_of_the_wind']);
    const patient = featureEffects('heightened_focus')[1] as { parts: { kind: string; dice?: { byLevel: string[] } }[] };
    expect(patient.parts[1]?.dice?.byLevel.slice(9, 11)).toEqual(['2d8', '2d10']);
  });

  it('Lifedrinker heals from the rider hit; the hunter uses work on a second target', () => {
    expect(featureEffects('lifedrinker')[1]).toMatchObject({ type: 'feature_use', onHit: { rider: 'lifedrinker' }, parts: [{ kind: 'hit_die' }] });
    expect(featureEffects('horde_breaker')).toMatchObject([{ onHit: { miss: true, oncePerTurn: true, secondTarget: { within: 5 } }, parts: [{ kind: 'weapon_attack' }] }]);
    expect(featureEffects('superior_hunters_prey')).toMatchObject([{ onHit: { markedBy: 'hunters_mark', secondTarget: { within: 30 } }, parts: [{ kind: 'mark_damage' }] }]);
    expect(featureEffects('smite_of_protection')).toMatchObject([{ type: 'spell_boost', spell: { spellId: 'divine_smite' }, bonus: { kind: 'note' } }]);
  });
});
