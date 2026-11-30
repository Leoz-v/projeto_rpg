import { describe, expect, it } from 'vitest';
import { type DamagePart, reduceDamage } from '../../src/engine/damage-reactions';
import { EffectSchema } from '../../src/schemas/effect';
import { loadSrdCompendium } from '../../src/srd';
import { derive } from './helpers';

/** Usos na rolagem de outra criatura: Cutting Words, Improve Fate e Countercharm (docs/effects-spec.md 3.40; notas 0090 e 0091). */

const part = (type: DamagePart['type'], amount: number, extra: Partial<DamagePart> = {}): DamagePart => ({ type, amount, resisted: false, vulnerable: false, ...extra });

describe('roll_reaction', () => {
  it('reads the effect', () => {
    const base = { type: 'roll_reaction', id: 'x', name: 'X', resource: 'r', dice: '1d6', apply: 'subtract', rolls: ['attack'] };
    expect(EffectSchema.safeParse(base).success).toBe(true);
    expect(EffectSchema.safeParse({ ...base, apply: 'add' }).success).toBe(false);
    expect(EffectSchema.safeParse({ ...base, rolls: [] }).success).toBe(false);
    expect(EffectSchema.safeParse({ ...base, dice: undefined }).success).toBe(false);
    expect(EffectSchema.safeParse({ ...base, advantage: true }).success).toBe(false);
  });

  it('a reroll has no dice and only goes on saves', () => {
    const reroll = { type: 'roll_reaction', id: 'x', name: 'X', apply: 'reroll', advantage: true, against: ['charmed'], rolls: ['save'], reaction: true };
    expect(EffectSchema.safeParse(reroll).success).toBe(true);
    expect(EffectSchema.safeParse({ ...reroll, dice: '1d4' }).success).toBe(false);
    expect(EffectSchema.safeParse({ ...reroll, rolls: ['save', 'check'] }).success).toBe(false);
    expect(EffectSchema.safeParse({ ...reroll, against: [] }).success).toBe(false);
  });

  it('the sheet takes the die of the level of the source; a later one with the same id replaces', () => {
    const effect = { type: 'roll_reaction', id: 'x', name: 'X', resource: 'r', dice: { byLevel: Array.from({ length: 20 }, (_, i) => `${i + 1}d6`) }, apply: 'choose', rolls: ['check'], reaction: true };
    const sheet = derive({ adjustments: [{ id: 'a', name: 'Teste', effects: [{ ...effect, dice: '1d4' }, effect] }] });
    expect(sheet.rollReactions).toEqual([{ id: 'x', name: 'X', resourceId: 'r', dice: `${sheet.level}d6`, apply: 'choose', advantage: false, rolls: ['check'], reaction: true, source: expect.anything() as unknown }]);
  });
});

describe('reduceDamage', () => {
  it('takes the value from the largest part, halved if resisted and doubled if vulnerable', () => {
    expect(reduceDamage(12, [part('slashing', 9), part('fire', 3)], 4)).toEqual({ total: 8, parts: [part('slashing', 5), part('fire', 3)] });
    expect(reduceDamage(6, [part('fire', 6, { resisted: true })], 5).total).toBe(4);
    expect(reduceDamage(16, [part('cold', 16, { vulnerable: true })], 3).total).toBe(10);
  });

  it('never below 0, and immune damage stays 0', () => {
    expect(reduceDamage(3, [part('slashing', 3)], 6).total).toBe(0);
    expect(reduceDamage(0, [part('poison', 0, { resisted: true })], 6).total).toBe(0);
  });
});

describe('SRD curation', () => {
  const srd = loadSrdCompendium();
  it('Cutting Words uses the Bardic Inspiration die; Improve Fate 2d4 either way', () => {
    const lore = JSON.stringify(srd.subclasses.find((s) => s.id === 'college_of_lore'));
    expect(lore).toContain('"type":"roll_reaction","id":"cutting_words","name":"Cutting Words","resource":"bardic_inspiration"');
    expect(lore).toContain('"apply":"subtract","rolls":["attack","check","damage"],"reaction":true');
    const fate = JSON.stringify(srd.feats.find((f) => f.id === 'boon_of_fate'));
    expect(fate).toContain('"type":"roll_reaction","id":"improve_fate","name":"Improve Fate","resource":"improve_fate","dice":"2d4","apply":"choose","rolls":["attack","check","save"]');
  });

  it('Countercharm (Bard 7): the Reaction rerolls a failed save against Charmed or Frightened with Advantage', () => {
    const bard = JSON.stringify(srd.classes.find((c) => c.id === 'bard'));
    expect(bard).toContain('"type":"roll_reaction","id":"countercharm","name":"Countercharm","apply":"reroll","advantage":true,"against":["charmed","frightened"],"rolls":["save"],"reaction":true');
  });
});
