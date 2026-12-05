import { randomUUID } from 'node:crypto';
import { loadSrdCompendium } from 'rules-engine';
import { CharacterSchema } from 'rules-engine/schemas';
import { describe, expect, it } from 'vitest';
import fighter from '../../../packages/rules-engine/tests/fixtures/dwarf-fighter-5.json';
import { type ChatEntry, type SessionCharacter, SessionStateSchema } from '../../shared/protocol';
import { characterSheet } from '../character-sheet';
import { HostSession, type IntentOutcome } from './executor';

/** As maldições dos monstros (nota 0137): o acerto ou a falha amaldiçoa; o Host bloqueia a cura e os descansos e tira PV máximos. */

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };

const applied = (o: IntentOutcome): boolean => o.result.status === 'applied';

type Fixture = { character: { baseScores: SessionCharacter['baseScores']; steps: unknown } };
const fixture = fighter as Fixture;

function table() {
  // Sem valor na fila, o dado rola 1.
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
  const heroId = Object.keys(session.state.characters)[0] ?? '';
  session.handle(ANA.playerId, { kind: 'character.update', data: { characterId: heroId, baseScores: fixture.character.baseScores ?? undefined, steps: CharacterSchema.shape.steps.parse(fixture.character.steps) } });
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Herói', position: { x: 0, y: 0 }, size: 'medium', characterId: heroId, ownerIds: [ANA.playerId] } });
  const monster = (name: string, monsterId: string, size: 'medium' | 'large' = 'medium') =>
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name, position: { x: 100, y: 0 }, size, monsterId } });
  const id = (name: string) => Object.values(session.state.tokens).find((t) => t.name === name)?.id ?? '';
  const hero = (): SessionCharacter => session.state.characters[heroId] as SessionCharacter;
  const curse = (afflictionId: string) => hero().conditions.afflictions?.find((a) => a.id === afflictionId);
  const last = <K extends ChatEntry['kind']>(kind: K) => session.state.chat.findLast((e): e is Extract<ChatEntry, { kind: K }> => e.kind === kind);
  /** O monstro acerta (20 no d20) e o dano rola 1 por dado. */
  const hit = (name: string, actionId: string, target = 'Herói') => {
    queue.push(15);
    return session.handle(GM.playerId, { kind: 'attack.make', data: { attacker: { tokenId: id(name), actionId }, targetTokenId: id(target), visibility: 'public' } });
  };
  const heal = (amount: number, as = ANA.playerId) => session.handle(as, { kind: 'hp.change', data: { target: { characterId: heroId }, change: { kind: 'healing', amount } } });
  const damage = (amount: number) => session.handle(GM.playerId, { kind: 'hp.change', data: { target: { characterId: heroId }, change: { kind: 'damage', amount } } });
  const dawn = () => session.handle(GM.playerId, { kind: 'items.dawn', data: {} });
  const rest = (kind: 'short' | 'long') => {
    session.handle(GM.playerId, { kind: 'rest.start', data: { kind, characterIds: [heroId] } });
    return session.handle(GM.playerId, { kind: 'rest.finish', data: {} });
  };
  const hpMax = () => characterSheet(hero(), compendium).sheet?.hpMax.total ?? 0;
  const valid = () => SessionStateSchema.safeParse(session.state).success;
  return { session, queue, heroId, monster, id, hero, curse, last, hit, heal, damage, dawn, rest, hpMax, valid };
}

