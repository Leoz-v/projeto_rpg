import { randomUUID } from 'node:crypto';
import { type Effect, loadSrdCompendium } from 'rules-engine';
import { CharacterSchema } from 'rules-engine/schemas';
import { describe, expect, it } from 'vitest';
import orcBarbarian from '../../../packages/rules-engine/tests/fixtures/orc-barbarian-5.json';
import { type ChatEntry, type PendingZeroHp, type SessionCharacter, SessionStateSchema } from '../../shared/protocol';
import { characterSheet } from '../character-sheet';
import { HostSession, type IntentOutcome } from './executor';

/**
 * Usos ao cair a 0 PV (nota 0089). Grok (Orc Bárbaro 5, 50 PV, salvaguarda de
 * CON +5) tem o Relentless Endurance da espécie e a Rage; a Relentless Rage
 * (nível 11) vem por ajuste, com os campos que a validação preencheria.
 */

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };
const CARLA = { playerId: randomUUID(), displayName: 'Carla' };

const applied = (o: IntentOutcome): boolean => o.result.status === 'applied';
const reason = (o: IntentOutcome): string | undefined => (o.result.status === 'rejected' ? o.result.message : undefined);

const RELENTLESS_RAGE = [
  { type: 'resource', id: 'relentless_rage', name: 'Relentless Rage (usos até o descanso)', max: 20, recharge: 'short_rest' },
  { type: 'zero_hp', id: 'relentless_rage', name: 'Relentless Rage', resource: 'relentless_rage', hp: { perLevel: 2 }, save: { ability: 'con', dc: 10, step: 5 }, whileFeature: 'rage' },
];

