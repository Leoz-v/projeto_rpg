import { randomUUID } from 'node:crypto';
import { loadSrdCompendium } from 'rules-engine';
import { CharacterSchema } from 'rules-engine/schemas';
import { describe, expect, it } from 'vitest';
import fighter from '../../../packages/rules-engine/tests/fixtures/dwarf-fighter-5.json';
import { type ChatEntry, type Intent, type SessionCharacter, SessionStateSchema } from '../../shared/protocol';
import { characterSheet } from '../character-sheet';
import { HostSession, type IntentOutcome } from './executor';

/** Viagem (nota 0134): o mestre escolhe a etapa; o Host confere o ritmo, conta o dia e rola. */

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };

const applied = (o: IntentOutcome): boolean => o.result.status === 'applied';
const reason = (o: IntentOutcome): string | undefined => (o.result.status === 'rejected' ? o.result.message : undefined);

type Fixture = { character: { baseScores: SessionCharacter['baseScores']; steps: unknown } };
const fixture = fighter as Fixture;
type Setup = NonNullable<Extract<Intent, { kind: 'travel.set' }>['data']['travel']>;

function table() {
  // Sem valor na fila, o dado rola 1 (a salvaguarda falha).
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
  const hero = (name: string, x: number, withToken = true) => {
    const before = new Set(Object.keys(session.state.characters));
    session.handle(ANA.playerId, { kind: 'character.create', data: { name } });
    const id = Object.keys(session.state.characters).find((k) => !before.has(k)) ?? '';
    session.handle(ANA.playerId, { kind: 'character.update', data: { characterId: id, baseScores: fixture.character.baseScores ?? undefined, steps: CharacterSchema.shape.steps.parse(fixture.character.steps) } });
    if (withToken) session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name, position: { x, y: 0 }, size: 'medium', characterId: id, ownerIds: [ANA.playerId] } });
    ids[name] = id;
  };
  hero('Herói', 0);
  hero('Bia', 100);
  hero('Caio', 0, false);
  const character = (name = 'Herói'): SessionCharacter => session.state.characters[ids[name] ?? ''] as SessionCharacter;
  const last = <K extends ChatEntry['kind']>(kind: K) => session.state.chat.findLast((e): e is Extract<ChatEntry, { kind: K }> => e.kind === kind);
  const all = <K extends ChatEntry['kind']>(kind: K) => session.state.chat.filter((e): e is Extract<ChatEntry, { kind: K }> => e.kind === kind);
  const set = (over: Partial<Setup> = {}, names = ['Herói'], as = GM.playerId) =>
    session.handle(as, {
      kind: 'travel.set',
      data: { travel: { terrainId: 'forest', mode: { kind: 'pace', pace: 'normal' }, road: false, flying: false, slower: false, gear: false, highAltitude: false, characterIds: names.map((n) => ids[n] ?? ''), ...over } },
    });
  const advance = (hours: number, gallop = false) => session.handle(GM.playerId, { kind: 'travel.advance', data: { hours, ...(gallop ? { gallop: true as const } : {}) } });
  const roll = (kind: 'encounter' | 'forage' | 'navigate' | 'search', names?: string[]) =>
    session.handle(GM.playerId, { kind: 'travel.roll', data: { roll: kind, ...(names ? { characterIds: names.map((n) => ids[n] ?? '') } : {}) } });
  const sheetRoll = (name: string, skill: 'survival' | 'stealth' | 'athletics') =>
    session.handle(ANA.playerId, { kind: 'roll.d20', data: { characterId: ids[name] ?? '', target: { kind: 'skill', skill }, visibility: 'public' } });
  const valid = () => SessionStateSchema.safeParse(session.state).success;
  return { session, queue, ids, character, last, all, set, advance, roll, sheetRoll, valid };
}

