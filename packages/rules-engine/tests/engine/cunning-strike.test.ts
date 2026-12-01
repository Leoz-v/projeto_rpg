import { describe, expect, it } from 'vitest';
import { type AttackRider, chosenRiderProblems, ridersOnHit } from '../../src/engine/attack-riders';
import type { DerivedSheet } from '../../src/engine/types';
import type { CharacterInput } from '../../src/schemas/character';
import { EffectSchema } from '../../src/schemas/effect';
import { loadSrdCompendium } from '../../src/srd';
import tieflingRogue from '../fixtures/tiefling-rogue-5.json';
import { derive } from './helpers';

/** Opções do dano extra (Cunning Strike, Devious Strikes) e marcas (Quivering Palm): docs/effects-spec.md 3.30 e 3.35, nota 0085. */

type Fixture = { character: Pick<CharacterInput, 'steps' | 'baseScores'>; inventory: { items: { instanceId: string; itemId: string; equipped?: boolean }[] } };
const rogue = tieflingRogue as unknown as Fixture;
const rogueSheet = (extra: { items?: { instanceId: string; itemId: string }[]; adjustments?: unknown[] } = {}): DerivedSheet =>
  derive({ steps: rogue.character.steps, baseScores: rogue.character.baseScores, inventory: { items: [...rogue.inventory.items, ...(extra.items ?? [])] }, adjustments: extra.adjustments ?? [] });
const sneakOf = (sheet: DerivedSheet, instanceId = 'rapier'): AttackRider | undefined => sheet.attacks.find((a) => a.instanceId === instanceId)?.riders.find((r) => r.id === 'sneak_attack');
const KIT = { instanceId: 'kit', itemId: 'poisoners_kit' };
const NONE = new Set<string>();

describe('rider_option and marks (schema)', () => {
  it('validates options, the limit, the mark part and a marked feature', () => {
    const option = { type: 'rider_option', rider: 'sneak_attack', id: 'trip', name: 'Trip', dice: 1, parts: [{ kind: 'save', ability: 'dex', dc: { ability: 'dex' }, conditions: ['prone'], maxSize: 'large' }] };
    expect(EffectSchema.safeParse(option).success).toBe(true);
    expect(EffectSchema.safeParse({ ...option, requires: { item: 'poisoners_kit' } }).success).toBe(true);
    // 0: a opção não custa dados (os efeitos do Brutal Strike; nota 0105).
    expect(EffectSchema.safeParse({ ...option, dice: 0 }).success).toBe(true);
    expect(EffectSchema.safeParse({ ...option, dice: -1 }).success).toBe(false);
    expect(EffectSchema.safeParse({ ...option, parts: [] }).success).toBe(false);
    expect(EffectSchema.safeParse({ type: 'rider_option_limit', rider: 'sneak_attack', max: 2 }).success).toBe(true);
    expect(EffectSchema.safeParse({ type: 'rider_option_limit', rider: 'sneak_attack', max: 0 }).success).toBe(false);
    const use = { type: 'feature_use', id: 'palm', name: 'Palma', targets: 'one' };
    expect(EffectSchema.safeParse({ ...use, onHit: { attacks: 'unarmed' }, parts: [{ kind: 'mark', id: 'palm' }] }).success).toBe(true);
    expect(EffectSchema.safeParse({ ...use, marked: 'palm', parts: [{ kind: 'save', ability: 'con', dc: { ability: 'wis' }, until: 'target_turn_end' }] }).success).toBe(true);
    expect(EffectSchema.safeParse({ ...use, parts: [{ kind: 'condition', conditions: ['blinded'], until: 'target_turn_end' }] }).success).toBe(false);
  });
});

describe('Cunning Strike on the sheet (Rogue 5)', () => {
  it('Sneak Attack lists Poison, Trip and Withdraw, one per attack, at DC 8 + DEX + proficiency', () => {
    const sneak = sneakOf(rogueSheet());
    expect(sneak?.dice).toBe('3d6');
    expect(sneak?.options?.max).toBe(1);
    expect(sneak?.options?.list.map((o) => [o.id, o.dice, o.available])).toEqual([
      ['poison', 1, false],
      ['trip', 1, true],
      ['withdraw', 1, true],
    ]);
    // 8 + 4 (DES) + 3 (proficiência).
    expect(sneak?.options?.list.find((o) => o.id === 'trip')?.parts).toEqual([{ kind: 'save', ability: 'dex', dc: 15, onSuccess: 'none', conditions: ['prone'], endsOnDamage: false, maxSize: 'large' }]);
    expect(sneak?.options?.list.find((o) => o.id === 'poison')?.requires).toEqual({ itemId: 'poisoners_kit', name: "Poisoner's Kit" });
    expect(sneak?.options?.list.find((o) => o.id === 'trip')?.source.name).toBe('Cunning Strike (Rogue)');
  });

  it("Poison is available with a Poisoner's Kit in the inventory", () => {
    expect(sneakOf(rogueSheet({ items: [KIT] }))?.options?.list.find((o) => o.id === 'poison')?.available).toBe(true);
  });

  it('the limit is the largest rider_option_limit', () => {
    const limit = (max: number) => ({ id: `l${String(max)}`, name: 'Limite', effects: [{ type: 'rider_option_limit', rider: 'sneak_attack', max }] });
    expect(sneakOf(rogueSheet({ adjustments: [limit(3), limit(2)] }))?.options?.max).toBe(3);
  });

  it('a level 1 Rogue has Sneak Attack without options', () => {
    const steps = rogue.character.steps.filter((s, i) => s.kind !== 'class_level' || rogue.character.steps.findIndex((x) => x.kind === 'class_level') === i);
    const sheet = derive({ steps, baseScores: rogue.character.baseScores, inventory: rogue.inventory });
    expect(sneakOf(sheet)?.dice).toBe('1d6');
    expect(sneakOf(sheet)?.options).toBeUndefined();
  });
});

