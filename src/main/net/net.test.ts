import { randomUUID } from 'node:crypto';
import { generateIdentityPrivateKey, proveIdentity } from '../identity';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join as joinPath } from 'node:path';
import { seededRng } from 'rules-engine';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type RawData, WebSocket, WebSocketServer } from 'ws';
import type { AddressInfo } from 'node:net';
import { ASSET_CHUNK_BYTES, ClientMessageSchema, HandshakeChallengeSchema, type ClientMessage, defaultMapFog, defaultMapLighting, MAX_FRAME_BYTES, type SessionState, type VoiceCommand, type VoiceRoster, VoiceRosterSchema } from '../../shared/protocol';
import { PROTOCOL_VERSION } from '../../shared/versions';
import { AssetStore, sha256Hex } from '../assets';
import { HostSession } from '../session';
import type { SessionDeps } from '../session/context';
import { decode, encode, type OutgoingHostMessage } from './codec';
import { ConnectError, HostClient, type ConnectOptions } from './host-client';
import { HostServer, type HostServerOptions } from './host-server';
import { planStateTransfer } from './state-transfer';

/** Integração do transporte: Host e clientes reais em 127.0.0.1, porta livre. */

const GM = { playerId: randomUUID(), displayName: 'Mestre' };
/** Senhas fictícias, montadas em tempo de execução para não parecerem segredos aos scanners. */
const TABLE_PASSWORD = ['senha', 'da', 'mesa'].join('-');
const WRONG_PASSWORD = ['senha', 'errada'].join('-');
const servers: HostServer[] = [];
const clients: HostClient[] = [];
const sockets: WebSocket[] = [];
const controlledServers: WebSocketServer[] = [];

afterEach(async () => {
  vi.useRealTimers();
  for (const c of clients.splice(0)) c.close();
  for (const s of sockets.splice(0)) s.terminate();
  await Promise.all(servers.splice(0).map((s) => s.stop()));
  await Promise.all(controlledServers.splice(0).map((server) => new Promise<void>((resolve) => {
    for (const peer of server.clients) peer.terminate();
    server.close(() => { resolve(); });
  })));
});

async function host(options: Partial<HostServerOptions> = {}, deps: Partial<SessionDeps> = {}): Promise<{ server: HostServer; session: HostSession; url: string }> {
  const session = new HostSession({ id: randomUUID(), name: 'A Mina Perdida' }, GM, {
    rng: seededRng(1),
    now: () => 1763769600000,
    newId: randomUUID,
    monsterExists: () => true,
    pruneSteps: (steps) => steps,
    itemProblems: () => [],
    characterSheet: () => undefined,
    monsterHpMax: () => 7,
    creature: () => undefined,
    item: () => undefined,
    spell: () => undefined,
    assetExists: () => true,
    ...deps,
  });
  const server = new HostServer({ session, appVersion: '0.1.0', port: 0, host: '127.0.0.1', ...options });
  servers.push(server);
  const port = await server.start();
  return { server, session, url: `ws://127.0.0.1:${port}` };
}

async function join(url: string, displayName: string, extra: { playerId?: string; password?: string; protocolVersion?: number; identityPrivateKey?: string; onAccepted?: () => void; onAssetProgress?: (sha256: string, received: number, total: number) => void } = {}): Promise<HostClient> {
  const client = await HostClient.connect({ url, playerId: extra.playerId ?? randomUUID(), displayName, appVersion: '0.1.0', identityPrivateKey: generateIdentityPrivateKey(), ...extra });
  clients.push(client);
  return client;
}

/** Espera o estado do cliente satisfazer a condição. */
function until(client: HostClient, check: (state: SessionState) => boolean): Promise<SessionState> {
  if (check(client.state)) return Promise.resolve(client.state);
  return new Promise((resolve) => {
    const stop = client.subscribe((state) => {
      if (!check(state)) return;
      stop();
      resolve(state);
    });
  });
}

/** Cliente cru, para testar o que o `HostClient` nunca enviaria. */
async function raw(url: string): Promise<{ socket: WebSocket; next: () => Promise<Record<string, unknown>>; closed: Promise<number> }> {
  const socket = new WebSocket(url);
  sockets.push(socket);
  const queue: Record<string, unknown>[] = [];
  const waiting: ((m: Record<string, unknown>) => void)[] = [];
  socket.on('message', (data) => {
    const message = JSON.parse(Buffer.isBuffer(data) ? data.toString('utf8') : '{}') as Record<string, unknown>;
    const waiter = waiting.shift();
    if (waiter) waiter(message);
    else queue.push(message);
  });
  const closed = new Promise<number>((resolve) => socket.on('close', (code) => { resolve(code); }));
  await new Promise((resolve) => socket.once('open', resolve));
  const next = (): Promise<Record<string, unknown>> => {
    const queued = queue.shift();
    return queued ? Promise.resolve(queued) : new Promise((resolve) => waiting.push(resolve));
  };
  return { socket, next, closed };
}

