import { randomUUID } from 'node:crypto';
import { loadSrdCompendium, monsterProficiencyBonus } from 'rules-engine';
import { describe, expect, it, vi } from 'vitest';
import { IntentSchema, SessionStateSchema } from '../../shared/protocol';
import { HostSession } from './executor';

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const OWNER = { playerId: randomUUID(), displayName: 'Ana' };
const STRANGER = { playerId: randomUUID(), displayName: 'Outra pessoa' };

function setup() {
  const creature = compendium.creatures.find(c => c.id === 'goblin_warrior');
  if (!creature) throw new Error('Missing Goblin Warrior');
  const creatureId = creature.id;
  const rng = { roll: vi.fn((sides: number) => sides) };
  const session = new HostSession({ id: randomUUID(), name: 'Mesa' }, GM, {
    rng, now: Date.now, newId: randomUUID,
    monsterExists: id => id === creature.id, monsterHpMax: id => id === creature.id ? creature.hp.average : undefined,
    creature: id => id === creature.id ? creature : undefined,
    assetExists: () => false, pruneSteps: steps => steps, itemProblems: () => [], characterSheet: () => undefined,
    item: () => undefined, spell: () => undefined,
  });
  session.connect(OWNER);
  session.connect(STRANGER);
  session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Mapa', width: 10, height: 10 } });
  const mapId = session.state.activeMapId ?? '';
  for (const [name, x] of [['A', 0], ['B', 100]] as const) {
    session.handle(GM.playerId, { kind: 'token.create', data: { name, mapId, position: { x, y: 0 }, size: 'small', monsterId: creature.id, ownerIds: [OWNER.playerId] } });
  }
  const a = Object.values(session.state.tokens).find(t => t.name === 'A')?.id ?? '';
  const b = Object.values(session.state.tokens).find(t => t.name === 'B')?.id ?? '';
  function current() {
    const hp = session.state.tokens[a]?.hp;
    if (!hp) throw new Error('Missing token HP');
    return hp;
  }
  function reset(mode: 'roll' | 'average', playerId = OWNER.playerId, expectedHp = current()) {
    return session.handle(playerId, { kind: 'monster.hp_reset', data: { tokenId: a, monsterId: creatureId, mode, expectedHp } }).result;
  }
  return { session, a, b, creature, rng, current, reset };
}

describe('NPC vitality header Host contract', () => {
  it('derives proficiency for fractional and high CRs in the rules engine', () => {
    expect([0, .125, .5, 1, 4, 5, 20, 21, 30].map(monsterProficiencyBonus)).toEqual([2, 2, 2, 2, 2, 3, 6, 7, 9]);
  });
  it('rolls the published formula once for the selected full-health NPC', () => {
    const t = setup();
    const beforeB = t.session.state.tokens[t.b];
    expect(t.reset('roll').status).toBe('applied');
    const entry = t.session.state.chat.findLast(e => e.kind === 'roll');
    expect(entry).toMatchObject({ formula: t.creature.hp.formula, visibility: 'gm' });
    if (entry?.kind !== 'roll') throw new Error('Missing roll');
    expect(t.current()).toEqual({ max: entry.total, damage: 0, temp: 0 });
    expect(t.session.state.tokens[t.b]).toBe(beforeB);
    expect(t.creature.hp.average).toBe(beforeB?.hp?.max);
    expect(SessionStateSchema.safeParse(t.session.state).success).toBe(true);
    expect(t.rng.roll).toHaveBeenCalled();
  });
  it('preserves injured current HP and temporary HP, and average applies the published full value', () => {
    const t = setup();
    t.session.handle(GM.playerId, { kind: 'hp.change', data: { target: { tokenId: t.a }, change: { kind: 'damage', amount: 3 } } });
    t.session.handle(GM.playerId, { kind: 'hp.change', data: { target: { tokenId: t.a }, change: { kind: 'temp', amount: 2 } } });
    const old = t.current();
    expect(t.reset('roll').status).toBe('applied');
    const rolled = t.current();
    expect(rolled.max - rolled.damage).toBe(old.max - old.damage);
    expect(rolled.temp).toBe(2);
    const draws = t.rng.roll.mock.calls.length;
    expect(t.reset('average').status).toBe('applied');
    expect(t.current()).toEqual({ max: t.creature.hp.average, damage: 0, temp: 2 });
    expect(t.rng.roll.mock.calls).toHaveLength(draws);
  });
  it('rejects non-owners and stale confirmations before rolling', () => {
    const t = setup();
    const old = t.current();
    expect(t.reset('roll', STRANGER.playerId).status).toBe('rejected');
    t.session.handle(GM.playerId, { kind: 'hp.change', data: { target: { tokenId: t.a }, change: { kind: 'damage', amount: 1 } } });
    const before = t.session.state;
    expect(t.reset('roll', OWNER.playerId, old).status).toBe('rejected');
    expect(t.session.state).toBe(before);
    expect(t.rng.roll).not.toHaveBeenCalled();
    expect(IntentSchema.safeParse({ kind: 'monster.hp_reset', data: {
      tokenId: t.a, monsterId: t.creature.id, mode: 'roll', expectedHp: t.current(), formula: '100d100',
    } }).success).toBe(false);
  });
});
