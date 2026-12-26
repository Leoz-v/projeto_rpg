import { randomUUID } from 'node:crypto';
import { type Creature, loadSrdCompendium } from 'rules-engine';
import { describe, expect, it } from 'vitest';
import { type ChatEntry, SessionStateSchema } from '../../shared/protocol';
import { characterSheet } from '../character-sheet';
import { CampaignDb } from '../db/campaign-db';
import { HostSession } from './executor';
import { viewOf, opsFor, redactEntry } from './visibility';

/**
 * As áreas de magia por turno (nota 0146): o "Sacerdote" do mestre é o Priest
 * do SRD com Stinking Cloud e Sleet Storm; o Goblin é do SRD.
 */

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };

const priest = compendium.creatures.find((c) => c.id === 'priest') as Creature;
const cleric: Creature = {
  ...priest,
  id: 'cleric',
  name: 'Sacerdote',
  actions: priest.actions.map((a) => (a.kind === 'spellcasting' ? { ...a, spells: [...a.spells, ...['stinking_cloud', 'sleet_storm', 'grease'].map((spellId) => ({ spellId, uses: 'at_will' as const }))] } : a)),
};
const creature = (id: string) => (id === 'cleric' ? cleric : compendium.creatures.find((c) => c.id === id));

const cell = (x: number, y: number) => ({ x: x * 100, y: y * 100 });

function table(restored?: HostSession['state'], greaseDuration?: string, multiArea = false) {
  const queue: number[] = [];
  const session = new HostSession({ id: randomUUID(), name: 'Mesa' }, GM, {
    rng: { roll: (sides) => Math.min(sides, queue.shift() ?? 1) },
    now: () => 1763769600000,
    newId: randomUUID,
    monsterExists: (id) => creature(id) !== undefined,
    assetExists: () => false,
    pruneSteps: (s) => s,
    itemProblems: () => [],
    characterSheet: (c) => characterSheet(c, compendium).sheet ?? undefined,
    monsterHpMax: (id) => creature(id)?.hp.average,
    creature,
    item: (id) => compendium.items.find((x) => x.id === id),
    spell: (id) => {
      const spell = compendium.spells.find((s) => s.id === id);
      if (multiArea && spell && ['stinking_cloud', 'sleet_storm'].includes(spell.id)) return { ...spell, area: { shape: 'sphere', radius: 20, count: 2 } };
      return spell && id === 'grease' && greaseDuration !== undefined ? { ...spell, duration: greaseDuration } : spell;
    },
  }, restored);
  if (!restored) session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Mesa', width: 40, height: 40 } });
  const mapId = Object.keys(session.state.maps)[0] ?? '';
  const place = (name: string, monsterId: string, x: number, y: number) => session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name, position: cell(x, y), size: 'medium', monsterId } });
  place('Goblin', 'goblin_warrior', 10, 10);
  place('Sacerdote', 'cleric', 30, 30);
  const token = (name: string) => Object.values(session.state.tokens).find((t) => t.name === name)?.id ?? '';
  const last = <K extends ChatEntry['kind']>(kind: K) => session.state.chat.findLast((e): e is Extract<ChatEntry, { kind: K }> => e.kind === kind);
  const saves = () => session.state.chat.filter((e) => e.kind === 'save_roll').length;
  /** O Sacerdote conjura e põe o gabarito centrado no ponto (em quadrados). */
  const zone = (spellId: string, at: { x: number; y: number }) => {
    session.handle(GM.playerId, { kind: 'monster.cast', data: { tokenId: token('Sacerdote'), spellId } });
    return session.handle(GM.playerId, { kind: 'template.place', data: { mapId, at, source: { entryId: last('spell_cast')?.id ?? '', part: 0 } } });
  };
  const fight = (...names: string[]) => {
    queue.push(...names.map(() => 10));
    session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: names.map(token) } });
  };
  const next = (...rolls: number[]) => {
    queue.push(...rolls);
    return session.handle(GM.playerId, { kind: 'combat.next', data: {} });
  };
  const move = (name: string, x: number, y: number, ...rolls: number[]) => {
    queue.push(...rolls);
    return session.handle(GM.playerId, { kind: 'token.move', data: { tokenId: token(name), to: cell(x, y) } });
  };
  const conditionsOf = (name: string) => session.state.tokens[token(name)]?.conditions.active ?? [];
  const valid = () => SessionStateSchema.safeParse(session.state).success;
  return { session, queue, token, last, saves, zone, fight, next, move, conditionsOf, valid };
}