/** Cenário de uso: sete mapas detalhados que permanecem na mesma campanha. */
function largeMaps(): SessionState['maps'] {
  return Object.fromEntries(Array.from({ length: 7 }, (_, i) => {
    const id = randomUUID();
    const map: SessionState['maps'][string] = {
      id, name: `Área ${i} 🏰`, width: 100, height: 100, background: null, cellPx: null, scene3d: null,
      fog: defaultMapFog(100, 100), lighting: defaultMapLighting(), lights: [], propLightOverrides: {}, traps: [], pins: [],
      walls: Array.from({ length: 1_200 }, (_, j) => ({
        id: randomUUID(), kind: 'wall', open: false, locked: false, layer: 'surface', source: 'manual',
        x1: j % 60, y1: Math.floor(j / 60), x2: j % 60 + 1, y2: Math.floor(j / 60),
      })),
    };
    return [id, map];
  }));
}

async function rawHandshake(socket: WebSocket, next: () => Promise<Record<string, unknown>>, playerId = randomUUID()): Promise<void> {
  socket.send(encode({ type: 'Handshake', payload: { protocolVersion: PROTOCOL_VERSION, appVersion: '0.1.0', playerId, displayName: 'Cru' } }));
  const challenge = HandshakeChallengeSchema.parse(await next());
  socket.send(encode({ type: 'HandshakeProof', replyTo: challenge.id, payload: proveIdentity(generateIdentityPrivateKey(), challenge.payload.campaignId, playerId, challenge.payload.nonce) }));
}

const connectError = async (promise: Promise<unknown>): Promise<ConnectError> => {
  try {
    await promise;
  } catch (err: unknown) {
    if (err instanceof ConnectError) return err;
    throw err;
  }
  throw new Error('esperava ConnectError');
};

describe('handshake', () => {
  it('accepts a player and sends the snapshot with them in it', async () => {
    const { url } = await host();
    const ana = await join(url, 'Ana');
    expect(ana.welcome).toMatchObject({ campaignName: 'A Mina Perdida', role: 'player', hostAppVersion: '0.1.0' });
    expect(Object.values(ana.state.players).map((p) => p.displayName).sort()).toEqual(['Ana', 'Mestre']);
  });

  it.each([172, PROTOCOL_VERSION + 1])('rejects protocol version %i with "Atualize o app"', async (protocolVersion) => {
    const { url } = await host();
    const err = await connectError(join(url, 'Ana', { protocolVersion }));
    expect(err).toMatchObject({ reason: 'protocol_mismatch', message: 'Atualize o app' });
  });

  it('checks the table password', async () => {
    const { url } = await host({ password: TABLE_PASSWORD });
    expect(await connectError(join(url, 'Ana'))).toMatchObject({ reason: 'bad_password', message: 'Senha da mesa incorreta' });
    expect(await connectError(join(url, 'Ana', { password: WRONG_PASSWORD }))).toMatchObject({ reason: 'bad_password' });
    await expect(join(url, 'Ana', { password: TABLE_PASSWORD })).resolves.toBeInstanceOf(HostClient);
  });

  it('rejects a player already connected, and anyone using the GM id', async () => {
    const { url } = await host();
    const playerId = randomUUID();
    await join(url, 'Ana', { playerId });
    expect(await connectError(join(url, 'Ana de novo', { playerId }))).toMatchObject({ reason: 'duplicate_player' });
    expect(await connectError(join(url, 'Impostor', { playerId: GM.playerId }))).toMatchObject({ reason: 'duplicate_player' });
  });

  it('requires the enrolled key after disconnect, even with the table password', async () => {
    const { url, session } = await host({ password: TABLE_PASSWORD });
    const playerId = randomUUID();
    const identityPrivateKey = generateIdentityPrivateKey();
    const ana = await join(url, 'Ana', { playerId, identityPrivateKey, password: TABLE_PASSWORD });
    ana.close();
    await vi.waitFor(() => { expect(session.isConnected(playerId)).toBe(false); });
    expect(await connectError(join(url, 'Impostor', { playerId, password: TABLE_PASSWORD }))).toMatchObject({ reason: 'identity_invalid' });
    expect(session.isConnected(playerId)).toBe(false);
    await expect(join(url, 'Ana', { playerId, identityPrivateKey, password: TABLE_PASSWORD })).resolves.toBeInstanceOf(HostClient);
  });

  it('does not allow a legacy identity to be claimed by the first connection', async () => {
    const { url, session } = await host();
    const playerId = randomUUID();
    session.connect({ playerId, displayName: 'Ana' });
    session.disconnect(playerId);
    expect(await connectError(join(url, 'Impostor', { playerId }))).toMatchObject({ reason: 'identity_required' });
    expect(session.isConnected(playerId)).toBe(false);
  });

  it('rejects a proof signed for a different challenge before admitting the player', async () => {
    const { url, session } = await host();
    const { socket, next } = await raw(url);
    const playerId = randomUUID();
    socket.send(encode({ type: 'Handshake', payload: { protocolVersion: PROTOCOL_VERSION, appVersion: '0.1.0', playerId, displayName: 'Ana' } }));
    const challenge = HandshakeChallengeSchema.parse(await next());
    const wrongNonce = challenge.payload.nonce === '0'.repeat(64) ? '1'.repeat(64) : '0'.repeat(64);
    socket.send(encode({ type: 'HandshakeProof', replyTo: challenge.id, payload: proveIdentity(generateIdentityPrivateKey(), challenge.payload.campaignId, playerId, wrongNonce) }));
    expect(await next()).toMatchObject({ type: 'HandshakeReject', payload: { reason: 'identity_invalid' } });
    expect(session.roleOf(playerId)).toBeUndefined();
  });

  it('rejects when the table is full', async () => {
    const { url } = await host({ maxPlayers: 1 });
    await join(url, 'Ana');
    expect(await connectError(join(url, 'Bruno'))).toMatchObject({ reason: 'session_full', message: 'A mesa está cheia' });
  });

  it('closes the socket when the Handshake does not arrive in time', async () => {
    const { url } = await host({ timings: { handshakeMs: 50 } });
    const { closed } = await raw(url);
    expect(await closed).toBe(1008);
  });

  it('ignores anything before the Handshake', async () => {
    const { url } = await host();
    const { socket, next } = await raw(url);
    socket.send(JSON.stringify({ type: 'Ping', id: randomUUID(), payload: { t: 1 } }));
    await rawHandshake(socket, next);
    expect((await next()).type).toBe('HandshakeAccept');
  });

  it('fails cleanly when nobody is listening', async () => {
    const { url, server } = await host();
    await server.stop();
    expect(await connectError(join(url, 'Ana'))).toMatchObject({ reason: 'connection_failed' });
  });
});