function table(effects: unknown[] = []) {
  const queue: number[] = [];
  const session = new HostSession({ id: randomUUID(), name: 'Forte' }, GM, {
    rng: { roll: (sides) => Math.min(sides, queue.shift() ?? 10) },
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
  session.connect(CARLA);
  session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Grok' } });
  const id = Object.keys(session.state.characters)[0] ?? '';
  const { character } = orcBarbarian as unknown as { character: { baseScores: SessionCharacter['baseScores']; steps: unknown } };
  session.handle(ANA.playerId, { kind: 'character.update', data: { characterId: id, baseScores: character.baseScores ?? undefined, steps: CharacterSchema.shape.steps.parse(character.steps) } });
  if (effects.length > 0) session.handle(GM.playerId, { kind: 'adjustment.add', data: { characterId: id, name: 'Nível 11', effects: effects as Effect[] } });
  const char = (): SessionCharacter => session.state.characters[id] as SessionCharacter;
  const last = <K extends ChatEntry['kind']>(kind: K) => session.state.chat.findLast((e): e is Extract<ChatEntry, { kind: K }> => e.kind === kind);
  const damage = (amount: number) => session.handle(GM.playerId, { kind: 'hp.change', data: { target: { characterId: id }, change: { kind: 'damage', amount } } });
  const waiting = (): PendingZeroHp[] => Object.values(session.state.pendingZeroHp);
  const resolve = (featureId?: string, who = ANA.playerId) =>
    session.handle(who, { kind: 'zero_hp.resolve', data: { pendingId: waiting()[0]?.id ?? randomUUID(), ...(featureId !== undefined ? { featureId } : {}) } });
  const unconscious = () => char().conditions.active.some((c) => c.condition === 'unconscious');
  const valid = () => SessionStateSchema.safeParse(session.state).success;
  return { session, queue, id, char, last, damage, waiting, resolve, unconscious, valid };
}

describe('HostSession: dropping to 0 HP (note 0089)', () => {
  it('Relentless Endurance: drops to 1 HP instead, once per Long Rest', () => {
    const t = table();
    t.damage(50);
    expect(t.unconscious()).toBe(true);
    expect(t.waiting()).toMatchObject([{ characterId: t.id, characterName: 'Grok', options: [{ featureId: 'relentless_endurance', name: 'Relentless Endurance' }], restore: [] }]);
    expect(applied(t.resolve('relentless_endurance'))).toBe(true);
    expect(t.char().hp.damage).toBe(49);
    expect(t.unconscious()).toBe(false);
    expect(t.char().resourcesSpent['relentless_endurance']).toBe(1);
    expect(t.char().deathSaves).toMatchObject({ successes: 0, failures: 0 });
    expect(t.last('zero_hp')).toMatchObject({ characterName: 'Grok', featureName: 'Relentless Endurance', used: true, hp: 1 });
    expect(t.waiting()).toEqual([]);
    // Sem usos, a próxima queda não espera.
    t.damage(1);
    expect(t.waiting()).toEqual([]);
    expect(t.valid()).toBe(true);
  });

  it('declining leaves the character at 0 HP; the next HP change ends the wait', () => {
    const t = table();
    t.damage(50);
    expect(applied(t.resolve())).toBe(true);
    expect(t.last('zero_hp')).toMatchObject({ used: false });
    expect(t.char().hp.damage).toBe(50);
    expect(t.char().resourcesSpent['relentless_endurance']).toBeUndefined();
    // Outra queda, e depois dano com 0 PV: a janela fecha.
    t.session.handle(GM.playerId, { kind: 'hp.change', data: { target: { characterId: t.id }, change: { kind: 'healing', amount: 5 } } });
    t.damage(5);
    expect(t.waiting()).toHaveLength(1);
    t.damage(1);
    expect(t.waiting()).toEqual([]);
    expect(reason(t.resolve('relentless_endurance'))).toBe('Não há mais o que decidir: os PV já mudaram');
  });

  it('killed outright, or already at 0, there is nothing to use', () => {
    const t = table();
    // 50 até 0 e mais 50 (o máximo): morte instantânea.
    t.damage(100);
    expect(t.char().deathSaves.dead).toBe(true);
    expect(t.waiting()).toEqual([]);
  });

  it('only the owner or the GM decides', () => {
    const t = table();
    t.damage(50);
    expect(t.resolve('relentless_endurance', CARLA.playerId).result.status).toBe('rejected');
    expect(reason(t.resolve('second_wind'))).toBe('Este uso não vale nesta queda');
    expect(applied(t.resolve('relentless_endurance', GM.playerId))).toBe(true);
  });

  it('records the exact kept d20, rerolled face, bonus and penalty in a recovery save', () => {
    const t = table([
      ...RELENTLESS_RAGE,
      { type: 'd20_rule', rule: 'reroll', on: 1, target: 'save.con' },
      { type: 'd20_bonus', dice: '1d8', target: 'save.con' },
      { type: 'd20_bonus', dice: '1d4', target: 'save.con', subtract: true },
    ]);
    expect(applied(t.session.handle(ANA.playerId, { kind: 'feature.use', data: { characterId: t.id, featureId: 'rage' } }))).toBe(true);
    expect(applied(t.damage(50))).toBe(true);
    t.queue.push(1, 12, 6, 2);
    expect(applied(t.resolve('relentless_rage'))).toBe(true);
    expect(t.queue).toEqual([]);
    expect(t.last('zero_hp')).toMatchObject({ hp: 10, save: {
      dice: [12], natural: 12, total: 21, success: true,
      modifierDice: [
        { rolls: [{ sides: 8, value: 6 }], subtract: false },
        { rolls: [{ sides: 4, value: 2 }], subtract: true },
      ],
      diceTerms: [
        { sides: 20, count: 1, total: 12, results: [{ face: 12, status: 'kept' }, { face: 1, status: 'rerolled' }] },
        { sides: 8, sign: 1, results: [{ face: 6, status: 'kept' }] },
        { sides: 4, sign: -1, results: [{ face: 2, status: 'kept' }] },
      ],
    } });
    expect(t.valid()).toBe(true);
  });

  it('Relentless Rage: only while raging; a CON save, HP twice the level, the Rage comes back, and the DC grows', () => {
    const t = table(RELENTLESS_RAGE);
    // Sem a Rage, só o Relentless Endurance.
    t.damage(50);
    expect(t.waiting()[0]?.options.map((o) => o.featureId)).toEqual(['relentless_endurance']);
    t.resolve();
    t.session.handle(GM.playerId, { kind: 'hp.change', data: { target: { characterId: t.id }, change: { kind: 'healing', amount: 50 } } });
    t.session.handle(ANA.playerId, { kind: 'feature.use', data: { characterId: t.id, featureId: 'rage' } });
    expect(t.char().adjustments.some((a) => a.feature?.id === 'rage')).toBe(true);
    t.damage(50);
    // Inconsciente, a Rage acabou; a espera a guarda.
    expect(t.char().adjustments.some((a) => a.feature?.id === 'rage')).toBe(false);
    expect(t.waiting()[0]).toMatchObject({ options: [{ featureId: 'relentless_endurance' }, { featureId: 'relentless_rage', dc: 10 }], restore: [{ feature: { id: 'rage' } }] });
    // 6 + 5 = 11 contra CD 10: 2 × 5 = 10 PV, e a Rage volta.
    t.queue.push(6);
    expect(applied(t.resolve('relentless_rage'))).toBe(true);
    const recovery = t.last('zero_hp');
    if (!recovery) throw new Error('Missing zero-HP recovery');
    expect(recovery).toMatchObject({ featureName: 'Relentless Rage', save: { ability: 'con', dc: 10, total: 11, success: true }, hp: 10 });
    expect(t.last('condition_changed')).toMatchObject({ change: { kind: 'removed', condition: 'unconscious' }, revealWith: recovery.id });
    expect(t.char().hp.damage).toBe(40);
    expect(t.unconscious()).toBe(false);
    expect(t.char().adjustments.some((a) => a.feature?.id === 'rage')).toBe(true);
    // De novo: CD 15; 6 + 5 = 11 falha e gasta o uso.
    t.damage(10);
    expect(t.waiting()[0]?.options.find((o) => o.featureId === 'relentless_rage')).toMatchObject({ dc: 15 });
    t.queue.push(6);
    t.resolve('relentless_rage');
    expect(t.last('zero_hp')).toMatchObject({ save: { dc: 15, success: false }, notes: expect.arrayContaining(['Falhou: continua a 0 PV']) as unknown });
    expect(t.char().hp.damage).toBe(50);
    expect(t.char().resourcesSpent['relentless_rage']).toBe(2);
    expect(t.waiting()).toEqual([]);
    expect(t.valid()).toBe(true);
  });

  it('removing the character drops the wait', () => {
    const t = table();
    t.damage(50);
    t.session.handle(GM.playerId, { kind: 'character.remove', data: { characterId: t.id } });
    expect(t.waiting()).toEqual([]);
  });
});
