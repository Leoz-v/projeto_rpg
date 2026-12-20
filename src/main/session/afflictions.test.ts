import { randomUUID } from 'node:crypto';
import { loadSrdCompendium } from 'rules-engine';
import { CharacterSchema } from 'rules-engine/schemas';
import { describe, expect, it } from 'vitest';
import fighter from '../../../packages/rules-engine/tests/fixtures/dwarf-fighter-5.json';
import { type ChatEntry, type Intent, type SessionCharacter, SessionStateSchema } from '../../shared/protocol';
import { characterSheet } from '../character-sheet';
import { HostSession, type IntentOutcome } from './executor';

/** Maldições e contágios (nota 0133): o mestre expõe, o Host rola; o contágio corre no amanhecer, no descanso e no combate. */

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };

const applied = (o: IntentOutcome): boolean => o.result.status === 'applied';
const reason = (o: IntentOutcome): string | undefined => (o.result.status === 'rejected' ? o.result.message : undefined);

type Fixture = { character: { baseScores: SessionCharacter['baseScores']; steps: unknown } };
const fixture = fighter as Fixture;

function table() {
  // Sem valor na fila, o dado rola 1 (a salvaguarda falha); 20 passa.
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
  const ids: Record<string, string> = {};
  const hero = (name: string, x: number) => {
    const before = new Set(Object.keys(session.state.characters));
    session.handle(ANA.playerId, { kind: 'character.create', data: { name } });
    const id = Object.keys(session.state.characters).find((k) => !before.has(k)) ?? '';
    session.handle(ANA.playerId, { kind: 'character.update', data: { characterId: id, baseScores: fixture.character.baseScores ?? undefined, steps: CharacterSchema.shape.steps.parse(fixture.character.steps) } });
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name, position: { x, y: 0 }, size: 'medium', characterId: id, ownerIds: [ANA.playerId] } });
    ids[name] = id;
  };
  hero('Herói', 0);
  hero('Bia', 100);
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Goblin', position: { x: 500, y: 0 }, size: 'small', monsterId: 'goblin_warrior' } });
  const token = (name: string) => Object.values(session.state.tokens).find((t) => t.name === name)?.id ?? '';
  const character = (name = 'Herói'): SessionCharacter => session.state.characters[ids[name] ?? ''] as SessionCharacter;
  const state = (afflictionId: string, name = 'Herói') => character(name).conditions.afflictions?.find((a) => a.id === afflictionId);
  const last = <K extends ChatEntry['kind']>(kind: K) => session.state.chat.findLast((e): e is Extract<ChatEntry, { kind: K }> => e.kind === kind);
  const expose = (afflictionId: string, names: string[], extra: Partial<Extract<Intent, { kind: 'affliction.apply' }>['data']> = {}, as = GM.playerId) =>
    session.handle(as, { kind: 'affliction.apply', data: { afflictionId, targetTokenIds: names.map(token), ...extra } });
  const care = (afflictionId: string, careKind: 'ointment' | 'recuperate', as = ANA.playerId) =>
    session.handle(as, { kind: 'affliction.care', data: { target: { characterId: ids['Herói'] ?? '' }, afflictionId, care: careKind } });
  const end = (afflictionId: string, spellId?: string, as = ANA.playerId) =>
    session.handle(as, { kind: 'affliction.end', data: { target: { characterId: ids['Herói'] ?? '' }, afflictionId, ...(spellId ? { spellId } : {}) } });
  const dawn = () => session.handle(GM.playerId, { kind: 'items.dawn', data: {} });
  const longRest = (names = ['Herói']) => {
    session.handle(GM.playerId, { kind: 'rest.start', data: { kind: 'long', characterIds: names.map((n) => ids[n] ?? '') } });
    return session.handle(GM.playerId, { kind: 'rest.finish', data: {} });
  };
  const conditions = (name = 'Herói') => character(name).conditions.active.map((c) => c.condition);
  const valid = () => SessionStateSchema.safeParse(session.state).success;
  return { session, queue, ids, token, character, state, last, expose, care, end, dawn, longRest, conditions, valid };
}