describe('voice', () => {
  it('sends the room to who arrives, relays signals and clears who drops', async () => {
    const { url } = await host();
    const connected = async () => {
      const playerId = randomUUID();
      const peer = await raw(url);
      await rawHandshake(peer.socket, peer.next, playerId);
      const roster = async (): Promise<VoiceRoster> => {
        for (;;) {
          const message = await peer.next();
          if (message.type === 'VoiceRoster') return VoiceRosterSchema.parse(message.payload);
        }
      };
      const command = (payload: VoiceCommand) => { peer.socket.send(JSON.stringify({ type: 'VoiceCommand', id: randomUUID(), payload })); };
      return { ...peer, playerId, roster, command };
    };
    const ana = await connected();
    expect((await ana.roster()).members).toEqual([]);
    ana.command({ action: 'join', muted: false });
    const session = (await ana.roster()).members[0]?.session ?? '';
    const bruno = await connected();
    expect((await bruno.roster()).members).toMatchObject([{ playerId: ana.playerId, audible: false }]);
    bruno.command({ action: 'join', muted: true });
    expect((await ana.roster()).members).toHaveLength(2);
    const data = { kind: 'description', type: 'offer', sdp: 'v=0' } as const;
    bruno.command({ action: 'signal', to: ana.playerId, session, data });
    expect(await ana.next()).toMatchObject({ type: 'VoiceSignal', payload: { from: bruno.playerId, data } });
    bruno.command({ action: 'audio', to: [ana.playerId], data: 'AAAA' });
    expect(await ana.next()).toMatchObject({ type: 'VoiceAudio', payload: { from: bruno.playerId, data: 'AAAA' } });
    bruno.socket.terminate();
    expect((await ana.roster()).members).toMatchObject([{ playerId: ana.playerId }]);
  });
});

describe('invalid messages', () => {
  it('answers with invalid_message and keeps the connection', async () => {
    const { url } = await host();
    const { socket, next } = await raw(url);
    await rawHandshake(socket, next);
    await next(); // HandshakeAccept
    await next(); // StateSnapshot
    await next(); // VoiceRoster

    socket.send('isto não é JSON');
    expect(await next()).toMatchObject({ type: 'Error', payload: { code: 'invalid_message' } });
    const id = randomUUID();
    socket.send(JSON.stringify({ type: 'Intent', id, payload: { kind: 'token.fly', data: {} } }));
    expect(await next()).toMatchObject({ type: 'Error', replyTo: id, payload: { code: 'invalid_message' } });
    socket.send(Buffer.from('binário'), { binary: true });
    expect(await next()).toMatchObject({ type: 'Error', payload: { code: 'invalid_message' } });

    socket.send(JSON.stringify({ type: 'Ping', id: randomUUID(), payload: { t: 7 } }));
    expect(await next()).toMatchObject({ type: 'Pong', payload: { t: 7 } });
  });

  it('compresses for clients that offer it and still accepts those that do not', async () => {
    const { url } = await host();
    const opened = async (perMessageDeflate: boolean): Promise<WebSocket> => {
      const socket = new WebSocket(url, { perMessageDeflate });
      await new Promise<void>((resolve, reject) => { socket.once('open', resolve); socket.once('error', reject); });
      return socket;
    };
    const modern = await opened(true);
    const plain = await opened(false);
    expect(modern.extensions).toContain('permessage-deflate');
    expect(plain.extensions).toBe('');
    modern.terminate();
    plain.terminate();
  });

  it('applies the 1 MiB limit to the decompressed frame', async () => {
    const { url } = await host();
    const socket = new WebSocket(url);
    await new Promise<void>((resolve) => { socket.once('open', resolve); });
    const code = new Promise<number>((resolve) => { socket.once('close', resolve); });
    // Alguns KB comprimidos que viram 8 MiB.
    socket.send(' '.repeat(8 * 1024 * 1024));
    expect(await code).toBe(1009);
  });

  it('closes the connection on frames over 1 MiB', async () => {
    const { url } = await host();
    const { socket, closed } = await raw(url);
    socket.send('x'.repeat(MAX_FRAME_BYTES + 1));
    expect(await closed).toBe(1009);
  });
});

