import { randomUUID } from 'node:crypto';
import { loadSrdCompendium } from 'rules-engine';
import { CharacterSchema, type EffectInput } from 'rules-engine/schemas';
import { describe, expect, it } from 'vitest';
import paladin from '../../../packages/rules-engine/tests/fixtures/dragonborn-paladin-6.json';
import wizard from '../../../packages/rules-engine/tests/fixtures/elf-wizard-7.json';
import warlock from '../../../packages/rules-engine/tests/fixtures/goliath-warlock-5.json';
import bard from '../../../packages/rules-engine/tests/fixtures/halfling-bard-6.json';
import druid from '../../../packages/rules-engine/tests/fixtures/wood-elf-druid-3.json';
import { type ChatEntry, type Intent, type SessionCharacter, SessionStateSchema } from '../../shared/protocol';
import { characterSheet } from '../character-sheet';
import { HostSession, type IntentOutcome } from './executor';

/**
 * Recursos convertidos (nota 0111): Font of Inspiration, Wild Resurgence,
 * Nature Magician, Magical Cunning, Arcane Recovery, Natural Recovery, Free
 * Casting e Divine Sense, nos personagens de referência; o que eles ainda não
 * têm pelo nível entra por um ajuste do mestre com os efeitos do compêndio.
 */

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };

const applied = (o: IntentOutcome): boolean => o.result.status === 'applied';
const reason = (o: IntentOutcome): string | undefined => (o.result.status === 'rejected' ? o.result.message : undefined);

/** Os efeitos de uma característica do compêndio, por id e dono (a classe, subclasse ou talento). */
function featureEffects(owner: string, id: string): EffectInput[] {
  const all = [...compendium.classes, ...compendium.subclasses, ...compendium.feats] as unknown[];
  let found: EffectInput[] | undefined;
  const walk = (o: unknown, inside: boolean): void => {
    if (Array.isArray(o)) o.forEach((x) => { walk(x, inside); });
    else if (o !== null && typeof o === 'object') {
      const record = o as Record<string, unknown>;
      const here = inside || record.id === owner;
      if (here && record.id === id && typeof record.description === 'string') found = (record.effects ?? []) as EffectInput[];
      Object.values(record).forEach((v) => { walk(v, here); });
    }
  };
  walk(all, false);
  if (!found) throw new Error(`${owner}/${id}`);
  return found;
}

type Fixture = { character: { baseScores: SessionCharacter['baseScores']; steps: unknown } };

function table(fixture: Fixture, effects: EffectInput[] = []) {
  const queue: number[] = [];
  const session = new HostSession({ id: randomUUID(), name: 'Mesa' }, GM, {
    rng: { roll: (sides) => Math.min(sides, queue.shift() ?? 1) },
    now: () => 1763769600000,
    newId: randomUUID,
    monsterExists: (id) => compendium.creatures.some((c) => c.id === id),
    assetExists: () => false,
    pruneSteps: (s) => s,
    itemProblems: () => [],
    characterSheet: (c) => characterSheet(c, compendium).sheet ?? undefined,
    monsterHpMax: (id) => compendium.creatures.find((c) => c.id === id)?.hp.average,
    creature: (id) => compendium.creatures.find((c) => c.id === id),
    item: (id) => compendium.items.find((x) => x.id === id),
    spell: (id) => compendium.spells.find((s) => s.id === id),
  });
  session.connect(ANA);
  session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Mesa', width: 20, height: 20 } });
  const mapId = Object.keys(session.state.maps)[0] ?? '';
  session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Herói' } });
  const id = Object.keys(session.state.characters)[0] ?? '';
  session.handle(ANA.playerId, { kind: 'character.update', data: { characterId: id, baseScores: fixture.character.baseScores ?? undefined, steps: CharacterSchema.shape.steps.parse(fixture.character.steps) } });
  if (effects.length > 0) session.handle(GM.playerId, { kind: 'adjustment.add', data: { characterId: id, name: 'Teste', effects: effects as never } });
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Herói', position: { x: 0, y: 0 }, size: 'medium', characterId: id, ownerIds: [ANA.playerId] } });
  const character = (): SessionCharacter => session.state.characters[id] as SessionCharacter;
  const use = (featureId: string, extra: Partial<Extract<Intent, { kind: 'feature.use' }>['data']> = {}) => session.handle(ANA.playerId, { kind: 'feature.use', data: { characterId: id, featureId, ...extra } });
  const spend = (resourceId: string, amount = 1) => session.handle(ANA.playerId, { kind: 'resource.spend', data: { characterId: id, resourceId, amount } });
  const spendSlot = (level: number) => session.handle(ANA.playerId, { kind: 'spell_slot.spend', data: { characterId: id, slot: { level } } });
  const last = <K extends ChatEntry['kind']>(kind: K) => session.state.chat.findLast((e): e is Extract<ChatEntry, { kind: K }> => e.kind === kind);
  const sheet = () => characterSheet(character(), compendium).sheet;
  const valid = () => SessionStateSchema.safeParse(session.state).success;
  return { session, queue, id, character, use, spend, spendSlot, last, sheet, valid };
}