describe('HostSession: monster curses (note 0137)', () => {
  it("Mummy Rot: no healing, the HP maximum drops each dawn and comes back after the curse ends and a Long Rest", () => {
    const t = table();
    t.monster('Múmia', 'mummy');
    expect(applied(t.hit('Múmia', 'rotting_fist'))).toBe(true);
    expect(t.curse('mummy_rot')).toEqual({ id: 'mummy_rot' });
    expect(t.last('affliction')).toMatchObject({ afflictionName: 'Mummy Rot', event: 'infected' });
    expect(t.last('affliction')?.notes).toContain('Não recupera PV');
    t.damage(20);
    const before = t.hero().hp.damage;
    t.heal(10);
    expect(t.hero().hp.damage).toBe(before);
    expect(t.last('affliction')).toMatchObject({ event: 'symptoms', notes: ['A cura não vale: 10 PV perdidos'] });
    // O mestre pela tela passa por cima.
    t.heal(5, GM.playerId);
    expect(t.hero().hp.damage).toBe(before - 5);
    const max = t.hpMax();
    t.queue.push(3, 4, 5);
    t.dawn();
    expect(t.curse('mummy_rot')).toEqual({ id: 'mummy_rot', maxHpLost: 12 });
    expect(t.hpMax()).toBe(max - 12);
    // Remove Curse acaba; os PV máximos só voltam no descanso longo.
    expect(applied(t.session.handle(ANA.playerId, { kind: 'affliction.end', data: { target: { characterId: t.heroId }, afflictionId: 'mummy_rot', spellId: 'remove_curse' } }))).toBe(true);
    expect(t.curse('mummy_rot')).toBeUndefined();
    expect(t.hpMax()).toBe(max - 12);
    t.rest('long');
    expect(t.hpMax()).toBe(max);
    expect(t.valid()).toBe(true);
  });

  it('Rakshasa: no benefit from Short or Long Rests', () => {
    const t = table();
    t.monster('Rakshasa', 'rakshasa');
    t.hit('Rakshasa', 'cursed_touch');
    expect(t.curse('rakshasa_curse')).toEqual({ id: 'rakshasa_curse' });
    t.damage(10);
    t.rest('long');
    expect(t.hero().hp.damage).toBeGreaterThan(0);
    expect(t.last('rest')?.notes).toContain('Herói: sem os benefícios do descanso (Rakshasa Curse)');
  });

  it('Incubus: the curse ends when the incubus dies, or at dawn', () => {
    const t = table();
    t.monster('Íncubo', 'incubus');
    t.hit('Íncubo', 'restless_touch');
    expect(t.curse('incubus_curse')).toEqual({ id: 'incubus_curse', from: t.id('Íncubo') });
    t.rest('short');
    expect(t.last('rest')?.notes).toContain('Herói: sem os benefícios do descanso (Restless Touch)');
    t.session.handle(GM.playerId, { kind: 'token.dead', data: { tokenId: t.id('Íncubo'), dead: true } });
    expect(t.curse('incubus_curse')).toBeUndefined();
    expect(t.last('affliction')).toMatchObject({ event: 'ended', notes: ['O monstro que amaldiçoou morreu'] });
    t.session.handle(GM.playerId, { kind: 'token.dead', data: { tokenId: t.id('Íncubo'), dead: false } });
    t.hit('Íncubo', 'restless_touch');
    t.dawn();
    expect(t.curse('incubus_curse')).toBeUndefined();
    expect(t.last('affliction')?.notes).toEqual(['Passaram as 24 horas']);
  });

  it('Aboleth: the Mucus Cloud only works underwater; the cursed creature heals only underwater', () => {
    const t = table();
    t.monster('Aboleth', 'aboleth', 'large');
    const turnEnd = () => {
      t.session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [t.id('Aboleth')] } });
      t.session.handle(GM.playerId, { kind: 'combat.next', data: {} });
      t.session.handle(GM.playerId, { kind: 'combat.end', data: {} });
    };
    turnEnd();
    expect(t.last('save_roll')).toBeUndefined();
    t.session.handle(GM.playerId, { kind: 'token.underwater', data: { tokenIds: [t.id('Aboleth')], underwater: true } });
    turnEnd();
    expect(t.last('save_roll')).toMatchObject({ ability: 'con', dc: 14, results: [{ success: false }] });
    expect(t.curse('aboleth_mucus')).toEqual({ id: 'aboleth_mucus' });
    t.damage(10);
    t.heal(5);
    expect(t.hero().hp.damage).toBe(10);
    t.session.handle(GM.playerId, { kind: 'token.underwater', data: { tokenIds: [t.id('Herói')], underwater: true } });
    t.heal(5);
    expect(t.hero().hp.damage).toBe(5);
  });

  it('a monster target only gets a note for the GM', () => {
    const t = table();
    t.monster('Múmia', 'mummy');
    t.monster('Goblin', 'goblin_warrior');
    t.hit('Múmia', 'rotting_fist', 'Goblin');
    expect(t.last('hazard_applied')).toMatchObject({ hazardName: 'Mummy Rot', notes: ['Goblin: amaldiçoado (o mestre conduz nos monstros)'] });
  });
});