/** Host de teste que confirma o handshake, mas deixa as respostas às ações sob controle do teste. */
async function controlledHost(options: Pick<ConnectOptions, 'intentTimeoutMs'>): Promise<{
  client: HostClient;
  next: (type: ClientMessage['type']) => Promise<ClientMessage>;
  reply: (message: OutgoingHostMessage) => void;
  frame: (bytes: string) => void;
  closed: Promise<void>;
}> {
  const { session } = await host();
  const server = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  controlledServers.push(server);
  await new Promise<void>((resolve) => { server.once('listening', resolve); });
  const connection = new Promise<WebSocket>((resolve) => {
    server.once('connection', (peer) => {
      peer.once('message', (data, binary) => {
        const decoded = decode(ClientMessageSchema, data, binary);
        if (!decoded.ok || decoded.value.type !== 'Handshake') throw new Error('esperava Handshake');
        const hello = decoded.value;
        const { campaign } = session.state;
        const challengeId = randomUUID();
        peer.send(encode({ type: 'HandshakeChallenge', id: challengeId, replyTo: hello.id, payload: { campaignId: campaign.id, nonce: '0'.repeat(64) } }));
        peer.once('message', (proofData, proofBinary) => {
          const proof = decode(ClientMessageSchema, proofData, proofBinary);
          if (!proof.ok || proof.value.type !== 'HandshakeProof' || proof.value.replyTo !== challengeId) throw new Error('esperava HandshakeProof');
          session.connect({ playerId: hello.payload.playerId, displayName: hello.payload.displayName });
          peer.send(encode({
            type: 'HandshakeAccept', replyTo: hello.id,
            payload: { protocolVersion: PROTOCOL_VERSION, hostAppVersion: '0.1.0', campaignId: campaign.id, campaignName: campaign.name, role: 'player' },
          }));
          peer.send(encode({ type: 'StateSnapshot', payload: { rev: session.rev, ...session.snapshotFor(hello.payload.playerId) } }));
          resolve(peer);
        });
      });
    });
  });
  const { port } = server.address() as AddressInfo;
  const client = await HostClient.connect({ url: `ws://127.0.0.1:${port}`, playerId: randomUUID(), displayName: 'Ana', appVersion: '0.1.0', identityPrivateKey: generateIdentityPrivateKey(), ...options });
  clients.push(client);
  const peer = await connection;
  const closed = new Promise<void>((resolve) => { peer.once('close', () => { resolve(); }); });
  const next = (type: ClientMessage['type']): Promise<ClientMessage> => new Promise((resolve) => {
    const receive = (data: RawData, binary: boolean): void => {
      const decoded = decode(ClientMessageSchema, data, binary);
      if (!decoded.ok || decoded.value.type !== type) return;
      peer.off('message', receive);
      resolve(decoded.value);
    };
    peer.on('message', receive);
  });
  return { client, next, reply: (message) => { peer.send(encode(message)); }, frame: (bytes) => { peer.send(bytes); }, closed };
}

/** O Pong garante que o cliente já processou as mensagens anteriores no mesmo socket. */
async function flushReplies(host: Awaited<ReturnType<typeof controlledHost>>): Promise<void> {
  const pong = host.next('Pong');
  host.reply({ type: 'Ping', payload: { t: 1 } });
  await pong;
}