describe('HostSession: resources converted with spell slots (note 0111)', () => {
  it('Font of Inspiration: a spell slot buys back one Bardic Inspiration', () => {
    const t = table(bard as Fixture);
    expect(reason(t.use('font_of_inspiration', { slot: { level: 1 } }))).toBe('Font of Inspiration: nada a recuperar');
    t.spend('bardic_inspiration', 2);
    expect(reason(t.use('font_of_inspiration'))).toBe('Font of Inspiration: escolha o espaço de magia que paga');
    expect(applied(t.use('font_of_inspiration', { slot: { level: 2 } }))).toBe(true);
    expect(t.character().resourcesSpent.bardic_inspiration).toBe(1);
    expect(t.character().spellSlotsSpent.byLevel).toEqual({ '2': 1 });
    expect(t.last('feature_used')?.notes).toEqual(expect.arrayContaining(['Gastou um espaço de 2º círculo', 'Recuperou 1 uso(s)']));
    expect(t.valid()).toBe(true);
  });

  it('Divine Sense spends a Channel Divinity', () => {
    const t = table(paladin as Fixture);
    expect(applied(t.use('divine_sense'))).toBe(true);
    expect(t.character().resourcesSpent.channel_divinity).toBe(1);
    expect(t.last('feature_used')).toMatchObject({ featureName: 'Divine Sense', action: 'Ação Bônus', duration: '10 minutos' });
  });

  it('Wild Resurgence and Nature Magician: Wild Shape and spell slots both ways', () => {
    const t = table(druid as Fixture, [...featureEffects('druid', 'wild_resurgence'), ...featureEffects('druid', 'archdruid')]);
    // Com usos de Wild Shape: não.
    expect(reason(t.use('wild_resurgence', { slot: { level: 1 } }))).toBe('Wild Resurgence: Wild Shape: só sem usos de Wild Shape');
    // Um uso de Wild Shape vira um espaço de 1º círculo, uma vez por descanso longo.
    expect(applied(t.use('wild_resurgence_slot'))).toBe(true);
    expect(t.character().resourcesSpent).toMatchObject({ wild_shape: 1, wild_resurgence: 1 });
    expect(t.character().spellSlotsSpent.created).toEqual({ '1': 1 });
    expect(reason(t.use('wild_resurgence_slot'))).toBe('Wild Resurgence: restam 0 de 1');
    // Sem Wild Shape, um espaço devolve um uso.
    t.spend('wild_shape', 1);
    expect(applied(t.use('wild_resurgence', { slot: { level: 1 } }))).toBe(true);
    expect(t.character().resourcesSpent.wild_shape).toBe(1);
    // Nature Magician: cada uso de Wild Shape vale 2 círculos.
    expect(reason(t.use('nature_magician', { amount: 2 }))).toBe('Nature Magician: precisa de 2 uso(s) de Wild Shape e restam 1');
    expect(applied(t.use('nature_magician', { amount: 1 }))).toBe(true);
    expect(t.character().spellSlotsSpent.created).toEqual({ '1': 1, '2': 1 });
    expect(t.character().resourcesSpent.wild_shape).toBe(2);
    expect(t.valid()).toBe(true);
  });
});

