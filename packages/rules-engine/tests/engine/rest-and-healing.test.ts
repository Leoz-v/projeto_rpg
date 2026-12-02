import { describe, expect, it } from 'vitest';
import { resolveFeatureUses } from '../../src/engine/feature-uses';
import { HEROIC_INSPIRATION, inspirationUseless } from '../../src/engine/inspiration';
import { type FeatureUse, type FeatureUseExtension, EffectSchema } from '../../src/schemas/effect';
import { compendiumPlus, derive, fighterSteps, sel } from './helpers';

/** Descanso, Inspiração Heroica e cura (nota 0112). */

const source = { kind: 'class' as const, id: 'barbarian', name: 'Rage' };
const numbers = { bonus: () => 0, scaleLevel: () => 5, spellDc: () => undefined };

describe('a state part from another source joins the state of the feature', () => {
  it('Mindless Rage: the immunities go into the Rage adjustment, not a second one', () => {
    const rage = EffectSchema.parse({
      type: 'feature_use',
      id: 'rage',
      name: 'Rage',
      cost: { resource: 'rage' },
      parts: [{ kind: 'buff', effects: [{ type: 'resistance', damageType: 'slashing' }], endsOn: ['incapacitated'] }],
    }) as FeatureUse;
    const mindless = EffectSchema.parse({
      type: 'feature_use_part',
      use: 'rage',
      part: { kind: 'buff', effects: [{ type: 'immunity', condition: 'charmed' }, { type: 'immunity', condition: 'frightened' }] },
    }) as FeatureUseExtension;
    const restore = EffectSchema.parse({ type: 'feature_use_part', use: 'rage', part: { kind: 'restore', conditions: ['charmed', 'frightened'] } }) as FeatureUseExtension;
    const [use] = resolveFeatureUses([{ effect: rage, source }], [{ effect: restore, source }, { effect: mindless, source }], numbers);
    expect(use?.parts.map((p) => p.kind)).toEqual(['buff', 'restore']);
    const state = use?.parts[0];
    expect(state?.kind === 'buff' && state.effects.map((e) => e.type)).toEqual(['resistance', 'immunity', 'immunity']);
    expect(state?.kind === 'buff' && state.endsOn).toEqual(['incapacitated']);
  });
});

describe('the sheet', () => {
  it('Overwhelming Strike reads the ability raised by the same feat', () => {
    // Um talento de teste com a escolha de atributo e o dano do 20 natural, no nível 4 do guerreiro.
    const compendium = compendiumPlus({
      feats: [
        {
          id: 'test_strike',
          name: 'Test Strike',
          category: 'general',
          grants: [
            { kind: 'choice', id: 'ability_score_increase', count: 1, options: { pick: 'ability_score', max: 30, from: ['str', 'dex'] } },
            { kind: 'feature', feature: { id: 'test_strike_feature', name: 'Overwhelming', description: 'x', effects: [{ type: 'natural_20_damage', ability: { choice: 'ability_score_increase' } }] } },
          ],
        },
      ],
    });
    const steps = fighterSteps([
      { kind: 'class_level', classId: 'fighter' },
      { kind: 'class_level', classId: 'fighter', selections: [sel('class', 'fighter', 'subclass', 'champion')] },
      {
        kind: 'class_level',
        classId: 'fighter',
        selections: [sel('class', 'fighter', 'feat_4', 'test_strike'), sel('feat', 'test_strike', 'ability_score_increase', 'dex'), sel('class', 'fighter', 'weapon_mastery_4', 'dagger')],
      },
    ]);
    const sheet = derive({ steps, compendium });
    // DES 13 + 1 do talento = 14.
    expect(sheet.natural20Damage).toMatchObject({ name: 'Overwhelming', amount: 14 });
  });

  it('Tireless, Resourceful and the Gift of the Protectors', () => {
    const sheet = derive({
      adjustments: [
        {
          id: 'a',
          name: 'Teste',
          effects: [
            { type: 'rest_recovery', rest: 'short', exhaustion: 1 },
            { type: 'rest_recovery', rest: 'long', heroicInspiration: true },
            { type: 'zero_hp_ward', mark: 'gift_of_the_protectors', resource: 'gift_of_the_protectors', hp: 1 },
          ],
        },
      ],
    });
    expect(sheet.restRecovery.map((r) => [r.rest, r.exhaustion, r.heroicInspiration])).toEqual([
      ['short', 1, false],
      ['long', 0, true],
    ]);
    expect(sheet.zeroHpWard).toMatchObject({ mark: 'gift_of_the_protectors', resourceId: 'gift_of_the_protectors', hp: 1 });
  });

  it('split_heal and the marks of many', () => {
    const use = (part: unknown) => EffectSchema.safeParse({ type: 'feature_use', id: 'x', name: 'X', parts: [part] }).success;
    expect(use({ kind: 'split_heal', total: { perLevel: 5 }, bloodied: true, upToHalf: true })).toBe(true);
    expect(use({ kind: 'mark', id: 'gift_of_the_protectors', many: true })).toBe(true);
  });
});

describe('Heroic Inspiration', () => {
  it('rerolls any d20 of the character, and a natural 1 too', () => {
    expect(HEROIC_INSPIRATION).toMatchObject({ use: 'reroll', rolls: ['check', 'attack', 'save'] });
    expect(inspirationUseless({ steps: [], critical: false, fumble: true }, 'attack', 'reroll')).toBeUndefined();
  });
});