describe('SRD curation (Cunning Strike, Devious Strikes, Quivering Palm)', () => {
  const srd = loadSrdCompendium();
  const featureEffects = (list: typeof srd.classes, id: string) =>
    list.flatMap((c) => c.levels.flatMap((l) => l.grants.flatMap((g) => (g.kind === 'feature' && g.feature.id === id ? g.feature.effects : []))));

  it('Devious Strikes adds Daze (2), Knock Out (6) and Obscure (3); Improved Cunning Strike allows two', () => {
    const devious = featureEffects(srd.classes, 'devious_strikes');
    expect(devious.map((e) => (e.type === 'rider_option' ? [e.id, e.dice] : e.type))).toEqual([
      ['daze', 2],
      ['knock_out', 6],
      ['obscure', 3],
    ]);
    const knockOut = devious.find((e) => e.type === 'rider_option' && e.id === 'knock_out');
    expect(knockOut?.type === 'rider_option' && knockOut.parts[0]).toMatchObject({ kind: 'save', ability: 'con', conditions: ['unconscious'], endsOnDamage: true });
    const obscure = devious.find((e) => e.type === 'rider_option' && e.id === 'obscure');
    expect(obscure?.type === 'rider_option' && obscure.parts[0]).toMatchObject({ kind: 'save', ability: 'dex', conditions: ['blinded'], until: 'target_turn_end' });
    expect(featureEffects(srd.classes, 'improved_cunning_strike')).toEqual([{ type: 'rider_option_limit', rider: 'sneak_attack', max: 2 }]);
  });

  it('Quivering Palm marks on an unarmed hit for 4 Focus Points, and ends with a CON save for 10d12 Force', () => {
    const palm = featureEffects(srd.subclasses as unknown as typeof srd.classes, 'quivering_palm');
    expect(palm).toMatchObject([
      { type: 'feature_use', id: 'quivering_palm', cost: { resource: 'focus_points', amount: 4 }, onHit: { attacks: 'unarmed' }, parts: [{ kind: 'mark', id: 'quivering_palm' }] },
      { type: 'feature_use', id: 'quivering_palm_end', targets: 'one', marked: 'quivering_palm', parts: [{ kind: 'save', ability: 'con', dc: { ability: 'wis' }, damage: { dice: '10d12', type: 'force' }, onSuccess: 'half' }] },
    ]);
  });
});

describe('choosing and paying the options', () => {
  const twoOptions = { id: 'l', name: 'Limite', effects: [{ type: 'rider_option_limit', rider: 'sneak_attack', max: 3 }] };
  const sneak = sneakOf(rogueSheet({ adjustments: [twoOptions] }));
  const riders = sneak ? [sneak] : [];
  const pick = (...options: string[]) => [{ id: 'sneak_attack', options }];
  const target = { type: 'humanoid' as const, injured: false };

  it('checks unknown, repeated, too many, missing item and too costly', () => {
    expect(chosenRiderProblems(riders, pick('trip'), NONE)).toEqual([]);
    expect(chosenRiderProblems(riders, pick('fly'), NONE)).toEqual(['Sneak Attack não tem essa opção']);
    expect(chosenRiderProblems(riders, pick('trip', 'trip'), NONE)).toEqual(['Opção repetida']);
    expect(chosenRiderProblems(riders, pick('poison'), NONE)).toEqual(["Poison: precisa de Poisoner's Kit no inventário"]);
    const single = sneakOf(rogueSheet());
    expect(chosenRiderProblems(single ? [single] : [], pick('trip', 'withdraw'), NONE)).toEqual(['Sneak Attack: no máximo 1 opção(ões) por ataque']);
    const knockOut = { id: 'k', name: 'KO', effects: [{ type: 'rider_option', rider: 'sneak_attack', id: 'big', name: 'Grande', dice: 4, parts: [{ kind: 'note', text: 'x' }] }] };
    const costly = sneakOf(rogueSheet({ adjustments: [knockOut] }));
    expect(chosenRiderProblems(costly ? [costly] : [], pick('big'), NONE)).toEqual(['Sneak Attack: as opções custam 4 dado(s), mais do que os 3d6']);
    const colossus = { ...riders[0], id: 'colossus', options: undefined } as AttackRider;
    expect(chosenRiderProblems([colossus], [{ id: 'colossus', options: ['trip'] }], NONE)).toEqual(['Sneak Attack não tem opções']);
  });

  it('the options take their dice from the rider, down to none', () => {
    const one = ridersOnHit(riders, pick('trip'), { target, natural: 15, used: NONE });
    expect(one.applied.map((a) => [a.dice, a.options.map((o) => o.id)])).toEqual([['2d6', ['trip']]]);
    const all = ridersOnHit(riders, pick('trip', 'withdraw', 'poison'), { target, natural: 15, used: NONE });
    expect(all.applied[0]?.dice).toBe('0');
    const none = ridersOnHit(riders, [{ id: 'sneak_attack' }], { target, natural: 15, used: NONE });
    expect(none.applied.map((a) => [a.dice, a.options])).toEqual([['3d6', []]]);
  });
});
