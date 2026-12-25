import { describe, expect, it } from 'vitest';
import { applySpellBoosts, maxDice, resolveSpellParts, type ResolvedSpellPart, type SpellBoostCast } from '../../src/engine/spells';
import type { DerivedSheet, SheetSpellBoost } from '../../src/engine/types';
import type { CharacterInput } from '../../src/schemas/character';
import { EffectSchema } from '../../src/schemas/effect';
import { loadSrdCompendium } from '../../src/srd';
import goliathWarlock from '../fixtures/goliath-warlock-5.json';
import humanCleric from '../fixtures/human-cleric-5.json';
import { derive, errorsOf } from './helpers';

/** Reforços das magias ao conjurar (docs/effects-spec.md 3.48, `spell_boost`; nota 0103). */

const srd = loadSrdCompendium();
const spell = (id: string) => {
  const found = srd.spells.find((s) => s.id === id);
  if (!found) throw new Error(`magia ${id} não está no compêndio`);
  return found;
};
type Fixture = { character: Pick<CharacterInput, 'steps' | 'baseScores'> };
const fixture = (f: unknown): Fixture['character'] => (f as Fixture).character;
const fromFixture = (f: unknown, steps?: CharacterInput['steps']): DerivedSheet => derive({ steps: steps ?? fixture(f).steps, baseScores: fixture(f).baseScores });

const source = { kind: 'class' as const, id: 'x', name: 'Reforço' };
const boost = (spellFilter: SheetSpellBoost['spell'], bonus: SheetSpellBoost['bonus']): SheetSpellBoost => ({ spell: spellFilter, bonus, source });
const cast = (id: string, options: { level?: number; slot?: number; boosts: SheetSpellBoost[]; classIds?: string[]; modifier?: number }) => {
  const s = spell(id);
  const castInfo: SpellBoostCast = { classIds: options.classIds ?? [], slotLevel: options.slot };
  return applySpellBoosts(s, resolveSpellParts(s, { slotLevel: options.slot, characterLevel: options.level ?? 1, modifier: options.modifier ?? 3 }), options.boosts, castInfo);
};
const damageOf = (part: ResolvedSpellPart | undefined) => (part && 'damage' in part ? part.damage.map((d) => d.dice) : []);

describe('spell_boost schema', () => {
  it('validates the filter and the bonus', () => {
    expect(EffectSchema.safeParse({ type: 'spell_boost', spell: { classId: 'cleric', cantrip: true }, bonus: { kind: 'damage', ability: 'wis' } }).success).toBe(true);
    expect(EffectSchema.safeParse({ type: 'spell_boost', spell: { school: 'evocation' }, bonus: { kind: 'damage', ability: 'int', once: true } }).success).toBe(true);
    expect(EffectSchema.safeParse({ type: 'spell_boost', spell: {}, bonus: { kind: 'range' } }).success).toBe(false);
    expect(EffectSchema.safeParse({ type: 'spell_boost', spell: { school: 'chronurgy' }, bonus: { kind: 'max_healing' } }).success).toBe(false);
  });
});

