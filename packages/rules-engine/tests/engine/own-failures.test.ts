import { describe, expect, it } from 'vitest';
import { applyOwnUse, inspirationUseless, selfUseLabel } from '../../src/engine/inspiration';
import { EffectSchema } from '../../src/schemas/effect';
import { loadSrdCompendium } from '../../src/srd';
import { derive } from './helpers';

/** Usos próprios depois da falha: somar um dado, rolar de novo ou virar 20 (docs/effects-spec.md 3.33; nota 0087). */

const rng = (values: number[]) => ({ roll: (sides: number) => Math.min(sides, values.shift() ?? 1) });
const base = { type: 'self_inspiration', id: 'x', name: 'X', resource: 'r', rolls: ['save'] };
const NO_STEPS = { steps: [], critical: false };

describe('schema', () => {
  it('the die needs dice; reroll and twenty do not take them', () => {
    expect(EffectSchema.safeParse({ ...base, dice: '1d10' }).success).toBe(true);
    expect(EffectSchema.safeParse(base).success).toBe(false);
    expect(EffectSchema.safeParse({ ...base, use: 'reroll', bonus: [{ perLevel: 1 }] }).success).toBe(true);
    expect(EffectSchema.safeParse({ ...base, use: 'twenty', dice: '1d6' }).success).toBe(false);
  });
});

describe('applyOwnUse', () => {
  const failed = { mode: 'normal' as const, natural: 4, total: 9 };

  it('adds the die to the total', () => {
    expect(applyOwnUse(failed, { use: 'die', dice: '1d10', bonus: 0 }, rng([7]))).toEqual({ total: 16, natural: 4, value: 7, dice: [], expression: '1d10', faces: [{ sides: 10, value: 7 }] });
  });

  it('rerolls the d20 with the same mode, keeps the other modifiers and adds the bonus', () => {
    expect(applyOwnUse(failed, { use: 'reroll', bonus: 9 }, rng([12]))).toEqual({ total: 26, natural: 12, value: 12, dice: [12], expression: '1d20' });
    expect(applyOwnUse({ ...failed, mode: 'advantage' }, { use: 'reroll', bonus: 0 }, rng([3, 15])).natural).toBe(15);
    expect(applyOwnUse({ ...failed, mode: 'disadvantage' }, { use: 'reroll', bonus: 0 }, rng([3, 15])).total).toBe(8);
  });

  it('turns the d20 into a 20 that is not natural', () => {
    expect(applyOwnUse({ ...failed, natural: 1, total: 6 }, { use: 'twenty', bonus: 0 }, rng([]))).toEqual({ total: 25, natural: undefined, value: 20, dice: [], expression: '20' });
  });
});

describe('inspirationUseless', () => {
  it('a natural 1 on an attack or a Death Saving Throw is saved only by changing the d20', () => {
    for (const kind of ['attack', 'death'] as const) {
      expect(inspirationUseless({ ...NO_STEPS, fumble: true }, kind)).toBeDefined();
      expect(inspirationUseless({ ...NO_STEPS, fumble: true }, kind, 'twenty')).toBeUndefined();
      expect(inspirationUseless({ ...NO_STEPS, fumble: true }, kind, 'reroll')).toBeUndefined();
    }
    expect(inspirationUseless({ ...NO_STEPS, fumble: true }, 'save')).toBeUndefined();
  });

  it('an automatic failure stays a failure, whatever the use', () => {
    const auto = { steps: [{ kind: 'auto_fail' as const, source: { kind: 'rule' as const, id: 'paralyzed', name: 'Paralisado' } }], critical: false, fumble: false };
    expect(inspirationUseless(auto, 'save', 'twenty')).toBe('Falha automática: o dado não muda o resultado');
  });
});

describe('labels and the sheet', () => {
  it('labels each use', () => {
    expect(selfUseLabel({ name: 'Peerless Skill', use: 'die', dice: '1d10', bonus: 0 })).toBe('Peerless Skill (1d10)');
    expect(selfUseLabel({ name: 'Indomitable', use: 'reroll', bonus: 9 })).toBe('Indomitable (rolar de novo, +9)');
    expect(selfUseLabel({ name: 'Stroke of Luck', use: 'twenty', bonus: 0 })).toBe('Stroke of Luck (vira 20)');
  });

  it('the reroll bonus is resolved on the sheet', () => {
    const sheet = derive({ adjustments: [{ id: 'a', name: 'Teste', effects: [{ ...base, use: 'reroll', bonus: [{ perLevel: 1 }, 2] }] }] });
    expect(sheet.selfInspirations).toMatchObject([{ id: 'x', use: 'reroll', bonus: sheet.level + 2 }]);
  });
});

describe('SRD curation', () => {
  const srd = loadSrdCompendium();
  const own = (list: readonly { levels: { grants: unknown[] }[] }[], featureId: string) =>
    list.flatMap((c) => c.levels.flatMap((l) => l.grants)).flatMap((g) => {
      const grant = g as { kind: string; feature?: { id: string; effects: { type: string }[] } };
      return grant.kind === 'feature' && grant.feature?.id === featureId ? grant.feature.effects.filter((e) => e.type === 'self_inspiration') : [];
    });

  it("Indomitable, Stroke of Luck and Dark One's Own Luck", () => {
    expect(own(srd.classes, 'indomitable')).toMatchObject([{ resource: 'indomitable', use: 'reroll', bonus: [{ perLevel: 1 }], rolls: ['save'] }]);
    expect(own(srd.classes, 'stroke_of_luck')).toMatchObject([{ resource: 'stroke_of_luck', use: 'twenty', rolls: ['check', 'attack', 'save'] }]);
    expect(own(srd.subclasses, 'dark_ones_own_luck')).toMatchObject([{ resource: 'dark_ones_own_luck', use: 'die', dice: '1d10', rolls: ['check', 'save'] }]);
  });
});