describe('HostSession: curses and magical contagions (note 0133)', () => {
  it('Sight Rot: the failed save blinds; the ointment suppresses until dawn and three doses end it', () => {
    const t = table();
    expect(reason(t.expose('sight_rot', ['Herói'], {}, ANA.playerId))).toBe('Só o mestre pode fazer isso');
    expect(applied(t.expose('sight_rot', ['Herói', 'Goblin']))).toBe(true);
    expect(t.last('hazard_applied')?.notes).toEqual(['Goblin: só personagens pegam (o mestre conduz nos monstros)']);
    expect(t.last('save_roll')).toMatchObject({ label: 'Sight Rot', ability: 'con', dc: 15, results: [{ success: false }] });
    expect(t.state('sight_rot')).toEqual({ id: 'sight_rot' });
    expect(t.conditions()).toEqual(['blinded']);
    expect(applied(t.care('sight_rot', 'ointment'))).toBe(true);
    expect(t.conditions()).toEqual([]);
    expect(t.state('sight_rot')).toEqual({ id: 'sight_rot', suppressed: true, doses: 1 });
    expect(reason(t.care('sight_rot', 'ointment'))).toBe('Já suprimido até o próximo amanhecer');
    t.dawn();
    expect(t.conditions()).toEqual(['blinded']);
    t.care('sight_rot', 'ointment');
    t.dawn();
    expect(applied(t.care('sight_rot', 'ointment'))).toBe(true);
    expect(t.state('sight_rot')).toBeUndefined();
    expect(t.conditions()).toEqual([]);
    expect(t.last('affliction')).toMatchObject({ event: 'ended', afflictionName: 'Sight Rot' });
    expect(t.valid()).toBe(true);
  });

  it('a spell from the list ends it (the owner can use it); without a spell, only the GM', () => {
    const t = table();
    t.expose('sight_rot', ['Herói'], { noSave: true });
    expect(reason(t.end('sight_rot'))).toBe('Só o mestre pode fazer isso');
    expect(reason(t.end('sight_rot', 'remove_curse'))).toBe('Esta magia não acaba com Sight Rot');
    expect(applied(t.end('sight_rot', 'lesser_restoration'))).toBe(true);
    expect(t.conditions()).toEqual([]);
    expect(t.last('affliction')?.notes[0]).toBe('Acabou com Lesser Restoration');
    t.expose('sight_rot', ['Herói'], { noSave: true });
    expect(applied(t.end('sight_rot', undefined, GM.playerId))).toBe(true);
    expect(t.state('sight_rot')).toBeUndefined();
  });

  it('Cackle Fever incubates for 1d4 dawns, then locks one Exhaustion level until it ends', () => {
    const t = table();
    t.queue.push(3);
    t.expose('cackle_fever', ['Herói'], { noSave: true });
    expect(t.state('cackle_fever')).toEqual({ id: 'cackle_fever', incubating: 3 });
    expect(t.last('affliction')).toMatchObject({ event: 'infected', roll: { rolls: [{ sides: 4, value: 3 }], total: 3 } });
    t.dawn();
    t.dawn();
    expect(t.state('cackle_fever')?.incubating).toBe(1);
    expect(t.character().conditions.exhaustion).toBe(0);
    t.dawn();
    expect(t.state('cackle_fever')).toEqual({ id: 'cackle_fever' });
    expect(t.character().conditions).toMatchObject({ exhaustion: 1, exhaustionFrom: { contagion: 1 } });
    expect(t.last('affliction')).toMatchObject({ event: 'symptoms' });
    // O descanso longo não tira a Exaustão presa; a salvaguarda conta os sucessos.
    t.queue.push(20);
    expect(applied(t.longRest())).toBe(true);
    expect(t.character().conditions.exhaustion).toBe(1);
    expect(t.state('cackle_fever')?.successes).toBe(1);
    t.queue.push(20);
    t.longRest();
    t.queue.push(20);
    t.longRest();
    expect(t.state('cackle_fever')).toBeUndefined();
    expect(t.character().conditions).toMatchObject({ exhaustion: 0, afflictionGuard: [{ id: 'cackle_fever' }] });
    expect(t.character().conditions.exhaustionFrom).toBeUndefined();
    // Imune por ter vencido.
    t.expose('cackle_fever', ['Herói'], { noSave: true });
    expect(t.last('hazard_applied')?.notes).toEqual(['Herói: imune (venceu o contágio)']);
    expect(t.valid()).toBe(true);
  });

  it('Cackle Fever: damage that is not Psychic makes the creature laugh, Incapacitated until it saves', () => {
    const t = table();
    t.expose('cackle_fever', ['Herói'], { noSave: true });
    t.dawn();
    expect(t.character().conditions.exhaustion).toBe(1);
    // Uma queda de 10 ft (1d6 = 2) e, ao aplicar, o riso: 1d10 = 5 e o d20 = 1.
    t.queue.push(2);
    t.session.handle(GM.playerId, { kind: 'hazard.apply', data: { hazardId: 'falling', targetTokenIds: [t.token('Herói')], feet: 10 } });
    const fall = Object.values(t.session.state.proposals)[0];
    t.queue.push(5, 1);
    expect(applied(t.session.handle(GM.playerId, { kind: 'damage.apply', data: { proposalId: fall?.id ?? '' } }))).toBe(true);
    expect(t.last('save_roll')).toMatchObject({ label: 'Cackle Fever: o riso', dc: 13, results: [{ success: false, damage: { total: 5 } }] });
    expect(t.conditions()).toEqual(['prone', 'incapacitated']);
    expect(t.state('cackle_fever')?.laughing).toEqual({});
    // O dano Psíquico do riso não pede outra salvaguarda.
    const laugh = Object.values(t.session.state.proposals)[0];
    const saves = t.session.state.chat.filter((e) => e.kind === 'save_roll').length;
    t.session.handle(GM.playerId, { kind: 'damage.apply', data: { proposalId: laugh?.id ?? '' } });
    expect(t.session.state.chat.filter((e) => e.kind === 'save_roll')).toHaveLength(saves);
    // A iniciativa (a Vantagem e a Desvantagem do Incapacitado se anulam) e, no fim do turno, a salvaguarda: 20 passa.
    t.queue.push(10, 20);
    t.session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [t.token('Herói')] } });
    t.session.handle(GM.playerId, { kind: 'combat.next', data: {} });
    expect(t.conditions()).toEqual(['prone']);
    expect(t.state('cackle_fever')?.laughing).toBeUndefined();
    expect(t.last('affliction')).toMatchObject({ event: 'laughter_ended' });
    expect(t.last('affliction')?.notes[0]).toBe('CON 24 contra CD 13: sucesso');
    expect(t.valid()).toBe(true);
  });

  it('Cackle Fever spreads at the start of a turn within 10 feet; a success guards against that carrier until dawn', () => {
    const t = table();
    t.expose('cackle_fever', ['Herói'], { noSave: true });
    // A iniciativa da Bia (com Vantagem: 10 e 10) e a salvaguarda (20): resiste.
    t.queue.push(10, 10, 20);
    t.session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [t.token('Bia')] } });
    expect(t.last('save_roll')).toMatchObject({ label: 'Cackle Fever', dc: 10, results: [{ targetName: 'Bia', success: true }] });
    expect(t.character('Bia').conditions.afflictionGuard).toEqual([{ id: 'cackle_fever', from: t.token('Herói') }]);
    // No próximo turno dela, não rola de novo.
    const saves = t.session.state.chat.filter((e) => e.kind === 'save_roll').length;
    t.session.handle(GM.playerId, { kind: 'combat.next', data: {} });
    expect(t.session.state.chat.filter((e) => e.kind === 'save_roll')).toHaveLength(saves);
    t.session.handle(GM.playerId, { kind: 'combat.end', data: {} });
    // O amanhecer tira a proteção; a falha pega.
    t.dawn();
    expect(t.character('Bia').conditions.afflictionGuard).toBeUndefined();
    t.queue.push(10, 10, 1, 2);
    t.session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [t.token('Bia')] } });
    expect(t.state('cackle_fever', 'Bia')).toEqual({ id: 'cackle_fever', incubating: 2 });
    expect(t.valid()).toBe(true);
  });

  it('Sewer Plague halves Hit Dice and blocks the Long Rest; the dawn save trades Exhaustion and ends at 0', () => {
    const t = table();
    t.queue.push(1);
    t.expose('sewer_plague', ['Herói'], { noSave: true });
    t.dawn();
    expect(t.character().conditions.exhaustion).toBe(1);
    t.session.handle(GM.playerId, { kind: 'hp.change', data: { target: { characterId: t.ids['Herói'] ?? '' }, change: { kind: 'damage', amount: 20 } } });
    t.session.handle(GM.playerId, { kind: 'rest.start', data: { kind: 'short', characterIds: [t.ids['Herói'] ?? ''] } });
    t.queue.push(6);
    t.session.handle(ANA.playerId, { kind: 'hit_dice.spend', data: { characterId: t.ids['Herói'] ?? '', die: 10 } });
    expect(t.last('hit_die')).toMatchObject({ roll: 6, healed: 4, halved: true });
    t.session.handle(GM.playerId, { kind: 'rest.finish', data: {} });
    t.longRest();
    expect(t.character().hp.damage).toBe(16);
    expect(t.character().conditions.exhaustion).toBe(1);
    expect(t.last('rest')?.notes.join(' ')).toContain('Restlessness');
    // O amanhecer: a falha dá Exaustão; o sucesso tira e acaba no 0.
    t.dawn();
    expect(t.character().conditions.exhaustion).toBe(2);
    t.queue.push(20);
    t.dawn();
    expect(t.character().conditions.exhaustion).toBe(1);
    t.queue.push(20);
    t.dawn();
    expect(t.character().conditions.exhaustion).toBe(0);
    expect(t.state('sewer_plague')).toBeUndefined();
    expect(t.session.state.chat.findLast(e => e.kind === 'affliction' && e.event === 'fight'))
      .toMatchObject({ roll: { rolls: [{ sides: 20, value: 20 }] } });
    expect(t.last('affliction')).not.toHaveProperty('roll');
    expect(t.valid()).toBe(true);
  });

  it('recuperation: three days and a DC 15 save give Advantage until dawn', () => {
    const t = table();
    t.expose('sewer_plague', ['Herói'], { noSave: true });
    expect(reason(t.care('sewer_plague', 'recuperate'))).toBe('Só o mestre pode fazer isso');
    t.queue.push(20);
    expect(applied(t.care('sewer_plague', 'recuperate', GM.playerId))).toBe(true);
    expect(t.state('sewer_plague')?.advantage).toBe(true);
    expect(t.last('affliction')?.notes).toContain('Vantagem para combater o contágio até o próximo amanhecer');
  });

  it('Demonic Possession: a natural 1 hands control to the demon; the end-of-turn save takes it back and the Long Rest save ends it', () => {
    const t = table();
    expect(applied(t.expose('demonic_possession', ['Herói']))).toBe(true);
    expect(t.state('demonic_possession')).toEqual({ id: 'demonic_possession' });
    t.queue.push(1);
    t.session.handle(ANA.playerId, { kind: 'roll.d20', data: { characterId: t.ids['Herói'] ?? '', target: { kind: 'skill', skill: 'athletics' }, visibility: 'public' } });
    expect(t.state('demonic_possession')?.controlled).toBe(true);
    expect(t.last('affliction')).toMatchObject({ event: 'seized' });
    t.queue.push(10, 10, 20);
    t.session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [t.token('Herói')] } });
    t.session.handle(GM.playerId, { kind: 'combat.next', data: {} });
    expect(t.state('demonic_possession')?.controlled).toBeUndefined();
    expect(t.last('affliction')).toMatchObject({ event: 'regained' });
    t.session.handle(GM.playerId, { kind: 'combat.end', data: {} });
    t.queue.push(20);
    t.longRest();
    expect(t.state('demonic_possession')).toBeUndefined();
    expect(t.valid()).toBe(true);
  });

  it('gnomes do not catch Cackle Fever', () => {
    const t = table();
    const steps = CharacterSchema.shape.steps.parse(fixture.character.steps).map((s) => (s.kind === 'species' ? { ...s, speciesId: 'gnome', choices: [] } : s));
    t.session.handle(ANA.playerId, { kind: 'character.update', data: { characterId: t.ids['Herói'] ?? '', steps } });
    t.expose('cackle_fever', ['Herói'], { noSave: true });
    expect(t.last('hazard_applied')?.notes).toEqual(['Herói: a espécie é imune']);
  });
});