describe('intent deadlines', () => {
  const intent = { kind: 'chat.message', data: { text: 'Olá' } } as const;

  it('times out unanswered intents independently and ignores late results', async () => {
    const remote = await controlledHost({ intentTimeoutMs: 100 });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const firstRequest = remote.next('Intent');
    const first = remote.client.send(intent);
    const firstId = (await firstRequest).id;
    await vi.advanceTimersByTimeAsync(50);
    const secondRequest = remote.next('Intent');
    const second = remote.client.send(intent);
    const secondId = (await secondRequest).id;
    await vi.advanceTimersByTimeAsync(50);
    expect(await first).toMatchObject({ status: 'rejected', code: 'internal_error', message: 'O Host não confirmou a ação a tempo. Confira o estado da mesa antes de repetir a ação.' });
    remote.reply({ type: 'IntentResult', replyTo: firstId, payload: { status: 'applied', rev: 1 } });
    remote.reply({ type: 'IntentResult', replyTo: secondId, payload: { status: 'applied', rev: 2 } });
    await flushReplies(remote);
    expect(await second).toEqual({ status: 'applied', rev: 2 });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cleans up pending actions on correlated errors and connection close', async () => {
    const remote = await controlledHost({ intentTimeoutMs: 100 });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const request = remote.next('Intent');
    const result = remote.client.send(intent);
    const id = (await request).id;
    remote.reply({ type: 'Error', replyTo: id, payload: { code: 'internal_error', message: 'Erro do Host' } });
    await flushReplies(remote);
    expect(await result).toEqual({ status: 'rejected', code: 'internal_error', message: 'Erro do Host' });
    expect(vi.getTimerCount()).toBe(0);

    const nextRequest = remote.next('Intent');
    const nextResult = remote.client.send(intent);
    await nextRequest;
    expect(vi.getTimerCount()).toBe(1);
    remote.client.close();
    expect(await nextResult).toMatchObject({ status: 'rejected', message: 'Conexão com o Host perdida' });
    // O ws também usa um timer de encerramento em cada ponta do socket.
    await remote.closed;
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('intents and patches', () => {
  it('applies a player intent and delivers the patch to everyone', async () => {
    const { url, session } = await host();
    const ana = await join(url, 'Ana');
    const bruno = await join(url, 'Bruno');
    await until(ana, (s) => Object.keys(s.players).length === 3);

    const result = await ana.send({ kind: 'chat.message', data: { text: 'Olá, mesa!' } });
    expect(result).toEqual({ status: 'applied', rev: session.rev });
    const seen = await until(bruno, (s) => s.chat.length === 1);
    expect(seen.chat[0]).toMatchObject({ kind: 'message', text: 'Olá, mesa!' });
    await until(ana, (s) => s.chat.length === 1);
    expect(ana.state).toEqual(session.state);
    expect(ana.rev).toBe(session.rev);
  });

  it('returns rejections only to the sender', async () => {
    const { url } = await host();
    const ana = await join(url, 'Ana');
    const result = await ana.send({ kind: 'map.create', data: { name: 'Caverna', width: 10, height: 10 } });
    expect(result).toMatchObject({ status: 'rejected', code: 'not_allowed' });
  });

  it('delivers the GM local intents through the same flow, hiding secret rolls', async () => {
    const changes: number[] = [];
    const { url, server, session } = await host({ onChange: (c) => changes.push(c.rev) });
    const ana = await join(url, 'Ana');
    const outcome = server.dispatch(GM.playerId, { kind: 'dice.roll', data: { formula: '1d20', visibility: 'gm' } });
    expect(outcome.result.status).toBe('applied');
    const seen = await until(ana, (s) => s.chat.length === 1);
    expect(seen.chat[0]).toMatchObject({ kind: 'hidden_roll', authorId: GM.playerId });
    expect(session.state.chat[0]).toMatchObject({ kind: 'roll', visibility: 'gm' });
    expect(changes).toContain(session.rev);
  });

  it('marks a player as disconnected for the others when the connection drops', async () => {
    const { url } = await host();
    const ana = await join(url, 'Ana');
    const bruno = await join(url, 'Bruno');
    const brunoId = Object.entries(bruno.state.players).find(([, p]) => p.displayName === 'Bruno')?.[0] ?? '';
    bruno.close();
    const state = await until(ana, (s) => s.players[brunoId]?.connected === false);
    expect(state.players[brunoId]).toMatchObject({ displayName: 'Bruno', connected: false });
  });

  it('resyncs with a snapshot when a patch arrives with a gap', async () => {
    const { url, server } = await host();
    const ana = await join(url, 'Ana');

    // Simula uma lacuna: o estado local da Ana volta uma revisão.
    const stale = ana.rev;
    server.dispatch(GM.playerId, { kind: 'chat.message', data: { text: 'um' } });
    await until(ana, (s) => s.chat.length === 1);
    Reflect.set(ana, 'revision', stale - 1);
    server.dispatch(GM.playerId, { kind: 'chat.message', data: { text: 'dois' } });
    const state = await until(ana, (s) => s.chat.length === 2);
    expect(state.chat.map((e) => (e.kind === 'message' ? e.text : ''))).toEqual(['um', 'dois']);
    expect(ana.rev).toBe(stale + 2);
  });
});

describe('multipart state over WebSocket', () => {
  it('joins and resyncs a campaign with several large maps using the real Host', async () => {
    const { url, server, session } = await host();
    const maps = largeMaps();
    session.current = { ...session.state, maps };
    const ana = await join(url, 'Ana');
    expect(ana.state.maps).toEqual(maps);

    const event = new Promise<{ state: SessionState; rev: number }>((resolve) => {
      const stop = ana.subscribe((state, rev) => { stop(); resolve({ state, rev }); });
    });
    expect(await ana.send({ kind: 'session.resync', data: {} })).toMatchObject({ status: 'applied' });
    expect(await event).toEqual({ state: ana.state, rev: session.rev });
    expect(ana.state.maps).toEqual(maps);

    server.dispatch(GM.playerId, { kind: 'chat.message', data: { text: 'Tudo pronto' } });
    expect((await until(ana, (s) => s.chat.length === 1)).chat[0]).toMatchObject({ text: 'Tudo pronto' });
    expect(ana.rev).toBe(session.rev);
  });

  it('publishes a large patch once, after the last part even if another message arrives during assembly', async () => {
    const remote = await controlledHost({});
    const maps = largeMaps();
    const baseRev = remote.client.rev;
    const observed: Array<{ rev: number; maps: number }> = [];
    remote.client.subscribe((state, rev) => observed.push({ rev, maps: Object.keys(state.maps).length }));
    const plan = planStateTransfer({
      type: 'StatePatch',
      payload: { rev: baseRev + 1, baseRev, ops: [{ op: 'replace', path: '/maps', value: maps }] },
    });
    if (!plan) throw new Error('expected an encodable patch');
    const frames = [...plan.frames];
    expect(frames.length).toBeGreaterThan(1);
    for (const frame of frames.slice(0, -1)) remote.frame(frame);
    await flushReplies(remote);
    expect(observed).toEqual([]);
    expect(remote.client.rev).toBe(baseRev);
    expect(remote.client.state.maps).toEqual({});

    const last = frames.at(-1);
    if (!last) throw new Error('expected final part');
    remote.frame(last);
    await flushReplies(remote);
    expect(observed).toEqual([{ rev: baseRev + 1, maps: 7 }]);
    expect(remote.client.state.maps).toEqual(maps);
  });
});

describe('heartbeat', () => {
  it('pings players and drops those that stop answering', async () => {
    // Folga larga entre o Ping (25 ms) e o prazo (1 s): uma pausa do runner (comum no Windows do CI) não derruba quem responde.
    const { url } = await host({ timings: { pingIntervalMs: 25, pongTimeoutMs: 1000 } });
    const ana = await join(url, 'Ana');
    const { socket, next, closed } = await raw(url);
    await rawHandshake(socket, next);
    await next();
    await next();
    // A Ana responde aos Ping (o HostClient faz isso sozinho); o cliente cru não.
    expect(await closed).toBe(1006);
    expect(ana.state.players).toBeDefined();
    const alive = await ana.send({ kind: 'chat.message', data: { text: 'ainda aqui' } });
    expect(alive.status).toBe('applied');
  });
});

describe('chat window (note 0047)', () => {
  it('translates projected replacements into a window and ignores entries before it', async () => {
    const remote = await controlledHost({});
    const entry = { kind: 'message' as const, text: 'Some chat', id: randomUUID(), authorId: GM.playerId, at: 1 };
    const baseRev = remote.client.rev;
    remote.reply({ type: 'StateSnapshot', payload: {
      rev: baseRev + 1, state: { ...remote.client.state, chat: [entry] }, chatFrom: 250,
    } });
    await flushReplies(remote);
    const epoch = remote.client.chatEpoch;
    remote.reply({ type: 'StatePatch', payload: {
      rev: baseRev + 2, baseRev: baseRev + 1, chatViewChanged: true, ops: [
        { op: 'replace', path: '/chat/249', value: { ...entry, text: 'Outside the window' } },
        { op: 'replace', path: '/chat/250', value: { ...entry, text: 'Inside the window' } },
        { op: 'add', path: '/chat/-', value: { ...entry, id: randomUUID(), text: 'New entry' } },
      ],
    } });
    await flushReplies(remote);
    expect(remote.client.rev).toBe(baseRev + 2);
    expect(remote.client.chatFrom).toBe(250);
    expect(remote.client.chatEpoch).toBe(epoch + 1);
    expect(remote.client.state.chat).toMatchObject([{ text: 'Inside the window' }, { text: 'New entry' }]);
  });
  it('sends only the last entries in the snapshot and the older ones on request, filtered for the player', async () => {
    const { server, session, url } = await host();
    for (let i = 0; i < 450; i++) {
      const intent = i % 50 === 0 ? { kind: 'dice.roll' as const, data: { formula: '1d20', visibility: 'gm' as const } } : { kind: 'chat.message' as const, data: { text: `mensagem ${i}` } };
      session.handle(GM.playerId, intent);
    }
    const playerId = randomUUID();
    const client = await join(url, 'Ana', { playerId });
    expect(client.chatFrom).toBe(250);
    expect(client.state.chat).toHaveLength(200);
    const full = session.viewFor(playerId).chat;
    expect(client.state.chat).toEqual(full.slice(250));

    const page = await client.requestChatHistory(250, 200);
    expect(page.from).toBe(50);
    expect(page.entries).toEqual(full.slice(50, 250));
    // As rolagens secretas do mestre chegam filtradas, como no snapshot.
    expect(page.entries.some((e) => e.kind === 'hidden_roll')).toBe(true);
    expect(page.entries).not.toEqual(session.state.chat.slice(50, 250));

    expect(await client.requestChatHistory(50, 200)).toEqual({ from: 0, entries: full.slice(0, 50) });
    expect(await client.requestChatHistory(0, 10)).toEqual({ from: 0, entries: [] });

    // Entradas novas continuam chegando por patch, no fim.
    server.dispatch(GM.playerId, { kind: 'chat.message', data: { text: 'nova' } });
    const state = await until(client, (s) => s.chat.length === 201);
    expect(state.chat.at(-1)).toMatchObject({ kind: 'message', text: 'nova' });
  });

  it('pages large card descriptions by encoded bytes without losing entries', async () => {
    const { session, url } = await host();
    for (let i = 0; i < 20; i++) {
      session.handle(GM.playerId, { kind: 'chat.message', data: { text: `Item: Livro ${i}\n\n` + '星'.repeat(24000) } });
    }
    const client = await join(url, 'Ana');
    const latest = await client.requestChatHistory(20, 20);
    expect(latest.from).toBeGreaterThan(0);
    expect(latest.entries.length).toBeGreaterThan(0);
    const older = await client.requestChatHistory(latest.from, 20);
    expect(older.from).toBe(0);
    expect([...older.entries, ...latest.entries]).toEqual(session.state.chat);
  });

  it('delivers more images than the Host queue holds', async () => {
    const dir = mkdtempSync(joinPath(tmpdir(), 'vtt-many-'));
    try {
      const store = new AssetStore(dir);
      const { url, session } = await host({ assets: store });
      const hashes = Array.from({ length: 40 }, (_, i) => {
        const { sha256 } = store.put(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, i]));
        session.handle(GM.playerId, { kind: 'map.create', data: { name: `Mapa ${i}`, width: 10, height: 10, background: sha256 } });
        return sha256;
      });
      const ana = await join(url, 'Ana');
      const images = await Promise.all(hashes.map((sha) => ana.requestAsset(sha)));
      expect(images.map((image) => image.bytes[8])).toEqual(hashes.map((_, i) => i));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('streams a stored asset while chat and another player’s download proceed', async () => {
    const dir = mkdtempSync(joinPath(tmpdir(), 'vtt-download-'));
    let markStarted = (): void => undefined;
    const started = new Promise<void>((resolve) => { markStarted = resolve; });
    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    try {
      const store = new AssetStore(dir);
      const png = Buffer.alloc(ASSET_CHUNK_BYTES * 2 + 9);
      png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      const pngSha = store.put(png).sha256;
      const json = Buffer.from('  {"version":1}');
      const jsonSha = store.put(json).sha256;
      const open = store.openDownload.bind(store);
      const syncRead = vi.spyOn(store, 'read');
      const { url, session } = await host({ assets: {
        openDownload: async (sha, signal) => {
          const source = await open(sha, signal);
          if (!source || sha !== pngSha) return source;
          return { ...source, read: async (offset, length) => {
            if (offset === 0) {
              markStarted();
              await gate;
            }
            return source.read(offset, length);
          } };
        },
      } });
      session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Mapa', width: 10, height: 10, background: pngSha } });
      session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Cena', width: 10, height: 10, scene3d: jsonSha } });
      const progress: [string, number, number][] = [];
      const ana = await join(url, 'Ana', { onAssetProgress: (...step) => { progress.push(step); } });
      const bia = await join(url, 'Bia');
      const download = ana.requestAsset(pngSha);
      await started;
      const second = ana.requestAsset(jsonSha);
      const otherPlayer = bia.requestAsset(jsonSha);
      const chat = ana.send({ kind: 'chat.message', data: { text: 'Abrindo o mapa' } });
      await expect(chat).resolves.toMatchObject({ status: 'applied' });
      await expect(otherPlayer).resolves.toEqual({ bytes: json, mime: 'application/json' });
      release();
      await expect(download).resolves.toEqual({ bytes: png, mime: 'image/png' });
      await expect(second).resolves.toEqual({ bytes: json, mime: 'application/json' });
      expect(progress.filter(([sha]) => sha === pngSha)).toEqual([[pngSha, 1, 3], [pngSha, 2, 3], [pngSha, 3, 3]]);
      expect(syncRead).not.toHaveBeenCalled();
    } finally {
      release();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('requires proof of upload or authorized access before an owner publishes copy artwork', async () => {
    const dir = mkdtempSync(joinPath(tmpdir(), 'vtt-copy-art-'));
    try {
      const store = new AssetStore(dir);
      const hidden = Buffer.from([137,80,78,71,13,10,26,10,1]);
      const hiddenHash = store.put(hidden).sha256;
      const image = Buffer.from([137,80,78,71,13,10,26,10,2]);
      const imageHash = sha256Hex(image);
      const playerId = randomUUID();
      const { url, session, server } = await host({assets:store}, {readAsset: hash => store.read(hash)?.bytes});
      const player = await join(url, 'Ana', {playerId});
      const readerId = randomUUID();
      const other = await join(url, 'Bia', { playerId: readerId });
      expect(await player.send({kind:'character.create',data:{name:'Ana'}})).toMatchObject({status:'applied'});
      const characterId = Object.keys(session.state.characters)[0] ?? '';
      expect(await player.send({kind:'inventory.add',data:{characterId,itemId:'rope'}})).toMatchObject({status:'applied'});
      const instanceId = session.state.characters[characterId]?.inventory.items[0]?.instanceId ?? '';
      const holder = {kind:'character',id:characterId} as const;
      await expect(player.send({kind:'inventory.appearance',data:{holder,instanceId,expectedAppearance:null,appearance:{artwork:hiddenHash}}})).resolves.toMatchObject({status:'rejected',code:'not_allowed'});
      await player.uploadAsset(imageHash,'image/png',image);
      await expect(player.send({kind:'inventory.appearance',data:{holder,instanceId,expectedAppearance:null,appearance:{artwork:imageHash}}})).resolves.toMatchObject({status:'applied'});
      await expect(other.requestAsset(imageHash)).rejects.toThrow();
      server.dispatch(GM.playerId, { kind: 'sheet.access', data: {
        type: 'character', id: characterId, ownerId: playerId, editorIds: [], readerIds: [readerId], folder: null,
      } });
      await until(other, state => state.characters[characterId]?.inventory.items[0]?.appearance?.artwork === imageHash);
      await expect(other.requestAsset(imageHash)).resolves.toEqual({bytes:image,mime:'image/png'});
      await expect(other.send({kind:'inventory.appearance',data:{holder,instanceId,expectedAppearance:{artwork:imageHash},appearance:{name:'Invasão'}}})).resolves.toMatchObject({status:'rejected',code:'not_allowed'});
      // A reutilização de um hash que já é visível dispensa outro upload.
      await expect(player.send({kind:'inventory.appearance',data:{holder,instanceId,expectedAppearance:{artwork:imageHash},appearance:{artwork:imageHash,name:'Minha corda'}}})).resolves.toMatchObject({status:'applied'});
    } finally {
      rmSync(dir, {recursive:true,force:true});
    }
  });

  it('rejects JSON disguised as an image before writing to the asset store', async () => {
    const dir = mkdtempSync(joinPath(tmpdir(), 'vtt-upload-'));
    try {
      const store = new AssetStore(dir);
      const put = vi.spyOn(store, 'put');
      const { url } = await host({ assets: store });
      const ana = await join(url, 'Ana');
      const json = Buffer.from('{"scene":{}}');
      const sha = sha256Hex(json);

      await expect(ana.uploadAsset(sha, 'image/png', json)).rejects.toThrow('O arquivo não corresponde ao formato anunciado');
      expect(put).not.toHaveBeenCalled();
      expect(store.has(sha)).toBe(false);

      // O mesmo cliente ainda pode enviar uma imagem válida.
      const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      const pngSha = sha256Hex(png);
      await expect(ana.uploadAsset(pngSha, 'image/png', png)).resolves.toBeUndefined();
      expect(store.read(pngSha)).toEqual({ bytes: png, mime: 'image/png' });
      expect(store.has(sha)).toBe(false);

      const maliciousSvg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
      const maliciousSha = sha256Hex(maliciousSvg);
      await expect(ana.uploadAsset(maliciousSha, 'image/svg+xml', maliciousSvg)).rejects.toThrow('O arquivo não corresponde ao formato anunciado');
      expect(store.has(maliciousSha)).toBe(false);
      const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="green"/></svg>');
      const svgSha = sha256Hex(svg);
      await expect(ana.uploadAsset(svgSha, 'image/svg+xml', svg)).resolves.toBeUndefined();
      expect(store.read(svgSha)).toEqual({bytes:svg,mime:'image/svg+xml'});

      // JSON continua permitido no armazenamento usado pelo mestre.
      expect(store.put(json).mime).toBe('application/json');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('accepts valid WebM and MP4 video uploads and rejects mismatched bytes', async () => {
    const dir = mkdtempSync(joinPath(tmpdir(), 'vtt-upload-video-'));
    try {
      const store = new AssetStore(dir);
      const { url } = await host({ assets: store });
      const bia = await join(url, 'Bia');

      const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x82, 0x84]), Buffer.from('webm\x00\x00\x00\x00')]);
      const webmSha = sha256Hex(webm);
      await expect(bia.uploadAsset(webmSha, 'video/webm', webm)).resolves.toBeUndefined();
      expect(store.read(webmSha)).toEqual({ bytes: webm, mime: 'video/webm' });

      const mp4 = Buffer.from([0x00, 0x00, 0x00, 0x14, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0x00, 0x00, 0x00, 0x00, 0x69, 0x73, 0x6f, 0x6d]);
      const mp4Sha = sha256Hex(mp4);
      await expect(bia.uploadAsset(mp4Sha, 'video/mp4', mp4)).resolves.toBeUndefined();
      expect(store.read(mp4Sha)).toEqual({ bytes: mp4, mime: 'video/mp4' });

      await expect(bia.uploadAsset(webmSha, 'video/mp4', webm)).rejects.toThrow('O arquivo não corresponde ao formato anunciado');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('accepts a multi-chunk upload from a connected player and keeps chat available', async () => {
    const stored = new Map<string, { bytes: Buffer; mime: 'image/png' | 'image/jpeg' | 'image/webp' }>();
    const pngBytes = Buffer.alloc(ASSET_CHUNK_BYTES + 12);
    pngBytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const { createHash } = await import('node:crypto');
    const sha = createHash('sha256').update(pngBytes).digest('hex');

    const { url } = await host({
      assets: {
        put: (bytes, expected) => {
          const hash = createHash('sha256').update(bytes).digest('hex');
          if (expected !== undefined && hash !== expected) throw new Error('hash mismatch');
          stored.set(hash, { bytes, mime: 'image/png' });
          return { sha256: hash, mime: 'image/png', size: bytes.length };
        },
      },
    });
    const ana = await join(url, 'Ana');
    const bia = await join(url, 'Bia');
    const upload = ana.uploadAsset(sha, 'image/png', pngBytes);
    const chat = bia.send({ kind: 'chat.message', data: { text: 'Pronta!' } });
    await expect(chat).resolves.toMatchObject({ status: 'applied' });
    await upload;
    expect(stored.get(sha)?.bytes.equals(pngBytes)).toBe(true);
    await until(ana, state => state.chat.length > 0);
  });
});