describe('applySpellBoosts', () => {
  it('applies existing range boosts to imported ft values', () => {
    const s = {...spell('eldritch_blast'), range:'120 ft'};
    const parts=resolveSpellParts(s,{characterLevel:1,modifier:3});
    expect(applySpellBoosts(s,parts,[boost({}, {kind:'range',feet:150})],{classIds:[]}).notes)
      .toEqual(['Reforço: alcance +150 ft (270 ft)']);
  });

  it('adds the modifier to every damage roll (Agonizing Blast: each beam)', () => {
    const result = cast('eldritch_blast', { level: 5, boosts: [boost({ spellId: 'eldritch_blast' }, { kind: 'damage', value: 4, once: false })] });
    expect(result.parts[0]).toMatchObject({ kind: 'attack', count: 2 });
    expect(damageOf(result.parts[0])).toEqual(['1d10+4']);
    expect(result.notes).toEqual(['Reforço: +4 de dano']);
  });

  it('a bonus to one roll goes to the single save roll, or to the first projectile only', () => {
    const evocation = boost({ school: 'evocation' }, { kind: 'damage', value: 3, once: true });
    expect(damageOf(cast('fireball', { slot: 3, boosts: [evocation] }).parts[0])).toEqual(['8d6+3']);
    const rays = cast('scorching_ray', { slot: 2, boosts: [boost({}, { kind: 'damage', value: 3, once: true })] });
    expect(rays.parts[0]).toMatchObject({ kind: 'attack', count: 3, bonusOnce: 3 });
    expect(damageOf(rays.parts[0])).toEqual(['2d6']);
    expect(rays.notes).toEqual(['Reforço: +3 de dano (uma rolagem)']);
  });

  it('ignores a modifier of zero or less, and spells that do not match the filter', () => {
    expect(cast('eldritch_blast', { boosts: [boost({}, { kind: 'damage', value: 0, once: false })] }).notes).toEqual([]);
    expect(cast('fire_bolt', { boosts: [boost({ spellId: 'eldritch_blast' }, { kind: 'damage', value: 4, once: false })] }).notes).toEqual([]);
    expect(cast('fire_bolt', { boosts: [boost({ school: 'necromancy' }, { kind: 'damage', value: 4, once: false })] }).notes).toEqual([]);
    expect(cast('sacred_flame', { boosts: [boost({ classId: 'cleric' }, { kind: 'damage', value: 4, once: false })] }).notes).toEqual([]);
    expect(damageOf(cast('sacred_flame', { classIds: ['cleric'], boosts: [boost({ classId: 'cleric', cantrip: true }, { kind: 'damage', value: 4, once: false })] }).parts[0])).toEqual(['1d8+4']);
  });

  it('Potent Cantrip: half damage on a missed cantrip attack or a successful save, never on leveled spells', () => {
    const potent = boost({ cantrip: true }, { kind: 'half_on_miss' });
    expect(cast('fire_bolt', { boosts: [potent] }).parts[0]).toMatchObject({ kind: 'attack', onMiss: 'half' });
    expect(cast('sacred_flame', { boosts: [potent] }).parts[0]).toMatchObject({ kind: 'save', onSuccess: 'half' });
    expect(cast('guiding_bolt', { slot: 1, boosts: [boost({}, { kind: 'half_on_miss' })] }).parts[0]).not.toHaveProperty('onMiss');
  });

  it('healing: Supreme Healing maxes the dice, then Disciple of Life adds 2 + the slot level, only with a slot', () => {
    const disciple = boost({ slot: true }, { kind: 'healing', base: 2 });
    const supreme = boost({}, { kind: 'max_healing' });
    expect(cast('cure_wounds', { slot: 1, boosts: [disciple] }).parts[0]).toMatchObject({ kind: 'heal', healing: '2d8+6' });
    expect(cast('cure_wounds', { slot: 2, boosts: [disciple, supreme] }).parts[0]).toMatchObject({ kind: 'heal', healing: '39' });
    expect(maxDice('2d8+3')).toBe('19');
    expect(cast('cure_wounds', { boosts: [disciple] }).notes).toEqual([]);
  });

  it('Blessed Healer and Improved Blessed Strikes add a heal part for the caster to apply', () => {
    const healer = cast('cure_wounds', { slot: 3, boosts: [boost({ slot: true }, { kind: 'self_heal', base: 2 })] });
    expect(healer.parts.at(-1)).toEqual({ kind: 'heal', label: 'Reforço', healing: '5', count: 1, endConditions: [] });
    const strikes = boost({ cantrip: true }, { kind: 'temp_hp', amount: 6 });
    expect(cast('sacred_flame', { boosts: [strikes] }).parts.at(-1)).toEqual({ kind: 'heal', label: 'Reforço', healing: '6', temporary: true, count: 1, endConditions: [] });
    expect(cast('guidance', { boosts: [strikes] }).parts.some((p) => p.kind === 'heal')).toBe(false);
  });

  it('range and notes go to the cast log; the range only on spells of 10 ft or more', () => {
    expect(cast('eldritch_blast', { boosts: [boost({}, { kind: 'range', feet: 150 }), boost({}, { kind: 'note', text: 'empurra' })] }).notes).toEqual(['Reforço: alcance +150 ft (270 ft)', 'Reforço: empurra']);
    expect(cast('shocking_grasp', { boosts: [boost({}, { kind: 'range', feet: 150 })] }).notes).toEqual([]);
  });
});

describe('the boosts on the sheet', () => {
  it('Agonizing Blast asks for a known damaging Warlock cantrip and boosts only that one', () => {
    const sheet = fromFixture(goliathWarlock);
    expect(errorsOf(sheet)).toEqual([]);
    expect(sheet.spellBoosts).toHaveLength(1);
    expect(sheet.spellBoosts[0]).toMatchObject({ spell: { spellId: 'eldritch_blast' }, bonus: { kind: 'damage', value: 4, once: false }, source: { name: 'Agonizing Blast (Warlock)' } });
  });

  it('the cantrip choice stays pending with the eligible cantrips, and rejects others', () => {
    const steps = fixture(goliathWarlock).steps.map((step) => ({ ...step, selections: (step.selections ?? []).filter((s) => s.choiceId !== 'invocations_2_agonizing_blast_spell') }));
    const pending = fromFixture(goliathWarlock, steps).pending.find((p) => p.choiceId === 'invocations_2_agonizing_blast_spell');
    expect(pending?.candidates).toEqual(['eldritch_blast']);
    const pick = (spellId: string) =>
      steps.map((step, i) => (i === 3 ? { ...step, selections: [...step.selections, { source: { kind: 'class' as const, id: 'warlock' }, choiceId: 'invocations_2_agonizing_blast_spell', picks: [spellId] }] } : step));
    expect(errorsOf(fromFixture(goliathWarlock, pick('prestidigitation')))).toContain('invalid_selection');
    expect(errorsOf(fromFixture(goliathWarlock, pick('fire_bolt')))).toContain('invalid_selection');
  });

  it('Life Domain at level 5: Disciple of Life on spells cast with a slot', () => {
    const sheet = fromFixture(humanCleric);
    expect(sheet.spellBoosts.map((b) => b.bonus)).toEqual([{ kind: 'healing', base: 2 }]);
    expect(sheet.spellBoosts[0]?.spell).toEqual({ slot: true });
  });
});
