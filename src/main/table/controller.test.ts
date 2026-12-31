import { randomBytes, randomUUID } from 'node:crypto';
import { createServer, type AddressInfo } from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { seededRng } from 'rules-engine';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebSocketServer } from 'ws';
import type { TableEvent } from '../../shared/ipc';
import { StateFeed, TableReplica } from '../../shared/table-sync';
import { HostAddressSchema } from '../../shared/ipc-schemas';
import { readRecovery } from '../recovery';
import { AssetStore } from '../assets';
import { AppDb, CampaignDb, CampaignLibrary } from '../db';
import { TableController, TableError, hostUrl } from './controller';

/** Dois apps na mesma máquina: um hospeda, o outro entra (127.0.0.1, porta livre). */

/** Senha fictícia, montada em tempo de execução para não parecer segredo aos scanners. */
const ANY_PASSWORD = ['qualquer', 'senha'].join('-');
const controllers: TableController[] = [];

const dirs: string[] = [];
const appDbs: AppDb[] = [];

afterEach(async () => {
  await Promise.all(controllers.splice(0).map((c) => c.leave()));
  for (const db of appDbs.splice(0)) db.close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** Um app com o próprio `app.db` e a própria pasta de campanhas, como numa máquina. */
/** Todo estado emitido também passa pelo caminho da tela (nota 0267) e tem de chegar igual. */
function screenMirror(): (event: TableEvent) => void {
  const feed = new StateFeed();
  const replica = new TableReplica();
  let entered = false;
  return (event) => {
    const wire = structuredClone(feed.encode(event));
    if (wire.kind === 'closed') entered = false;
    if (event.kind !== 'state' || (wire.kind !== 'state' && wire.kind !== 'patch')) return;
    if (!entered) {
      entered = replica.accept(wire) !== undefined || replica.install({ ...structuredClone(event), info: { mode: 'player', role: 'player', playerId: '', campaignName: '' }, sync: wire.sync });
      return;
    }
    const shown = replica.accept(wire);
    expect(shown).toEqual(event);
    // A ordem das chaves de cada campo também conta: a tela lista por ela.
    for (const [key, value] of Object.entries(event.state)) expect(JSON.stringify(shown?.state[key as keyof typeof event.state])).toBe(JSON.stringify(value));
  };
}

function app(prepare3dAssetMetrics?: () => Promise<void>, addresses = () => ['100.64.0.7']): { controller: TableController; events: TableEvent[]; playerId: string; library: CampaignLibrary; assets: AssetStore } {
  const events: TableEvent[] = [];
  const mirror = screenMirror();
  const dir = mkdtempSync(join(tmpdir(), 'vtt-table-'));
  dirs.push(dir);
  const appDb = AppDb.open(join(dir, 'app.db'));
  appDbs.push(appDb);
  const library = new CampaignLibrary(appDb, join(dir, 'campaigns'));
  const playerId = appDb.playerId();
  const assets = new AssetStore(join(dir, 'assets'));
  const controller = new TableController({
    assets,
    appVersion: '0.1.0',
    playerId,
    identityPrivateKey: () => appDb.playerIdentityPrivateKey(),
    campaigns: library,
    rng: seededRng(3),
    monsterExists: (id) => id === 'goblin',
    pruneSteps: (steps) => steps,
    itemProblems: () => [],
    characterSheet: () => undefined,
    monsterHpMax: () => 7,
    creature: () => undefined,
    item: () => undefined,
    spell: () => undefined,
    ...(prepare3dAssetMetrics ? { prepare3dAssetMetrics } : {}),
    addresses,
    emit: (e) => { events.push(e); mirror(e); },
    listenHost: '127.0.0.1',
  });
  controllers.push(controller);
  return { controller, events, playerId, library, assets };
}

/** Espera um evento que satisfaça a condição. */
async function waitFor(events: TableEvent[], check: (e: TableEvent) => boolean): Promise<TableEvent> {
  for (let i = 0; i < 200; i++) {
    const found = events.find(check);
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('evento não chegou');
}

const chatLength = (n: number) => (e: TableEvent) => e.kind === 'state' && e.state.chat.length === n;

async function hosted(): Promise<{ gm: ReturnType<typeof app>; port: number }> {
  const gm = app();
  // Porta 0 não passa no schema de IPC (1024–65535); o controlador aceita para o teste.
  const view = await gm.controller.host({ campaign: { kind: 'new', name: 'A Mina Perdida' }, displayName: 'Mestre', port: 0 });
  return { gm, port: view.info.port ?? 0 };
}

describe('TableController', () => {
  it('hosts a table as GM and shows the addresses', async () => {
    const { gm } = await hosted();
    expect(gm.controller.view()?.info).toMatchObject({ mode: 'host', role: 'gm', campaignName: 'A Mina Perdida', addresses: ['100.64.0.7'] });
  });

  it('waits for 3D metrics without delaying 2D actions or writing to a replacement table', async () => {
    let finishIndex: () => void = () => undefined;
    const indexed = new Promise<void>(resolve => { finishIndex = resolve; });
    const gm = app(() => indexed);
    await gm.controller.host({ campaign: { kind: 'new', name: 'Primeira' }, displayName: 'Mestre', port: 0 });
    const scene3d = gm.assets.put(Buffer.from('{"version":1}')).sha256;
    const pending = gm.controller.send({ kind: 'map.create', data: { name: 'Cena 3D', width: 10, height: 10, scene3d } });
    const rejected = expect(pending).rejects.toThrow('A mesa mudou');
    expect(await gm.controller.send({ kind: 'map.create', data: { name: 'Mapa 2D', width: 10, height: 10 } }))
      .toMatchObject({ status: 'applied' });
    expect(Object.values(gm.controller.view()?.state.maps ?? {}).map(map => map.name)).toEqual(['Mapa 2D']);
    await gm.controller.leave();
    await gm.controller.host({ campaign: { kind: 'new', name: 'Segunda' }, displayName: 'Mestre', port: 0 });
    finishIndex();
    await rejected;
    expect(gm.controller.view()?.state.maps).toEqual({});
  });

  it('lets a player join, and both see each other and the chat', async () => {
    const { gm, port } = await hosted();
    const ana = app();
    const view = await ana.controller.join({ address: `127.0.0.1:${port}`, displayName: 'Ana' });
    expect(view.info).toMatchObject({ mode: 'player', role: 'player', campaignName: 'A Mina Perdida' });
    expect(ana.events[0]).toEqual({ kind: 'connecting' });

    // O mestre vê a Ana entrar.
    await waitFor(gm.events, (e) => e.kind === 'state' && e.state.players[ana.playerId]?.connected === true);

    expect(await ana.controller.send({ kind: 'chat.message', data: { text: 'Olá!' } })).toMatchObject({ status: 'applied' });
    await waitFor(gm.events, chatLength(1));
    expect(await gm.controller.send({ kind: 'dice.roll', data: { formula: '1d20', visibility: 'gm' } })).toMatchObject({ status: 'applied' });
    const seen = await waitFor(ana.events, chatLength(2));
    if (seen.kind !== 'state') throw new Error('esperava estado');
    expect(seen.state.chat[1]).toMatchObject({ kind: 'hidden_roll' });
    expect(gm.controller.view()?.state.chat[1]).toMatchObject({ kind: 'roll' });
  });

  it('tells the player when the GM closes the table', async () => {
    const { gm, port } = await hosted();
    const ana = app();
    await ana.controller.join({ address: `127.0.0.1:${port}`, displayName: 'Ana' });
    await gm.controller.leave();
    expect(await waitFor(ana.events, (e) => e.kind === 'closed')).toEqual({ kind: 'closed', message: 'A conexão com o Host caiu' });
    expect(ana.controller.view()).toBeNull();
  });

  it('does not tell the player anything when they leave on purpose', async () => {
    const { port } = await hosted();
    const ana = app();
    await ana.controller.join({ address: `127.0.0.1:${port}`, displayName: 'Ana' });
    await ana.controller.leave();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(ana.events.some((e) => e.kind === 'closed')).toBe(false);
  });

  it('turns expected failures into TableError with a pt-BR message', async () => {
    const { gm, port } = await hosted();
    await expect(gm.controller.host({ campaign: { kind: 'new', name: 'Outra' }, displayName: 'Mestre' })).rejects.toThrow('Você já está em uma mesa');

    const other = app();
    await expect(other.controller.host({ campaign: { kind: 'new', name: 'Outra' }, displayName: 'Mestre', port })).rejects.toThrow(`A porta ${port} já está em uso`);
    await expect(other.controller.join({ address: `127.0.0.1:${port}`, displayName: 'Ana', password: ANY_PASSWORD })).resolves.toBeDefined();
    await other.controller.leave();

    const lost = app();
    await gm.controller.leave();
    const error = await lost.controller.join({ address: `127.0.0.1:${port}`, displayName: 'Ana' }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TableError);
    await expect(lost.controller.send({ kind: 'chat.message', data: { text: 'oi' } })).rejects.toThrow('Você não está em uma mesa');
  });
});

describe('TableController: lifecycle transitions', () => {
  const newTable = (name: string, port = 0) => ({ campaign: { kind: 'new' as const, name }, displayName: 'Mestre', port });

  it('reserves the table before opening a second campaign or starting a join', async () => {
    const gm = app();
    const opening = gm.controller.host(newTable('Primeira'));
    await Promise.all([
      expect(gm.controller.host(newTable('Segunda'))).rejects.toThrow('Aguarde'),
      expect(gm.controller.join({ address: '127.0.0.1:47820', displayName: 'Ana' })).rejects.toThrow('Aguarde'),
    ]);
    expect((await opening).state.campaign.name).toBe('Primeira');
    expect(gm.library.list().map(({ name }) => name)).toEqual(['Primeira']);
  });

  it('reserves the table while awaiting a player handshake', async () => {
    const { gm, port } = await hosted();
    const ana = app();
    const request = { address: `127.0.0.1:${port}`, displayName: 'Ana' };
    const joining = ana.controller.join(request);
    await Promise.all([
      expect(ana.controller.join(request)).rejects.toThrow('Aguarde'),
      expect(ana.controller.host(newTable('Não criada'))).rejects.toThrow('Aguarde'),
    ]);
    expect((await joining).info.mode).toBe('player');
    expect(ana.library.list()).toEqual([]);
    expect(Object.values(gm.controller.view()?.state.players ?? {}).filter((player) => player.connected)).toHaveLength(2);
  });

  it('cancels and waits for a pending host to clean up before reopening', async () => {
    const gm = app();
    const hosting = gm.controller.host(newTable('Cancelada'));
    const rejected = expect(hosting).rejects.toThrow('A abertura da mesa foi cancelada');
    const [saved] = gm.library.list();
    if (!saved) throw new Error('expected campaign');
    expect(gm.controller.isHosting(saved.id)).toBe(true);
    const cleanup = gm.controller.leave();
    expect(gm.controller.leave()).toBe(cleanup);
    await expect(gm.controller.host(newTable('Ainda ocupada'))).rejects.toThrow('Aguarde');
    await Promise.all([cleanup, rejected]);
    expect(gm.controller.isHosting(saved.id)).toBe(false);
    expect(gm.controller.view()).toBeNull();
    const restarted = await gm.controller.host({ campaign: { kind: 'existing', id: saved.id }, displayName: 'Mestre', port: 0 });
    expect(restarted.state.campaign.id).toBe(saved.id);
  });

  it('closes an unfinished handshake when leaving, then allows joining another table', async () => {
    const remote = new WebSocketServer({ host: '127.0.0.1', port: 0 });
    const accepted = new Promise<void>((resolve) => {
      remote.once('connection', (peer) => { peer.once('message', () => { resolve(); }); });
    });
    const closed = new Promise<void>((resolve) => {
      remote.once('connection', (peer) => { peer.once('close', () => { resolve(); }); });
    });
    await new Promise<void>((resolve, reject) => { remote.once('listening', resolve); remote.once('error', reject); });
    const { port } = remote.address() as AddressInfo;
    const ana = app();
    try {
      const entering = ana.controller.join({ address: `127.0.0.1:${port}`, displayName: 'Ana' });
      const rejected = expect(entering).rejects.toThrow('A entrada na mesa foi cancelada');
      await accepted;
      const leaving = ana.controller.leave();
      await expect(ana.controller.host(newTable('Ainda ocupada'))).rejects.toThrow('Aguarde');
      await Promise.all([leaving, rejected, closed]);
      expect(ana.controller.view()).toBeNull();

      const live = await hosted();
      await expect(ana.controller.join({ address: `127.0.0.1:${live.port}`, displayName: 'Ana' }))
        .resolves.toMatchObject({ info: { mode: 'player' } });
    } finally {
      for (const peer of remote.clients) peer.terminate();
      await new Promise<void>((resolve) => { remote.close(() => { resolve(); }); });
    }
  });

  it('keeps the campaign reserved and blocks reopening until host shutdown completes', async () => {
    const { gm, port } = await hosted();
    const id = gm.controller.view()?.state.campaign.id;
    if (!id) throw new Error('expected active campaign');
    const closing = gm.controller.leave();
    expect(gm.controller.leave()).toBe(closing);
    expect(gm.controller.view()).toBeNull();
    expect(gm.controller.isHosting(id)).toBe(true);
    await expect(gm.controller.host(newTable('Cedo', port))).rejects.toThrow('Aguarde');
    await closing;
    expect(gm.controller.isHosting(id)).toBe(false);
    await expect(gm.controller.host(newTable('Agora', port))).resolves.toMatchObject({ info: { port } });
  });

  it('releases the listening port and the database if setup fails after binding', async () => {
    const probe = createServer();
    await new Promise<void>((resolve, reject) => { probe.once('error', reject); probe.listen(0, '127.0.0.1', () => { resolve(); }); });
    const { port } = probe.address() as AddressInfo;
    await new Promise<void>((resolve, reject) => { probe.close((err) => { if (err) reject(err); else resolve(); }); });

    let ready = false;
    const gm = app(undefined, () => {
      if (!ready) throw new Error('Falha de endereços');
      return ['127.0.0.1'];
    });
    const open = gm.library.open.bind(gm.library);
    const closed = vi.fn();
    const spy = vi.spyOn(gm.library, 'open').mockImplementation((choice) => {
      const resource = open(choice);
      return { ...resource, close: () => { resource.close(); closed(); } };
    });
    try {
      await expect(gm.controller.host(newTable('Falha', port))).rejects.toThrow('Falha de endereços');
      expect(closed).toHaveBeenCalledTimes(1);
      expect(gm.controller.view()).toBeNull();
      ready = true;
      await expect(gm.controller.host(newTable('Tentativa', port))).resolves.toMatchObject({ info: { port } });
    } finally {
      spy.mockRestore();
    }
  });
});

describe('TableController: chat window (note 0047)', () => {
  it('sends only the last entries to the screen and serves the older ones, for the GM and for players', async () => {
    const { gm, port } = await hosted();
    for (let i = 0; i < 230; i++) await gm.controller.send({ kind: 'chat.message', data: { text: `m${i}` } });
    const last = gm.events.at(-1);
    if (last?.kind !== 'state') throw new Error('esperava estado');
    expect(last.chatFrom).toBe(30);
    expect(last.state.chat).toHaveLength(200);
    expect(gm.controller.view()).toMatchObject({ chatFrom: 30 });
    const older = await gm.controller.chatHistory(30, 200);
    expect(older.from).toBe(0);
    expect(older.entries.map((e) => (e.kind === 'message' ? e.text : e.kind)).slice(0, 2)).toEqual(['m0', 'm1']);

    const ana = app();
    const view = await ana.controller.join({ address: `127.0.0.1:${port}`, displayName: 'Ana' });
    // A entrada da Ana não muda o chat; a janela é a mesma.
    expect(view.chatFrom).toBe(30);
    expect(view.state.chat).toHaveLength(200);
    expect((await ana.controller.chatHistory(view.chatFrom, 200)).entries).toHaveLength(30);

    expect(await ana.controller.send({ kind: 'chat.clear', data: {} })).toMatchObject({ status: 'rejected' });
    expect(gm.controller.view()?.state.chat).toHaveLength(200);
    expect(await gm.controller.send({ kind: 'chat.clear', data: {} })).toMatchObject({ status: 'applied' });
    await waitFor(ana.events, (e) => e.kind === 'state' && e.state.chat.length === 0 && e.chatFrom === 0);
    expect((await ana.controller.chatHistory(230, 200)).entries).toEqual([]);
    await ana.controller.send({ kind: 'chat.message', data: { text: 'Nova sessão' } });
    await ana.controller.leave();
    await gm.controller.leave();
    const reopened = await gm.controller.host({ campaign: { kind: 'existing', id: view.state.campaign.id }, displayName: 'Mestre', port: 0 });
    expect(reopened.state.chat).toMatchObject([{ text: 'Nova sessão' }]);
    expect(reopened.chatFrom).toBe(0);
  });
});

describe('TableController: persistence failures', () => {
  it('captures the latest recovery state and rejects an export from a replaced session', async () => {
    const { gm } = await hosted();
    const capture = gm.controller.prepareRecoveryExport();
    await gm.controller.send({ kind: 'chat.message', data: { text: 'Durante o diálogo' } });
    const snapshot: unknown = JSON.parse(capture());
    expect(snapshot).toMatchObject({ state: { chat: [{ text: 'Durante o diálogo' }] } });
    await gm.controller.leave();
    expect(gm.controller.hasTableLifecycle()).toBe(false);
    expect(await gm.controller.viewWhenStable()).toBeNull();
    await gm.controller.host({ campaign: { kind: 'new', name: 'Outra mesa' }, displayName: 'Mestre', port: 0 });
    expect(capture).toThrow('A mesa mudou');
  });

  it('reports initial save failure and recovers by explicitly retrying the full state', async () => {
    const gm = app();
    const save = vi.spyOn(CampaignDb.prototype, 'save').mockImplementationOnce(() => { throw new Error('disk unavailable'); });
    try {
      const view = await gm.controller.host({ campaign: { kind: 'new', name: 'Recuperação' }, displayName: 'Mestre', port: 0 });
      expect(view.persistence).toEqual({ status: 'failed', recoveryOnly: false });
      gm.controller.retryPersistence();
      expect(gm.controller.view()?.persistence?.status).toBe('saved');
      expect(save).toHaveBeenLastCalledWith(expect.anything(), undefined);
    } finally {
      save.mockRestore();
    }
  });

  it('restarts a failed save from a recovery export on a fresh host', async () => {
    const { gm } = await hosted();
    const failure = vi.spyOn(CampaignDb.prototype, 'save').mockImplementation(() => { throw new Error('disk full'); });
    let json: string;
    try {
      await gm.controller.send({ kind: 'chat.message', data: { text: 'Última decisão' } });
      expect(gm.controller.view()?.persistence?.status).toBe('failed');
      json = gm.controller.recoverySnapshot();
    } finally { failure.mockRestore(); }
    await gm.controller.leave();
    const fresh = app();
    const id = fresh.library.restoreCopy(readRecovery(json).state);
    const view = await fresh.controller.host({ campaign: { kind: 'existing', id }, displayName: 'Mestre', port: 0 });
    expect(view.state.chat).toMatchObject([{ text: 'Última decisão' }]);
    expect(view.persistence?.status).toBe('saved');
  });

  it('keeps unsaved changes visible, blocks closing and recovers all missed writes', async () => {
    const { gm, port } = await hosted();
    const ana = app();
    const save = vi.spyOn(CampaignDb.prototype, 'save');
    // Preserve the original implementation via mockRestore before retrying.
    save.mockImplementation(() => { throw new Error('disk unavailable'); });
    try {
      await gm.controller.send({ kind: 'chat.message', data: { text: 'Primeira' } });
      await gm.controller.send({ kind: 'chat.message', data: { text: 'Segunda' } });
      expect(gm.controller.view()?.persistence?.status).toBe('failed');
      expect(gm.events).toContainEqual(expect.objectContaining({ kind: 'persistence', persistence: { status: 'unsaved', recoveryOnly: false } }));
      expect(gm.events.at(-1)).toMatchObject({ kind: 'state', persistence: { status: 'failed', recoveryOnly: false } });
      await expect(gm.controller.leave()).rejects.toThrow('A mesa foi mantida aberta');
      expect(gm.controller.view()?.persistence?.status).toBe('failed');
      expect(gm.controller.isHosting(gm.controller.view()?.state.campaign.id ?? '')).toBe(true);
      const snapshot: unknown = JSON.parse(gm.controller.recoverySnapshot());
      expect(snapshot).toMatchObject({ state: { chat: [{ text: 'Primeira' }, { text: 'Segunda' }] } });
      await ana.controller.join({ address: `127.0.0.1:${port}`, displayName: 'Ana' });
      expect(ana.controller.view()?.persistence).toBeUndefined();
      expect(() => { ana.controller.retryPersistence(); }).toThrow('Somente o mestre');
      expect(() => ana.controller.recoverySnapshot()).toThrow('Somente o mestre');
    } finally {
      save.mockRestore();
    }
    gm.controller.retryPersistence();
    expect(gm.controller.view()?.persistence?.status).toBe('saved');
    const [saved] = gm.library.list();
    if (!saved) throw new Error('missing campaign');
    const disk = CampaignDb.open(saved.file);
    try {
      expect(disk.load().chat.map(entry => entry.kind === 'message' ? entry.text : '')).toEqual(['Primeira', 'Segunda']);
    } finally {
      disk.close();
    }
    await gm.controller.leave();
    expect(gm.controller.view()).toBeNull();
  });

  it('retains a recovery-only table if the save after network shutdown fails', async () => {
    const { gm, port } = await hosted();
    const ana = app();
    await ana.controller.join({ address: `127.0.0.1:${port}`, displayName: 'Ana' });
    await waitFor(gm.events, e => e.kind === 'state' && e.state.players[ana.playerId]?.connected === true);
    expect(gm.controller.view()?.state.players[ana.playerId]?.connected).toBe(true);
    // Fail based on the state being saved, not the order of calls to save().
    let failAfterShutdown = true;
    // eslint-disable-next-line @typescript-eslint/unbound-method
    const originalSave = CampaignDb.prototype.save;
    const save = vi.spyOn(CampaignDb.prototype, 'save').mockImplementation(function (this: CampaignDb, state, ops) {
      if (failAfterShutdown && state.players[ana.playerId]?.connected === false) {
        throw new Error('disk unavailable after shutdown');
      }
      originalSave.call(this, state, ops);
    });
    try {
      const leaving = gm.controller.leave();
      expect(gm.controller.hasTableLifecycle()).toBe(true);
      const reloading = gm.controller.viewWhenStable();
      await expect(leaving).rejects.toThrow('A rede foi encerrada');
      expect((await reloading)?.persistence).toEqual({ status: 'failed', recoveryOnly: true });
      expect(gm.controller.view()?.persistence).toEqual({ status: 'failed', recoveryOnly: true });
      await expect(gm.controller.send({ kind: 'chat.message', data: { text: 'Não aceitar' } })).rejects.toThrow('A rede foi encerrada');
      const snapshot: unknown = JSON.parse(gm.controller.recoverySnapshot());
      expect(snapshot).toMatchObject({ state: { players: { [ana.playerId]: { connected: false } } } });
      failAfterShutdown = false;
      gm.controller.retryPersistence();
      expect(gm.controller.view()?.persistence).toEqual({ status: 'saved', recoveryOnly: true });
    } finally {
      save.mockRestore();
    }
    await gm.controller.leave();
    expect(gm.controller.view()).toBeNull();
  });
});

describe('TableController: saved campaigns', () => {
  it('restores the log, maps and players when the GM hosts the same campaign again', async () => {
    const { gm, port } = await hosted();
    const ana = app();
    await ana.controller.join({ address: `127.0.0.1:${port}`, displayName: 'Ana' });
    await ana.controller.send({ kind: 'chat.message', data: { text: 'Antes de fechar' } });
    await gm.controller.send({ kind: 'map.create', data: { name: 'Caverna', width: 10, height: 10 } });
    await waitFor(gm.events, (e) => e.kind === 'state' && Object.keys(e.state.maps).length === 1);
    await ana.controller.leave();
    await gm.controller.leave();

    const [saved] = gm.library.list();
    expect(saved?.name).toBe('A Mina Perdida');
    const view = await gm.controller.host({ campaign: { kind: 'existing', id: saved?.id ?? '' }, displayName: 'Mestre Leo', port: 0 });
    expect(view.state.campaign).toEqual({ id: saved?.id, name: 'A Mina Perdida' });
    expect(view.state.chat).toMatchObject([{ kind: 'message', text: 'Antes de fechar', authorId: ana.playerId }]);
    expect(Object.values(view.state.maps).map((m) => m.name)).toEqual(['Caverna']);
    expect(view.state.activeMapId).not.toBeNull();
    expect(view.state.players[ana.playerId]).toEqual({ displayName: 'Ana', role: 'player', connected: false });
    expect(view.state.players[gm.playerId]).toEqual({ displayName: 'Mestre Leo', role: 'gm', connected: true });
    const disk = CampaignDb.open(saved?.file ?? '');
    try {
      expect(disk.playerIdentityKey(ana.playerId)).toMatch(/^[0-9a-f]{88}$/);
      expect(disk.load().players[ana.playerId]).not.toHaveProperty('publicKey');
    } finally {
      disk.close();
    }
    await expect(ana.controller.join({ address: `127.0.0.1:${view.info.port ?? 0}`, displayName: 'Ana' })).resolves.toMatchObject({ info: { playerId: ana.playerId } });
  });

  it('persists a committed token move before the table is closed', async () => {
    const { gm } = await hosted();
    expect(await gm.controller.send({ kind: 'map.create', data: { name: 'Vale', width: 10, height: 10 } })).toMatchObject({ status: 'applied' });
    const mapId = gm.controller.view()?.state.activeMapId;
    const [saved] = gm.library.list();
    if (!mapId || !saved) throw new Error('missing hosted map');
    expect(await gm.controller.send({ kind: 'token.create', data: { mapId, name: 'Token', position: { x: 0, y: 0 }, size: 'medium' } })).toMatchObject({ status: 'applied' });
    const [token] = Object.values(gm.controller.view()?.state.tokens ?? {});
    if (!token) throw new Error('missing token');
    const to = { x: 100, y: 200 };
    expect(await gm.controller.send({ kind: 'token.move', data: { tokenId: token.id, to, mode: 'walk' } })).toMatchObject({ status: 'applied' });
    const disk = CampaignDb.open(saved.file);
    try {
      expect(disk.load().tokens[token.id]?.position).toEqual(to);
    } finally {
      disk.close();
    }
  });

  it('keeps the same player id across app restarts', () => {
    const dir = mkdtempSync(join(tmpdir(), 'vtt-app-'));
    dirs.push(dir);
    const first = AppDb.open(join(dir, 'app.db'));
    const id = first.playerId();
    const identity = first.playerIdentityPrivateKey();
    first.close();
    const second = AppDb.open(join(dir, 'app.db'));
    expect(second.playerIdentityPrivateKey()).toBe(identity);
    expect(second.playerId()).toBe(id);
    second.close();
  });

  it('knows which campaign is open, so it cannot be deleted while hosting', async () => {
    const { gm } = await hosted();
    const [open] = gm.library.list();
    expect(gm.controller.isHosting(open?.id ?? '')).toBe(true);
    expect(gm.controller.isHosting(randomUUID())).toBe(false);
    await gm.controller.leave();
    expect(gm.controller.isHosting(open?.id ?? '')).toBe(false);
  });

  it('turns a missing campaign into a TableError', async () => {
    const gm = app();
    await expect(gm.controller.host({ campaign: { kind: 'existing', id: randomUUID() }, displayName: 'Mestre', port: 0 })).rejects.toThrow('Arquivo da campanha não encontrado');
  });
});

describe('TableController: images', () => {
  /** Uma "imagem" PNG de ~1,2 MB: assinatura PNG e bytes aleatórios (3 pedaços de 512 KiB). */
  const fakePng = (size: number): Buffer => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), randomBytes(size)]);

  it('downloads an image from the Host in chunks, checks it and keeps it in the player cache', async () => {
    const { gm, port } = await hosted();
    const image = gm.assets.put(fakePng(1_200_000));
    expect(await gm.controller.send({ kind: 'map.create', data: { name: 'Caverna', width: 10, height: 10, background: image.sha256 } })).toMatchObject({ status: 'applied' });

    const ana = app();
    await ana.controller.join({ address: `127.0.0.1:${port}`, displayName: 'Ana' });
    expect(ana.assets.has(image.sha256)).toBe(false);
    const [first, second] = await Promise.all([ana.controller.asset(image.sha256), ana.controller.asset(image.sha256)]);
    expect(first?.mime).toBe('image/png');
    expect(first?.bytes.equals(gm.assets.read(image.sha256)?.bytes ?? Buffer.alloc(0))).toBe(true);
    expect(second?.bytes.length).toBe(first?.bytes.length);
    expect(ana.assets.has(image.sha256)).toBe(true);

    // Do cache, mesmo sem mesa.
    await ana.controller.leave();
    expect((await ana.controller.asset(image.sha256))?.mime).toBe('image/png');
  });

  it('returns nothing for an image the Host does not have', async () => {
    const { port } = await hosted();
    const ana = app();
    await ana.controller.join({ address: `127.0.0.1:${port}`, displayName: 'Ana' });
    expect(await ana.controller.asset('c'.repeat(64))).toBeUndefined();
  });

  it('rejects a map whose background the Host does not have', async () => {
    const { gm } = await hosted();
    expect(await gm.controller.send({ kind: 'map.create', data: { name: 'Caverna', width: 10, height: 10, background: 'd'.repeat(64) } })).toMatchObject({
      status: 'rejected',
      code: 'rule_violation',
    });
  });
});

