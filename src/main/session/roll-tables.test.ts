import { randomUUID } from 'node:crypto';
import { loadSrdCompendium, type RandomTable, type RandomTableResult } from 'rules-engine';
import { describe, expect, it } from 'vitest';
import { applyPatch, type Intent } from '../../shared/protocol';
import { characterSheet } from '../character-sheet';
import { HostSession } from './executor';

/** Tabelas aleatórias (nota 0324): só o mestre as tem, e o Host rola tudo. */
const srd = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };
const text = (value: string): RandomTableResult => ({ kind: 'text', text: value });
const make = (name: string, ...results: RandomTableResult[]): RandomTable => ({ name, dice: '1d4', rows: [{ min: 1, max: 3, results }] });

function setup() {
  let face = 2;
  const session = new HostSession({ id: randomUUID(), name: 'Mesa' }, GM, {
    rng: { roll: () => face }, now: () => 1763769600000, newId: randomUUID, monsterExists: () => true, assetExists: () => true,
    pruneSteps: (s) => s, itemProblems: () => [], characterSheet: (c) => characterSheet(c, srd).sheet ?? undefined, monsterHpMax: () => 20,
    creature: (id) => srd.creatures.find((x) => x.id === id), item: (id) => srd.items.find((x) => x.id === id), spell: (id) => srd.spells.find((x) => x.id === id),
  });
  session.connect(ANA);
  const send = (intent: Intent, who = GM.playerId) => session.handle(who, intent);
  const ok = (intent: Intent) => {
    const outcome = send(intent);
    expect(outcome.result, JSON.stringify(outcome.result)).toMatchObject({ status: 'applied' });
    return outcome;
  };
  const refused = (intent: Intent, message: RegExp, who = GM.playerId) => { expect(send(intent, who).result).toMatchObject({ status: 'rejected', message: expect.stringMatching(message) as string }); };
  const idOf = (name: string) => Object.values(session.state.rollTables ?? {}).find((each) => each.table.name === name)?.id ?? '';
  const create = (table: RandomTable) => { ok({ kind: 'roll_table.create', data: { table } }); return idOf(table.name); };
  const roll = (id: string, visibility: 'gm' | 'public' = 'public') => {
    ok({ kind: 'roll_table.roll', data: { id, visibility } });
    const entry = session.state.chat.at(-1);
    if (entry?.kind !== 'roll') throw new Error('sem rolagem');
    return entry;
  };
  return { session, send, ok, refused, idOf, create, roll, setFace: (value: number) => { face = value; } };
}

describe('roll tables', () => {
  it('are created, edited by revision and removed by the GM only', () => {
    const { session, ok, refused, create } = setup();
    refused({ kind: 'roll_table.create', data: { table: make('Clima', text('Sol')) } }, /mestre/i, ANA.playerId);
    const id = create(make('Clima', text('Sol')));
    refused({ kind: 'roll_table.roll', data: { id, visibility: 'public' } }, /mestre/i, ANA.playerId);
    refused({ kind: 'roll_table.create', data: { table: make('Clima', text('x')) } }, /Já existe/);
    ok({ kind: 'roll_table.update', data: { id, expectedRevision: 1, table: make('Clima', text('Chuva')) } });
    refused({ kind: 'roll_table.update', data: { id, expectedRevision: 1, table: make('Clima', text('Neve')) } }, /alterada/);
    expect(session.state.rollTables?.[id]).toMatchObject({ revision: 2, table: { rows: [{ results: [text('Chuva')] }] } });
    ok({ kind: 'roll_table.remove', data: { id, expectedRevision: 2 } });
    expect(session.state.rollTables).toEqual({});
  });

  it('keep their links valid', () => {
    const { ok, refused, create } = setup();
    refused({ kind: 'roll_table.create', data: { table: make('Covil', { kind: 'table', tableId: randomUUID(), count: '1' }) } }, /não existe/);
    const gems = create(make('Gemas', text('Rubi')));
    const lair = create(make('Covil', { kind: 'table', tableId: gems, count: '1' }));
    refused({ kind: 'roll_table.remove', data: { id: gems, expectedRevision: 1 } }, /Covil usa/);
    ok({ kind: 'roll_table.remove', data: { id: lair, expectedRevision: 1 } });
    ok({ kind: 'roll_table.remove', data: { id: gems, expectedRevision: 1 } });
  });

  it('roll on the Host and write the whole result in the chat', () => {
    const { create, roll, setFace } = setup();
    const gems = create(make('Gemas', text('Rubi')));
    const id = create(make('Covil',
      { kind: 'creature', name: 'Nome antigo', monsterId: 'wolf', count: '2d4' }, { kind: 'creature', name: 'Bicho do livro', count: '1' },
      { kind: 'item', name: 'Potion of Healing', itemId: 'potion_of_healing', variantId: 'greater', count: '1' },
      { kind: 'coins', coin: 'gp', amount: '3d6', times: 1000 }, { kind: 'table', tableId: gems, count: '1' }));
    expect(roll(id)).toMatchObject({ label: 'Covil', formula: '1d4', total: 2, rolls: [{ sides: 4, value: 2 }], visibility: 'public',
      tableResult: '4 × Wolf\n1 × Bicho do livro\n1 × Potion of Healing (greater)\n6.000 PO\nGemas (2): Rubi' });
    setFace(4);
    expect(roll(id).tableResult).toBe('Nenhum resultado para esta faixa.');
  });

  it('never reach the players, in the snapshot or in patches; a secret roll hides its result', () => {
    const { session, ok, create, roll } = setup();
    const before = session.viewFor(ANA.playerId);
    const id = create(make('Emboscada', text('Segredo do mestre')));
    const { change } = ok({ kind: 'roll_table.update', data: { id, expectedRevision: 1, table: make('Emboscada', text('Outro segredo')) } });
    const ops = change ? session.patchFor(change, ANA.playerId).ops : [];
    expect(change).toBeDefined();
    expect(JSON.stringify(ops)).not.toMatch(/segredo|Emboscada/i);
    expect(applyPatch(before, ops).rollTables).toBeUndefined();
    roll(id, 'gm');
    const view = session.viewFor(ANA.playerId);
    expect(view.rollTables).toBeUndefined();
    expect(JSON.stringify(view)).not.toContain('Outro segredo');
    roll(id, 'public');
    expect(JSON.stringify(session.viewFor(ANA.playerId).chat)).toContain('Outro segredo');
  });

  it('import a set at once with new ids, kept links and no repeated name', () => {
    const { session, ok, refused, create, idOf } = setup();
    create(make('Gemas', text('Rubi')));
    const [a, b] = [randomUUID(), randomUUID()];
    const lair = make('Covil', { kind: 'table', tableId: b, count: '1' });
    refused({ kind: 'roll_table.import', data: { tables: [{ ref: a, table: lair }] } }, /não veio/);
    ok({ kind: 'roll_table.import', data: { tables: [{ ref: a, table: lair }, { ref: b, table: make('Gemas', text('Opala')) }] } });
    expect(Object.keys(session.state.rollTables ?? {})).toHaveLength(3);
    expect(Object.keys(session.state.rollTables ?? {})).not.toContain(b);
    expect(session.state.rollTables?.[idOf('Covil')]?.table.rows[0]?.results).toEqual([{ kind: 'table', tableId: idOf('Gemas (2)'), count: '1' }]);
  });

  it('give the GM, and nobody else, the creatures to build an encounter', () => {
    const { session, create, roll } = setup();
    const id = create(make('Covil', { kind: 'creature', name: 'Wolf', monsterId: 'wolf', count: '3' }, { kind: 'creature', name: 'Bicho do livro', count: '1' }));
    expect(roll(id).tableOutcome).toEqual({ tableId: id, creatures: [{ monsterId: 'wolf', count: 3 }] });
    const seen = session.viewFor(ANA.playerId).chat.at(-1);
    expect(seen).toMatchObject({ kind: 'roll', tableResult: '3 × Wolf\n1 × Bicho do livro' });
    expect(seen).not.toHaveProperty('tableOutcome');
  });
});

