import { randomUUID } from 'node:crypto';
import { loadSrdCompendium } from 'rules-engine';
import { describe, expect, it } from 'vitest';
import { SessionStateSchema, type IntentData } from '../../shared/protocol';
import { HostSession } from './executor';

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const PLAYER = { playerId: randomUUID(), displayName: 'Ana' };

function setup(monsterId = 'mage') {
  let index = 0;
  const session = new HostSession({ id: randomUUID(), name: 'Mesa' }, GM, {
    rng: { roll: (sides) => Math.min(sides, index++ % 2 === 0 ? 3 : 17) },
    now: () => 1763769600000,
    newId: randomUUID,
    monsterExists: id => compendium.creatures.some(c => c.id === id),
    assetExists: () => false,
    pruneSteps: steps => steps,
    itemProblems: () => [],
    characterSheet: () => undefined,
    monsterHpMax: id => compendium.creatures.find(c => c.id === id)?.hp.average,
    creature: id => compendium.creatures.find(c => c.id === id),
    item: () => undefined,
    spell: id => compendium.spells.find(spell => spell.id === id),
  });
  session.connect(PLAYER);
  session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Mesa', width: 20, height: 20 } });
  const mapId = session.state.activeMapId ?? '';
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Caster', position: { x: 0, y: 0 }, size: 'medium', monsterId, ownerIds: [PLAYER.playerId] } });
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Target', position: { x: 1000, y: 0 }, size: 'small', monsterId: 'goblin_warrior' } });
  const caster = Object.values(session.state.tokens).find(t => t.name === 'Caster')?.id ?? '';
  const target = Object.values(session.state.tokens).find(t => t.name === 'Target')?.id ?? '';
  function cast(spellId: string, extras: Omit<IntentData<'monster.cast'>, 'tokenId' | 'spellId'> = {}, playerId = GM.playerId) {
    return session.handle(playerId, { kind: 'monster.cast', data: { tokenId: caster, spellId, ...extras } }).result;
  }
  return { session, caster, target, cast };
}

describe('NPC spell immediate resolution', () => {
  it('spends one statblock use and resolves the selected initial save with the NPC casting data', () => {
    const t = setup();
    expect(t.cast('fireball', { effects: [{ part: 0, targetTokenIds: [t.target] }] }).status).toBe('applied');
    const cast = t.session.state.chat.findLast(entry => entry.kind === 'spell_cast');
    const save = t.session.state.chat.findLast(entry => entry.kind === 'save_roll');
    expect(cast).toMatchObject({ tokenId: t.caster, effect: { saveDc: 14, parts: [{ damage: [{ dice: '9d6', type: 'fire' }] }] } });
    expect(save).toMatchObject({ actorName: 'Caster', dc: 14, results: [{ targetName: 'Target', success: true }] });
    expect(t.session.state.tokens[t.caster]?.uses.spent).toEqual({ spell_fireball: 1 });
    expect(SessionStateSchema.safeParse(t.session.state).success).toBe(true);
  });
  it('resolves a spell attack with the selected advantage mode', () => {
    const t = setup('adult_red_dragon');
    expect(t.cast('scorching_ray', { effects: [{ part: 0, targetTokenIds: [t.target], advantage: true }] }).status).toBe('applied');
    expect(t.session.state.chat.findLast(entry => entry.kind === 'attack_roll')).toMatchObject({ attackerName: 'Caster', mode: 'advantage', modifier: 12 });
  });
  it('rejects invalid parts and targets without modifying the state', () => {
    const t = setup();
    const before = t.session.state;
    expect(t.cast('fireball', { effects: [{ part: 1, targetTokenIds: [t.target] }] }).status).toBe('rejected');
    expect(t.session.state).toBe(before);
    expect(t.cast('fireball', { effects: [{ part: 0, targetTokenIds: [randomUUID()] }] }).status).toBe('rejected');
    expect(t.session.state).toBe(before);
    expect(t.cast('fireball', { effects: [{ part: 0, targetTokenIds: [t.target, t.target] }] }).status).toBe('rejected');
    expect(t.session.state).toBe(before);
  });
  it('rejects hidden targets from an owner and targets on another map even from the GM', () => {
    const t = setup();
    const effects = [{ part: 0, targetTokenIds: [t.target] }];
    t.session.handle(GM.playerId, { kind: 'token.hidden', data: { tokenId: t.target, hidden: true } });
    const hidden = t.session.state;
    expect(t.cast('fireball', { effects }, PLAYER.playerId).status).toBe('rejected');
    expect(t.session.state).toBe(hidden);
    t.session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Other', width: 20, height: 20 } });
    const nextMap = Object.values(t.session.state.maps).find(map => map.name === 'Other')?.id ?? '';
    t.session.handle(GM.playerId, { kind: 'map.activate', data: { mapId: nextMap } });
    const before = t.session.state;
    expect(t.cast('fireball', { effects }).status).toBe('rejected');
    expect(t.session.state).toBe(before);
  });
  it('keeps multiple spells on the same statblock action deferred and spends once', () => {
    const t = setup('pit_fiend');
    const action = { actionId: 'hellfire_spellcasting', extraSpellIds: ['hold_monster'] };
    const before = t.session.state;
    expect(t.cast('fireball', { ...action, effects: [{ part: 0, targetTokenIds: [t.target] }] }).status).toBe('rejected');
    expect(t.session.state).toBe(before);
    expect(t.cast('fireball', action).status).toBe('applied');
    expect(t.session.state.chat.filter(entry => entry.kind === 'spell_cast')).toHaveLength(2);
    expect(t.session.state.tokens[t.caster]?.uses.spent).toEqual({ hellfire_spellcasting: 1 });
  });
  it('allows an owner who can see the target to resolve a spell, and not an unknown player', () => {
    const t = setup();
    const effects = [{ part: 0, targetTokenIds: [t.target] }];
    const before = t.session.state;
    const stranger = { playerId: randomUUID(), displayName: 'Intruso' };
    t.session.connect(stranger);
    expect(t.cast('fireball', { effects }, stranger.playerId).status).toBe('rejected');
    expect(t.session.state.tokens[t.caster]?.uses.spent).toEqual(before.tokens[t.caster]?.uses.spent);
    expect(t.cast('fireball', { effects }, PLAYER.playerId).status).toBe('applied');
  });
});
