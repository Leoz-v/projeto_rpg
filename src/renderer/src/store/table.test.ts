import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SyncedTableView, TableEvent, TableFeedEvent, TableView } from '../../../shared/ipc';
import { StateFeed } from '../../../shared/table-sync';

type State = TableView['state'];
const info: TableView['info'] = { mode: 'player', role: 'player', playerId: 'p', campaignName: 'Mina' };
const base = { campaign: { id: 'c', name: 'Mina' }, players: {}, activeMapId: null, maps: {}, tokens: { a: { x: 0 }, b: { x: 0 } }, characters: {}, combat: null, chat: [] } as unknown as State;
const view = (rev: number, state: State): TableView => ({ info, rev, state, chatFrom: 0 });
const moved = (state: State, x: number): State => ({ ...state, tokens: { ...state.tokens, a: { x } } }) as unknown as State;

/** O main de mentira: o estado atual, os eventos na ordem e o pedido da mesa inteira. */
async function setup() {
  vi.resetModules();
  const feed = new StateFeed();
  let current = view(1, base);
  let listener: (event: TableFeedEvent) => void = () => undefined;
  const replies: (() => void)[] = [];
  const getTable = vi.fn(() => {
    const value = structuredClone(feed.view(current));
    return new Promise<{ ok: true; value: SyncedTableView }>((resolve) => { replies.push(() => { resolve({ ok: true, value }); }); });
  });
  vi.stubGlobal('window', { vtt: { getTable, onTableEvent: (l: typeof listener) => { listener = l; return () => undefined; } } });
  const store = await import('./table');
  const dice: TableEvent[] = [];
  store.onDiceTableEvent((event) => { dice.push(event); });
  const stop = store.subscribeTable(() => undefined);
  const reply = async (): Promise<void> => { replies.shift()?.(); await new Promise((r) => { setTimeout(r); }); };
  const change = (state: State, options: { lost?: boolean } = {}): void => {
    current = view(current.rev + 1, state);
    const event = structuredClone(feed.encode({ kind: 'state', rev: current.rev, state, chatFrom: 0 }));
    if (options.lost !== true) listener(event);
  };
  const shown = (): TableView => {
    const snapshot = store.tableSnapshot();
    if (snapshot.status !== 'table') throw new Error(snapshot.status);
    return snapshot.view;
  };
  return { store, getTable, reply, change, shown, dice, stop, current: () => current, close: () => { listener(feed.encode({ kind: 'closed', message: 'fim' })); } };
}

beforeEach(() => { vi.unstubAllGlobals(); });

describe('table store', () => {
  it('applies changes and keeps the untouched objects', async () => {
    const t = await setup();
    await t.reply();
    const before = t.shown().state;
    t.change(moved(base, 5));
    expect(t.shown()).toMatchObject({ rev: 2, state: moved(base, 5) });
    expect(t.shown().state.tokens['b']).toBe(before.tokens['b']);
    expect(t.shown().state.characters).toBe(before.characters);
    expect(t.getTable).toHaveBeenCalledTimes(1);
    // O listener dos dados recebe o estado completo.
    expect(t.dice).toEqual([{ kind: 'state', rev: 2, state: moved(base, 5), chatFrom: 0 }]);
  });

  it('asks for the whole table once after a gap', async () => {
    const t = await setup();
    await t.reply();
    t.change(moved(base, 1), { lost: true });
    t.change(moved(base, 2));
    t.change(moved(base, 3));
    expect(t.shown().rev).toBe(1);
    expect(t.getTable).toHaveBeenCalledTimes(2);
    // A resposta é de antes da última mudança: pede de novo.
    await t.reply();
    await t.reply();
    expect(t.shown()).toEqual(t.current());
    expect(t.getTable).toHaveBeenCalledTimes(3);
    t.change(moved(base, 4));
    expect(t.shown().state).toEqual(moved(base, 4));
    expect(t.getTable).toHaveBeenCalledTimes(3);
  });

  it('catches a change that arrived before the table itself', async () => {
    const t = await setup();
    t.change(moved(base, 9));
    await t.reply();
    await t.reply();
    expect(t.shown().state).toEqual(moved(base, 9));
  });

  it('ignores a late answer after the table closed', async () => {
    const t = await setup();
    await t.reply();
    t.change(moved(base, 1), { lost: true });
    t.change(moved(base, 2));
    t.close();
    await t.reply();
    expect(t.store.tableSnapshot()).toEqual({ status: 'lobby', notice: 'fim' });
  });
});