describe('HostSession: travel (note 0134)', () => {
  it('starts a journey only within the maximum pace of the terrain', () => {
    const t = table();
    expect(reason(t.set({}, ['Herói'], ANA.playerId))).toBe('Só o mestre pode fazer isso');
    expect(reason(t.set({ mode: { kind: 'pace', pace: 'fast' } }))).toBe('O ritmo máximo aqui é Normal');
    expect(reason(t.set({ terrainId: 'waterborne' }))).toBe('Na água, a viagem é pelo navio (ou voando)');
    expect(reason(t.set({ mode: { kind: 'vessel', itemId: 'longsword' } }))).toBe('Este item não é um navio do equipamento');
    expect(applied(t.set({ mode: { kind: 'pace', pace: 'fast' }, road: true }, ['Herói', 'Bia']))).toBe(true);
    expect(t.last('travel')).toMatchObject({
      event: 'started',
      label: 'Floresta, ritmo Rápido',
      notes: ['Ritmo máximo: Rápido', 'Num dia de 8 horas: 30 milhas', 'Nos testes de quem viaja: Desvantagem em Percepção, Sobrevivência e Furtividade', 'Viajantes: Herói, Bia'],
    });
    expect(applied(t.set({ terrainId: 'waterborne', mode: { kind: 'vessel', itemId: 'keelboat' } }))).toBe(true);
    expect(t.session.state.travel?.mode).toEqual({ kind: 'vessel', itemId: 'keelboat', name: 'Keelboat', mph: 1 });
    expect(t.last('travel')?.event).toBe('changed');
    expect(t.valid()).toBe(true);
  });

  it('applies the pace to the skill checks of the travelers only', () => {
    const t = table();
    t.set({ mode: { kind: 'pace', pace: 'fast' }, road: true });
    t.sheetRoll('Herói', 'survival');
    expect(t.last('d20_roll')).toMatchObject({ characterName: 'Herói', mode: 'disadvantage', disadvantage: ['Ritmo Rápido da viagem'] });
    t.sheetRoll('Herói', 'athletics');
    expect(t.last('d20_roll')).toMatchObject({ disadvantage: [] });
    t.sheetRoll('Bia', 'stealth');
    expect(t.last('d20_roll')).toMatchObject({ characterName: 'Bia', disadvantage: [] });
    t.set({ mode: { kind: 'pace', pace: 'slow' } });
    t.sheetRoll('Herói', 'survival');
    expect(t.last('d20_roll')).toMatchObject({ mode: 'advantage', advantage: ['Ritmo Lento da viagem'] });
  });

  it('counts the hours and miles of the day and asks CON saves past 8 hours', () => {
    const t = table();
    t.set({}, ['Herói', 'Caio']);
    expect(applied(t.advance(8))).toBe(true);
    expect(t.last('travel')?.notes).toEqual(['+8 hora(s): 24 milhas; hoje, 8 hora(s) e 24 milhas']);
    expect(t.all('save_roll')).toHaveLength(0);
    expect(reason(t.advance(2))).toBe('Depois de 8 horas, avance uma hora por vez: cada uma pede salvaguarda');
    expect(applied(t.advance(1))).toBe(true);
    expect(t.last('travel')?.notes).toEqual([
      '+1 hora(s): 3 milhas; hoje, 9 hora(s) e 27 milhas',
      'Caio: sem token na mesa, a salvaguarda fica com o mestre',
      'Viagem estendida: CON CD 11, a falha dá 1 nível de Exaustão',
    ]);
    expect(t.last('save_roll')).toMatchObject({ label: 'Viagem estendida', ability: 'con', dc: 11, results: [{ targetName: 'Herói', success: false }] });
    expect(t.character().conditions.exhaustion).toBe(1);
    // O "Amanhecer" começa outro dia.
    t.session.handle(GM.playerId, { kind: 'items.dawn', data: {} });
    expect(t.session.state.travel).toMatchObject({ hours: 0, exertion: 0, gallopHours: 0 });
    expect(t.valid()).toBe(true);
  });

  it('counts each hour as two at high altitude, doubles a gallop hour and spares vessels the saves', () => {
    const t = table();
    t.set({ terrainId: 'mountain', mode: { kind: 'pace', pace: 'slow' }, highAltitude: true });
    t.advance(4);
    expect(t.all('save_roll')).toHaveLength(0);
    t.advance(1);
    expect(t.all('save_roll').map((e) => e.dc)).toEqual([11, 12]);
    expect(t.character().conditions.exhaustion).toBe(2);
    expect(reason(t.advance(1, true))).toBe(undefined);
    expect(t.session.state.travel).toMatchObject({ hours: 6, gallopHours: 1 });
    expect(t.last('travel')?.notes[0]).toBe('+1 hora(s) a galope: 4 milhas; hoje, 6 hora(s) e 14 milhas');
    const v = table();
    v.set({ terrainId: 'waterborne', mode: { kind: 'vessel', itemId: 'rowboat' } });
    expect(applied(v.advance(12))).toBe(true);
    expect(v.all('save_roll')).toHaveLength(0);
    expect(v.last('travel')?.notes).toEqual(['+12 hora(s): 18 milhas; hoje, 12 hora(s) e 18 milhas']);
    expect(reason(v.advance(1, true))).toBe('O galope dobra uma hora de viagem no ritmo, montados');
    expect(reason(v.advance(13))).toBe('O dia tem 24 horas: use o "Amanhecer" para começar outro');
  });

  it('rolls the encounter distance and the terrain checks against its DCs', () => {
    const t = table();
    t.set({}, ['Herói', 'Bia']);
    t.queue.push(3, 5);
    t.roll('encounter');
    const encounter = t.last('travel');
    expect(encounter).toMatchObject({
      event: 'encounter',
      notes: ['Distância do encontro: 2d8 × 10 ft = [3, 5] × 10 = 80 ft'],
      encounterRoll: { rolls: [{ sides: 8, value: 3 }, { sides: 8, value: 5 }], total: 8,
        diceTerms: [{ sides: 8, count: 2, total: 8, results: [{ face: 3, status: 'kept' }, { face: 5, status: 'kept' }] }] },
    });
    expect(t.session.viewFor(ANA.playerId).chat.find(e => e.id === encounter?.id)).toEqual(encounter);
    t.queue.push(20, 1);
    t.roll('forage');
    const check = t.last('travel');
    expect(check?.notes).toEqual(['Forragear: Sabedoria (Sobrevivência) CD 10']);
    expect(check?.checks?.map((c) => [c.characterName, c.dice, c.success, c.mode])).toEqual([
      ['Herói', [20], true, 'normal'],
      ['Bia', [1], false, 'normal'],
    ]);
    t.set({ mode: { kind: 'pace', pace: 'slow' } }, ['Herói', 'Bia']);
    t.queue.push(1, 20);
    t.roll('search', ['Bia']);
    expect(t.last('travel')?.checks).toMatchObject([{ characterName: 'Bia', skill: 'perception', dc: 15, dice: [1, 20], success: true, mode: 'advantage' }]);
    expect(t.last('travel')?.notes).toEqual(['Buscar: Sabedoria (Percepção) CD 15', 'Ritmo Lento: Vantagem']);
  });

  it('records the kept face, reroll and modifier of a travel check for both views', () => {
    const t = table();
    const id = t.ids.Bia;
    if (!id) throw new Error('Missing traveler');
    expect(applied(t.set({ mode: { kind: 'pace', pace: 'slow' } }, ['Bia']))).toBe(true);
    expect(applied(t.session.handle(GM.playerId, { kind: 'adjustment.add', data: { characterId: id, name: 'Ensaio', effects: [
      { type: 'd20_rule', rule: 'reroll', on: 1, target: 'skill.perception' },
      { type: 'd20_bonus', dice: '1d4', target: 'skill.perception' },
    ] } }))).toBe(true);
    t.queue.push(1, 5, 18, 3);
    expect(applied(t.roll('search'))).toBe(true);
    expect(t.queue).toEqual([]);
    const entry = t.last('travel');
    expect(entry?.checks?.[0]).toMatchObject({ natural: 18, mode: 'advantage',
      diceTerms: [
        { sides: 20, count: 2, keep: 'kh1', results: [
          { face: 18, status: 'kept' }, { face: 5, status: 'discarded' }, { face: 1, status: 'rerolled' },
        ] },
        { sides: 4, sign: 1, results: [{ face: 3, status: 'kept' }] },
      ],
    });
    expect(t.session.viewFor(ANA.playerId).chat.find(row => row.id === entry?.id)).toEqual(entry);
    expect(t.valid()).toBe(true);
  });

  it('drops a removed character from the journey and ends it', () => {
    const t = table();
    t.set({}, ['Herói', 'Bia']);
    t.session.handle(ANA.playerId, { kind: 'character.remove', data: { characterId: t.ids['Bia'] ?? '' } });
    expect(t.session.state.travel?.characterIds).toEqual([t.ids['Herói']]);
    t.advance(2);
    expect(applied(t.session.handle(GM.playerId, { kind: 'travel.set', data: { travel: null } }))).toBe(true);
    expect(t.session.state.travel).toBeNull();
    expect(t.last('travel')).toMatchObject({ event: 'ended', notes: ['Hoje: 2 hora(s), 6 milhas'] });
    expect(reason(t.advance(1))).toBe('Nenhuma viagem em andamento');
  });
});