describe('HostSession: homebrew curses and hazards from the campaign catalog (note 0243)', () => {
  const publish = (t: ReturnType<typeof table>, content: Extract<Intent, { kind: 'content.create' }>['data']['content']) => {
    expect(applied(t.session.handle(GM.playerId, { kind: 'content.create', data: { content } }))).toBe(true);
    const record = Object.values(t.session.state.content ?? {}).find((r) => r.definition.id === content.definition.id);
    if (!record) throw new Error('missing record');
    expect(applied(t.session.handle(GM.playerId, { kind: 'content.publish', data: { id: record.id, expectedRevision: 1 } }))).toBe(true);
  };

  it('applies a published contagion and hazard like the SRD ones; drafts stay unknown', () => {
    const t = table();
    const rot = compendium.afflictions.find((a) => a.id === 'sight_rot');
    const heat = compendium.hazards.find((h) => h.apply.kind === 'save' && h.apply.damage.length === 0 && h.apply.exhaustion);
    if (!rot || !heat) throw new Error('srd entries missing');
    expect(reason(t.expose('homebrew_eye_rot', ['Herói']))).toBe('Maldição ou contágio não encontrado no compêndio');
    publish(t, { kind: 'affliction', definition: { ...rot, id: 'homebrew_eye_rot', name: 'Olho podre' } });
    expect(applied(t.expose('homebrew_eye_rot', ['Herói']))).toBe(true);
    expect(t.state('homebrew_eye_rot')).toEqual({ id: 'homebrew_eye_rot' });
    expect(t.conditions()).toEqual(['blinded']);

    publish(t, { kind: 'hazard', definition: { ...heat, id: 'homebrew_heat', name: 'Calor' } });
    expect(applied(t.session.handle(GM.playerId, { kind: 'hazard.apply', data: { hazardId: 'homebrew_heat', targetTokenIds: [t.token('Bia')] } }))).toBe(true);
    expect(t.character('Bia').conditions.exhaustion).toBe(1);
  });
});