describe('HostSession: spell slots recovered (note 0111)', () => {
  it('Magical Cunning: half the Pact Magic slots, rounded up', () => {
    const t = table(warlock as Fixture);
    expect(reason(t.use('magical_cunning'))).toBe('Magical Cunning: Nenhum espaço da Magia de Pacto gasto');
    t.session.handle(ANA.playerId, { kind: 'spell_slot.spend', data: { characterId: t.id, slot: 'pact' } });
    t.session.handle(ANA.playerId, { kind: 'spell_slot.spend', data: { characterId: t.id, slot: 'pact' } });
    expect(applied(t.use('magical_cunning'))).toBe(true);
    expect(t.character().spellSlotsSpent.pact).toBe(1);
    expect(t.last('feature_used')?.notes).toContain('Recuperou 1 espaço(s) da Magia de Pacto');
    expect(reason(t.use('magical_cunning'))).toBe('Magical Cunning: restam 0 de 1');
  });

  it('Arcane Recovery: only during a Short Rest, chosen slots up to half the Wizard level', () => {
    const t = table(wizard as Fixture);
    t.spendSlot(2);
    t.spendSlot(2);
    t.spendSlot(1);
    t.spendSlot(4);
    expect(reason(t.use('arcane_recovery', { slots: [2, 2] }))).toBe('Arcane Recovery: só durante um descanso curto');
    t.session.handle(GM.playerId, { kind: 'rest.start', data: { kind: 'short', characterIds: [t.id] } });
    expect(reason(t.use('arcane_recovery'))).toBe('Arcane Recovery: escolha os espaços para recuperar');
    expect(reason(t.use('arcane_recovery', { slots: [2, 2, 1] }))).toBe('Arcane Recovery: Os círculos somam 5; o limite é 4');
    expect(reason(t.use('arcane_recovery', { slots: [3] }))).toBe('Arcane Recovery: Nenhum espaço de 3º círculo gasto para recuperar');
    expect(applied(t.use('arcane_recovery', { slots: [2, 2] }))).toBe(true);
    expect(t.character().spellSlotsSpent.byLevel).toEqual({ '1': 1, '4': 1 });
    expect(t.character().resourcesSpent.arcane_recovery).toBe(1);
    expect(t.valid()).toBe(true);
  });

  it('Natural Recovery: a Circle Spell without a slot, once per Long Rest', () => {
    const t = table(druid as Fixture, featureEffects('circle_of_the_land', 'natural_recovery'));
    const sleep = t.sheet()?.spellcasting.castable.find((c) => c.spellId === 'sleep');
    expect(sleep?.free).toEqual({ resourceId: 'natural_recovery_spell' });
    expect(applied(t.session.handle(ANA.playerId, { kind: 'spell.cast', data: { characterId: t.id, spellId: 'sleep', using: 'free' } }))).toBe(true);
    expect(t.character().resourcesSpent.natural_recovery_spell).toBe(1);
    expect(t.character().spellSlotsSpent.byLevel).toEqual({});
  });

  it('Free Casting: a d4 equal to the slot level keeps the slot', () => {
    const t = table(wizard as Fixture, featureEffects('boon_of_spell_recall', 'free_casting'));
    const cast = (level: number) => t.session.handle(ANA.playerId, { kind: 'spell.cast', data: { characterId: t.id, spellId: 'magic_missile', using: { slot: { level } } } });
    t.queue.push(2);
    expect(applied(cast(2))).toBe(true);
    expect(t.character().spellSlotsSpent.byLevel).toEqual({});
    expect(t.last('spell_cast')?.notes).toContain('Teste: d4 = 2, o espaço não é gasto');
    t.queue.push(3);
    expect(applied(cast(1))).toBe(true);
    expect(t.character().spellSlotsSpent.byLevel).toEqual({ '1': 1 });
    expect(t.last('spell_cast')?.notes).toContain('Teste: d4 = 3');
    expect(t.last('spell_cast')?.slotRefundDie).toEqual({ sides: 4, value: 3 });
  });
});