describe('HostSession: spell areas that last, every turn (note 0146)', () => {
  it('Grease expires after ten full rounds without concentration or real-time timers', () => {
    const t = table();
    t.fight('Goblin');
    expect(t.zone('grease', { x: 20, y: 20 }).result.status).toBe('applied');
    expect(Object.values(t.session.state.templates)[0]?.lifetime?.remainingSeconds).toBe(60);
    for (let i = 0; i < 9; i++) expect(t.next().result.status).toBe('applied');
    expect(Object.values(t.session.state.templates)[0]?.lifetime?.remainingSeconds).toBe(6);
    expect(t.next().result.status).toBe('applied');
    expect(Object.values(t.session.state.templates)).toHaveLength(0);
    expect(t.valid()).toBe(true);
  });

  it('expires fractional durations exactly and leaves formulas manual on the Host', () => {
    const timed = table(undefined, '1.5 minutes');
    timed.fight('Goblin');
    expect(timed.zone('grease', { x: 20, y: 20 }).result.status).toBe('applied');
    expect(Object.values(timed.session.state.templates)[0]?.lifetime?.remainingSeconds).toBe(90);
    for (let i = 0; i < 15; i++) expect(timed.next().result.status).toBe('applied');
    expect(Object.values(timed.session.state.templates)).toHaveLength(0);
    expect(timed.valid()).toBe(true);

    const manual = table(undefined, '1 + (@item.level - 8) * 7 hour');
    manual.fight('Goblin');
    expect(manual.zone('grease', { x: 20, y: 20 }).result.status).toBe('applied');
    expect(Object.values(manual.session.state.templates)[0]?.lifetime?.remainingSeconds).toBeUndefined();
    expect(manual.next().result.status).toBe('applied');
    expect(Object.values(manual.session.state.templates)).toHaveLength(1);
    expect(manual.valid()).toBe(true);
  });

  it('repositioning preserves elapsed duration; manual removal remains available', () => {
    const t = table();
    t.fight('Goblin');
    t.zone('grease', { x: 20, y: 20 });
    const first = Object.values(t.session.state.templates)[0];
    if (!first?.source) throw new Error('Missing spell area');
    t.next();
    expect(t.session.handle(GM.playerId, { kind: 'template.place', data: { mapId: first.mapId, at: { x: 21, y: 21 }, source: first.source } }).result.status).toBe('applied');
    const moved = Object.values(t.session.state.templates)[0];
    expect(moved?.lifetime?.remainingSeconds).toBe(54);
    if (!moved) throw new Error('Missing moved area');
    expect(t.session.handle(GM.playerId, { kind: 'template.remove', data: { templateId: moved.id } }).result.status).toBe('applied');
    expect(Object.values(t.session.state.templates)).toHaveLength(0);
  });
  it('preserves non-concentration duration when combat ends and resumes', () => {
    const t = table();
    t.fight('Goblin');
    expect(t.zone('grease', { x: 20, y: 20 }).result.status).toBe('applied');
    t.next();
    expect(t.session.handle(GM.playerId, { kind: 'combat.end', data: {} }).result.status).toBe('applied');
    expect(Object.values(t.session.state.templates)[0]?.lifetime).toEqual({ remainingSeconds: 54 });
    t.fight('Goblin');
    t.next();
    expect(Object.values(t.session.state.templates)[0]?.lifetime?.remainingSeconds).toBe(48);
    expect(t.valid()).toBe(true);
  });

  it('does not recreate a concentration area after concentration ends', () => {
    const t = table();
    expect(t.zone('stinking_cloud', { x: 20, y: 20 }).result.status).toBe('applied');
    const area = Object.values(t.session.state.templates)[0];
    if (!area?.source) throw new Error('Missing spell area');
    t.session.handle(GM.playerId, { kind: 'concentration.end', data: { tokenId: t.token('Sacerdote') } });
    expect(t.session.handle(GM.playerId, { kind: 'template.place', data: { mapId: area.mapId, at: area.at, source: area.source } }).result.status).toBe('rejected');
    expect(Object.values(t.session.state.templates)).toHaveLength(0);
  });

  it('overlapping lasting areas share the clock and roll only one save per creature per turn', () => {
    const t = table(undefined, undefined, true);
    expect(t.zone('stinking_cloud', { x: 10, y: 10 }).result.status).toBe('applied');
    t.fight('Goblin');
    t.next(20);
    const first = Object.values(t.session.state.templates)[0];
    if (!first?.source) throw new Error('Missing first area');
    expect(t.session.handle(GM.playerId, { kind: 'template.place', data: { mapId: first.mapId, at: { x: 11, y: 10 }, source: first.source, areaIndex: 1 } }).result.status).toBe('applied');
    expect(Object.values(t.session.state.templates).map(a => a.lifetime?.remainingSeconds)).toEqual([54, 54]);
    const before = t.saves();
    expect(t.next(20).result.status).toBe('applied');
    expect(t.saves() - before).toBe(1);
    expect(t.valid()).toBe(true);
  });

  it('does not repeat an entry save after repositioning all areas in the same turn', () => {
    const t = table(undefined, undefined, true);
    expect(t.zone('sleet_storm', { x: 20, y: 20 }).result.status).toBe('applied');
    const first = Object.values(t.session.state.templates)[0];
    if (!first?.source) throw new Error('Missing area');
    const place = (areaIndex: number, x: number) => t.session.handle(GM.playerId,
      { kind: 'template.place', data: { mapId: first.mapId, at: { x, y: 20 }, source: first.source, areaIndex } });
    expect(place(1, 21).result.status).toBe('applied');
    t.fight('Goblin', 'Sacerdote');
    t.move('Goblin', 20, 20, 20);
    const before = t.saves();
    expect(before).toBeGreaterThan(0);
    t.move('Goblin', 10, 10);
    expect(place(0, 20).result.status).toBe('applied');
    expect(place(1, 21).result.status).toBe('applied');
    t.move('Goblin', 20, 20, 20);
    expect(t.saves()).toBe(before);
    expect(t.valid()).toBe(true);
  });

  it('Stinking Cloud: the save of who starts the turn in it; Poisoned until the end of that turn', () => {
    const t = table();
    t.zone('stinking_cloud', { x: 10.5, y: 10.5 });
    t.fight('Goblin');
    t.next(1);
    expect(t.last('save_roll')).toMatchObject({ ability: 'con', results: [{ success: false }] });
    expect(t.last('save_roll')?.label).toContain('começou o turno');
    expect(t.conditionsOf('Goblin')).toMatchObject([{ condition: 'poisoned', until: { at: 'turn_end', tokenId: t.token('Goblin'), round: 2 } }]);
    expect(t.valid()).toBe(true);
    // O fim do turno tira o Envenenado; o turno novo rola de novo.
    t.next(20);
    expect(t.last('save_roll')?.results[0]?.success).toBe(true);
    expect(t.conditionsOf('Goblin')).toEqual([]);
  });

  it('resumes lasting spell areas after a save and chat clear, including the next automatic save', () => {
    const t = table();
    t.zone('stinking_cloud', { x: 10.5, y: 10.5 });
    t.fight('Goblin');
    for (let round = 0; round < 4; round++) t.next(20);
    t.session.handle(GM.playerId, { kind: 'chat.clear', data: {} });
    const state = t.session.state;
    expect(state.chat).toEqual([]);
    const area = Object.values(state.templates)[0];
    if (!area) throw new Error('missing area');
    expect(area.lifetime?.remainingSeconds).toBe(36);
    const id = randomUUID();
    const db = CampaignDb.create(':memory:', state.campaign, 0);
    try {
      db.save({ ...state, templates: { ...state.templates, [id]: { ...area, id, lasting: false } } });
      const resumed = table(db.load());
      expect(resumed.session.state.templates).toEqual(state.templates);
      expect(resumed.next(1).result.status).toBe('applied');
      expect(resumed.conditionsOf('Goblin')).toMatchObject([{ condition: 'poisoned' }]);
      const change = resumed.session.handle(GM.playerId, { kind: 'template.remove', data: { templateId: area.id } }).change;
      if (!change) throw new Error('expected removal');
      db.save(resumed.session.state, change.ops);
      expect(db.load().templates).toEqual({});
    } finally {
      db.close();
    }
  });

  it('continues turn-start saves and failed-save effects after clearing the cast from chat', () => {
    const t = table();
    t.zone('stinking_cloud', { x: 10.5, y: 10.5 });
    const castId = t.last('spell_cast')?.id;
    const template = Object.values(t.session.state.templates)[0];
    expect(template?.spellZone?.id).toBe(castId);
    t.session.handle(GM.playerId, { kind: 'chat.clear', data: {} });
    expect(t.session.state.chat).toEqual([]);
    expect(Object.values(t.session.state.templates)[0]?.id).toBe(template?.id);
    t.fight('Goblin');
    t.next(1);
    expect(t.last('save_roll')).toMatchObject({ ability: 'con', results: [{ success: false }] });
    expect(t.conditionsOf('Goblin')).toMatchObject([{ condition: 'poisoned' }]);
    expect(t.valid()).toBe(true);
    const viewer = { playerId: randomUUID(), role: 'player' as const };
    const shown = viewOf(t.session.state, viewer);
    expect(Object.values(shown.templates)[0]?.spellZone).toBeUndefined();
    expect(Object.values(shown.templates)[0]?.lifetime?.anchor).toBeUndefined();
    expect(Object.values(shown.templates)[0]?.lifetime?.concentration).toBeUndefined();
    const save = t.last('save_roll');
    if (!save || !template) throw new Error('missing save or template');
    expect(save.failure?.spell?.zone?.id).toBe(castId);
    expect(redactEntry(save, viewer, t.session.state.tokens)).not.toHaveProperty('failure.spell.zone');
    const patch = opsFor([{ op: 'add', path: '/templates/' + template.id, value: template }], viewer, t.session.state);
    expect(patch[0]).toMatchObject({ op: 'add' });
    expect(patch[0]).not.toHaveProperty('value.spellZone');
    expect(patch[0]).not.toHaveProperty('value.lifetime.concentration');
    expect(patch[0]).not.toHaveProperty('value.lifetime.anchor');
    expect(viewOf(t.session.state, { playerId: GM.playerId, role: 'gm' }).templates[template.id]?.spellZone?.id).toBe(castId);
    // Limpar de novo também não encerra o gabarito; removê-lo, sim.
    t.session.handle(GM.playerId, { kind: 'chat.clear', data: {} });
    t.next(1);
    expect(t.last('save_roll')?.results[0]?.success).toBe(false);
    t.session.handle(GM.playerId, { kind: 'template.remove', data: { templateId: template.id } });
    const before = t.saves();
    t.next(1);
    expect(t.saves()).toBe(before);
    expect(t.valid()).toBe(true);
  });

  it('continues entry saves after chat clear and stops when concentration ends', () => {
    const t = table();
    t.zone('sleet_storm', { x: 20, y: 20 });
    t.session.handle(GM.playerId, { kind: 'chat.clear', data: {} });
    t.fight('Goblin', 'Sacerdote');
    t.move('Goblin', 20, 20, 1);
    expect(t.last('save_roll')).toMatchObject({ ability: 'dex', results: [{ success: false }] });
    expect(t.conditionsOf('Goblin').map(c => c.condition)).toContain('prone');
    const before = t.saves();
    t.move('Goblin', 10, 10);
    t.move('Goblin', 20, 20);
    expect(t.saves()).toBe(before);
    t.session.handle(GM.playerId, { kind: 'concentration.end', data: { tokenId: t.token('Sacerdote') } });
    t.next(1);
    expect(t.saves()).toBe(before);
    expect(t.valid()).toBe(true);
  });

  it('recasting the same concentration spell ends the old area and rejects its old cast', () => {
    const t = table();
    expect(t.zone('stinking_cloud', { x: 10.5, y: 10.5 }).result.status).toBe('applied');
    const first = t.last('spell_cast')?.id;
    const oldTemplate = Object.keys(t.session.state.templates)[0];
    expect(t.session.state.tokens[t.token('Sacerdote')]?.concentration?.castingId).toBe(first);
    expect(t.zone('stinking_cloud', { x: 20.5, y: 20.5 }).result.status).toBe('applied');
    const second = t.last('spell_cast')?.id;
    expect(second).not.toBe(first);
    expect(t.session.state.tokens[t.token('Sacerdote')]?.concentration?.castingId).toBe(second);
    expect(Object.keys(t.session.state.templates)).not.toContain(oldTemplate);
    expect(Object.keys(t.session.state.templates)).toHaveLength(1);
    const mapId = Object.keys(t.session.state.maps)[0] ?? '';
    expect(t.session.handle(GM.playerId, { kind: 'template.place', data: { mapId, at: { x: 10, y: 10 }, source: { entryId: first ?? '', part: 0 } } }).result.status).toBe('rejected');
    expect(t.session.handle(GM.playerId, { kind: 'spell.effect', data: { entryId: first ?? '', part: 0, targetTokenIds: [t.token('Goblin')] } }).result.status).toBe('rejected');
    expect(t.valid()).toBe(true);
  });

  it('nothing when the Concentration ends or out of the area', () => {
    const t = table();
    t.zone('stinking_cloud', { x: 20.5, y: 20.5 });
    t.fight('Goblin');
    const before = t.saves();
    t.next(1);
    expect(t.saves()).toBe(before);
    t.zone('stinking_cloud', { x: 10.5, y: 10.5 });
    t.session.handle(GM.playerId, { kind: 'concentration.end', data: { tokenId: t.token('Sacerdote') } });
    expect(Object.values(t.session.state.templates)).toHaveLength(0);
    t.next(1);
    expect(t.saves()).toBe(before);
  });

  it.each([false, true])('skips Sleet Storm during initiative preparation (autoBegin=%s)', (autoBegin) => {
    const t = table();
    const tokenId = t.token('Goblin');
    expect(t.zone('sleet_storm', { x: 20, y: 20 }).result.status).toBe('applied');
    const run = (intent: Parameters<HostSession['handle']>[1]) => {
      expect(t.session.handle(GM.playerId, intent).result.status).toBe('applied');
    };
    run({ kind: 'combat.prepare', data: { tokenIds: [tokenId] } });
    const before = t.saves();
    expect(t.move('Goblin', 20, 20).result.status).toBe('applied');
    expect(t.saves()).toBe(before);
    expect(t.conditionsOf('Goblin')).toEqual([]);
    expect(t.session.state.combat?.zoneSaves).toBeUndefined();
    run({ kind: 'combat.options', data: { autoBegin } });
    run({ kind: 'combat.roll', data: { tokenId } });
    if (!autoBegin) run({ kind: 'combat.begin', data: {} });
    expect(t.session.state.combat?.preparing).toBe(false);
    t.move('Goblin', 10, 10);
    t.move('Goblin', 20, 20, 20);
    t.move('Goblin', 10, 10);
    t.move('Goblin', 20, 20);
    expect(t.saves()).toBe(before + 1);
  });

  it('Sleet Storm: entering it rolls once per turn; the failure is Prone and breaks the Concentration', () => {
    const t = table();
    t.zone('sleet_storm', { x: 20, y: 20 });
    t.fight('Goblin', 'Sacerdote');
    t.move('Goblin', 20, 20, 20);
    expect(t.last('save_roll')).toMatchObject({ ability: 'dex', results: [{ success: true }] });
    expect(t.last('save_roll')?.label).toContain('entrou');
    const before = t.saves();
    t.move('Goblin', 10, 10);
    t.move('Goblin', 20, 20);
    expect(t.saves()).toBe(before);
    // O Sacerdote entra na própria Sleet Storm e falha: Caído, e a magia acaba.
    t.move('Sacerdote', 21, 20, 1);
    expect(t.conditionsOf('Sacerdote').map((c) => c.condition)).toEqual(['prone']);
    expect(t.session.state.tokens[t.token('Sacerdote')]?.concentration).toBeNull();
    expect(t.valid()).toBe(true);
  });
});