describe('encounter.deploy', () => {
  const map = (session: HostSession) => Object.values(session.state.maps)[0]?.id ?? '';
  const deploy = (mapId: string, creatures: { monsterId: string; count: number }[], part: { origin?: { x: number; y: number }; hidden?: boolean } = {}): Intent =>
    ({ kind: 'encounter.deploy', data: { name: 'Matilha', description: 'Do sorteio', mapId, origin: { x: 550, y: 550 }, hidden: true, creatures, ...part } });
  const withMap = (side = 12) => {
    const table = setup();
    table.ok({ kind: 'map.create', data: { name: 'Mata', width: side, height: side } });
    return { ...table, mapId: map(table.session) };
  };

  it('puts every creature on its own free cells, hidden, and saves the encounter', () => {
    const { session, ok, refused, mapId } = withMap();
    refused(deploy(mapId, [{ monsterId: 'wolf', count: 1 }]), /mestre/i, ANA.playerId);
    const { change } = ok(deploy(mapId, [{ monsterId: 'wolf', count: 4 }, { monsterId: 'ogre', count: 3 }]));
    ok(deploy(mapId, [{ monsterId: 'wolf', count: 2 }], { hidden: false }));
    const tokens = Object.values(session.state.tokens);
    expect(tokens.map((t) => t.name).sort()).toEqual(['Ogre 1', 'Ogre 2', 'Ogre 3', 'Wolf 1', 'Wolf 2', 'Wolf 3', 'Wolf 4', 'Wolf 5', 'Wolf 6']);
    const cells = tokens.flatMap((t) => { const side = t.size === 'large' ? 2 : 1; return Array.from({ length: side * side }, (_, i) => `${t.position.x / 100 + (i % side)},${t.position.y / 100 + Math.floor(i / side)}`); });
    expect(new Set(cells).size).toBe(cells.length);
    const [saved] = Object.values(session.state.encounters ?? {});
    expect(saved).toMatchObject({ name: 'Matilha', description: 'Do sorteio', mapId });
    expect(saved?.tokenIds).toHaveLength(7);
    expect(session.state.combat).toBeNull();
    // Os ocultos não chegam ao jogador, nem no patch.
    expect(Object.values(session.viewFor(ANA.playerId).tokens).every((t) => !saved?.tokenIds.includes(t.id))).toBe(true);
    const patch = change ? JSON.stringify(session.patchFor(change, ANA.playerId)) : '';
    for (const id of saved?.tokenIds ?? []) expect(patch).not.toContain(id);
  });

  it('works in a corner and changes nothing when the group does not fit or is unknown', () => {
    const { session, ok, refused, mapId } = withMap(4);
    ok(deploy(mapId, [{ monsterId: 'ogre', count: 1 }], { origin: { x: 399, y: 399 } }));
    expect(Object.values(session.state.tokens)[0]?.position).toEqual({ x: 200, y: 200 });
    const before = session.state;
    refused(deploy(mapId, [{ monsterId: 'wolf', count: 13 }]), /espaço livre/);
    refused(deploy(mapId, [{ monsterId: 'nao_existe', count: 1 }]), /não encontrado/);
    expect(session.state).toEqual(before);
    ok(deploy(mapId, [{ monsterId: 'wolf', count: 12 }]));
  });
});