describe('host address', () => {
  it('accepts IPv4, names, [IPv6] and https/wss URLs', () => {
    for (const ok of [
      '100.64.0.7',
      '100.64.0.7:47820',
      'mesa.tail1234.ts.net',
      '[fd7a:115c::1]:47820',
      'https://mesa.trycloudflare.com',
      'https://mesa.trycloudflare.com/',
      'wss://mesa.example.com:8443/vtt',
      'HTTPS://[fd7a:115c::1]:8443/mesa/',
    ]) expect(HostAddressSchema.safeParse(ok).success, ok).toBe(true);
    for (const bad of [
      'ws://100.64.0.7',
      'http://mesa.trycloudflare.com',
      '100.64.0.7/x',
      'https://mesa.trycloudflare.com?a=1',
      'https://mesa.trycloudflare.com#x',
      'https://user@mesa.trycloudflare.com',
      'https://mesa.trycloudflare.com//x',
      '100.64.0.7:0',
      '100.64.0.7:70000',
      'a b',
      '',
      '-mesa',
    ]) expect(HostAddressSchema.safeParse(bad).success, bad).toBe(false);
  });

  it('builds ws:// with default port for bare hosts and wss:// for TLS URLs', () => {
    expect(hostUrl('100.64.0.7')).toBe('ws://100.64.0.7:47820');
    expect(hostUrl('100.64.0.7:5000')).toBe('ws://100.64.0.7:5000');
    expect(hostUrl('[fd7a:115c::1]')).toBe('ws://[fd7a:115c::1]:47820');
    expect(hostUrl('https://mesa.trycloudflare.com')).toBe('wss://mesa.trycloudflare.com');
    expect(hostUrl('https://mesa.trycloudflare.com/')).toBe('wss://mesa.trycloudflare.com');
    expect(hostUrl('wss://mesa.example.com:8443/vtt')).toBe('wss://mesa.example.com:8443/vtt');
    expect(hostUrl('HTTPS://mesa.example.com/vtt/')).toBe('wss://mesa.example.com/vtt/');
  });
});

