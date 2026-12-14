import { randomUUID } from 'node:crypto';
import { loadSrdCompendium } from 'rules-engine';
import { describe, expect, it } from 'vitest';
import { type ChatEntry, SessionStateSchema } from '../../shared/protocol';
import { HostSession, type IntentOutcome } from './executor';

/** Ações de monstro que conjuram uma magia do compêndio (nota 0096): Frightful Presence, Divine Aid, Misty Step. */

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const applied = (o: IntentOutcome): boolean => o.result.status === 'applied';
const reason = (o: IntentOutcome): string | undefined => (o.result.status === 'rejected' ? o.result.message : undefined);
type Cast = Extract<ChatEntry, { kind: 'spell_cast' }>;

function table() {
  const session = new HostSession({ id: randomUUID(), name: 'Mesa' }, GM, {
    rng: { roll: (sides) => Math.min(sides, 10) },
    now: () => 1763769600000,
    newId: randomUUID,
    monsterExists: (id) => compendium.creatures.some((c) => c.id === id),
    assetExists: () => false,
    pruneSteps: (steps) => steps,
    itemProblems: () => [],
    characterSheet: () => undefined,
    monsterHpMax: (id) => compendium.creatures.find((c) => c.id === id)?.hp.average,
    creature: (id) => compendium.creatures.find((c) => c.id === id),
    item: () => undefined,
    spell: (id) => compendium.spells.find((s) => s.id === id),
  });
  session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Campo', width: 30, height: 30 } });
  const mapId = Object.keys(session.state.maps)[0] ?? '';
  const place = (name: string, monsterId: string) => {
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name, position: { x: 500, y: 500 }, size: 'medium', monsterId, ownerIds: [] } });
    return Object.values(session.state.tokens).find((t) => t.name === name)?.id ?? '';
  };
  const cast = (tokenId: string, spellId: string, actionId?: string) =>
    session.handle(GM.playerId, { kind: 'monster.cast', data: { tokenId, spellId, ...(actionId !== undefined ? { actionId } : {}) } });
  const last = () => session.state.chat.findLast((e): e is Cast => e.kind === 'spell_cast');
  const spent = (tokenId: string) => session.state.tokens[tokenId]?.uses.spent;
  return { session, place, cast, last, spent };
}

describe('HostSession: monster actions that cast spells (note 0096)', () => {
  it('Misty Step moves the caster once, rejects distant or occupied destinations without moving', () => {
    const t = table();
    const mage = t.place('Mago', 'mage');
    const other = t.place('Outro', 'mage');
    expect(applied(t.cast(mage, 'misty_step', 'misty_step'))).toBe(true);
    const entryId = t.last()?.id ?? '';
    const use = (id: string, x: number, y: number) => t.session.handle(GM.playerId, {
      kind: 'spell.effect', data: { entryId, part: 0, targetTokenIds: [id], destination: { x, y } },
    });
    expect(applied(use(other, 600, 500))).toBe(false);
    expect(applied(use(mage, 1200, 500))).toBe(false);
    expect(applied(use(mage, 500, 500))).toBe(false);
    expect(t.session.state.tokens[mage]?.position).toEqual({ x: 500, y: 500 });
    expect(applied(use(mage, 1000, 500))).toBe(true);
    expect(t.session.state.tokens[mage]?.position).toEqual({ x: 1000, y: 500 });
    expect(t.session.state.chat.findLast(e=>e.kind==='spell_applied')).toMatchObject({teleportAnimation:true,results:[{targetTokenId:mage}]});
    expect(applied(use(mage, 1100, 500))).toBe(false);
    expect(SessionStateSchema.safeParse(t.session.state).success).toBe(true);
  });

  it('Frightful Presence casts Fear with the DC of the action and spends the legendary action', () => {
    const t = table();
    const dragon = t.place('Dragão', 'adult_white_dragon');
    expect(applied(t.cast(dragon, 'fear', 'frightful_presence'))).toBe(true);
    expect(t.last()).toMatchObject({ tokenId: dragon, spellName: 'Fear', notes: ['Por Frightful Presence'], effect: { ability: 'cha', saveDc: 14 } });
    expect(t.spent(dragon)).toMatchObject({ frightful_presence: 1 });
    // Uma vez até o início do próximo turno.
    expect(reason(t.cast(dragon, 'fear', 'frightful_presence'))).toMatch(/sem usos/);
    expect(SessionStateSchema.safeParse(t.session.state).success).toBe(true);
  });

  it('Divine Aid picks one of its spells with the Spellcasting numbers; a spell of another action needs the action', () => {
    const t = table();
    const priest = t.place('Sacerdote', 'priest');
    expect(applied(t.cast(priest, 'healing_word', 'divine_aid'))).toBe(true);
    expect(t.spent(priest)).toMatchObject({ divine_aid: 1 });
    expect(reason(t.cast(priest, 'healing_word'))).toBe('Sacerdote não conjura essa magia');
    expect(reason(t.cast(priest, 'fireball', 'divine_aid'))).toBe('Sacerdote não conjura essa magia por essa ação');
    const mage = t.place('Mago', 'mage');
    for (let i = 0; i < 3; i++) expect(applied(t.cast(mage, 'misty_step', 'misty_step'))).toBe(true);
    expect(reason(t.cast(mage, 'misty_step', 'misty_step'))).toMatch(/sem usos/);
  });
});