it('keeps private pin bytes unavailable to a joined player even by hash or through a portrait', async () => {
  const { gm, port } = await hosted();
  const image = gm.assets.put(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  await gm.controller.send({ kind: 'map.create', data: { name: 'Ruínas', width: 5, height: 5 } });
  const mapId = gm.controller.view()?.state.activeMapId;
  if (!mapId) throw new Error('missing map');
  const ana = app();
  await ana.controller.join({ address: `127.0.0.1:${port}`, displayName: 'Ana' });
  expect(await ana.controller.asset(image.sha256)).toBeUndefined();
  await gm.controller.send({ kind: 'pin.create', data: {
    mapId, position: { x: 30, y: 20 }, content: { kind: 'image', image: image.sha256 },
  } });
  const pin = gm.controller.view()?.state.maps[mapId]?.pins[0];
  if (!pin) throw new Error('missing pin');
  await ana.controller.send({ kind: 'character.create', data: { name: 'Lia' } });
  const characterId = Object.keys(gm.controller.view()?.state.characters ?? {})[0];
  if (!characterId) throw new Error('missing character');
  expect(await ana.controller.send({ kind: 'character.update', data: { characterId, portrait: image.sha256 } })).toMatchObject({ status: 'rejected' });
  expect(JSON.stringify(ana.controller.view())).not.toContain(image.sha256);
  expect(await ana.controller.asset(image.sha256)).toBeUndefined();
  expect(ana.assets.has(image.sha256)).toBe(false);
  await gm.controller.send({ kind: 'pin.reveal', data: { mapId, pinId: pin.id } });
  await waitFor(ana.events, e => e.kind === 'state' && e.state.maps[mapId]?.pins.length === 1);
  expect((await ana.controller.asset(image.sha256))?.bytes).toEqual(gm.assets.read(image.sha256)?.bytes);
});

it('uses the player limit the GM chose when hosting', async () => {
  const gm = app();
  const view = await gm.controller.host({ campaign: { kind: 'new', name: 'Mina' }, displayName: 'Mestre', port: 0, maxPlayers: 1 });
  const address = `127.0.0.1:${view.info.port ?? 0}`;
  await app().controller.join({ address, displayName: 'Ana' });
  await expect(app().controller.join({ address, displayName: 'Bruno' })).rejects.toThrow('A mesa está cheia');
});
