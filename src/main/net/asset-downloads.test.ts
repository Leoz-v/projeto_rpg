import { setTimeout as delay } from 'node:timers/promises';
import { expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { ASSET_CHUNK_BYTES } from '../../shared/protocol';
import { AssetDownloads } from './asset-downloads';
import { DOWNLOAD_HIGH_WATER_BYTES, waitForDownloadSocket } from './download-socket';

it('waits for socket capacity and aborts a wait when the connection is closed', async () => {
  const socket = { readyState: WebSocket.OPEN, bufferedAmount: DOWNLOAD_HIGH_WATER_BYTES + 1 };
  const abort = new AbortController();
  const completed = vi.fn();
  const result = waitForDownloadSocket(socket, abort.signal).then(completed);
  await delay(30);
  expect(completed).not.toHaveBeenCalled();
  socket.bufferedAmount = 0;
  await result;
  expect(completed).toHaveBeenCalledTimes(1);

  socket.bufferedAmount = DOWNLOAD_HIGH_WATER_BYTES + 1;
  const waiting = waitForDownloadSocket(socket, abort.signal);
  abort.abort();
  await expect(waiting).rejects.toThrow();
});

it('does not read the next chunk before the active write drains, and closes on stop', async () => {
  let firstWrite = (): void => undefined;
  const entered = new Promise<void>((resolve) => { firstWrite = resolve; });
  const read = vi.fn((_: number, bytes: number) => Promise.resolve(Buffer.alloc(bytes)));
  const close = vi.fn(() => Promise.resolve());
  const open = vi.fn(() => Promise.resolve({ size: 2 * ASSET_CHUNK_BYTES + 1, mime: 'image/png' as const, read, close }));
  const send = vi.fn((_id, _chunk, signal: AbortSignal) => new Promise<void>((_resolve, reject) => {
    signal.addEventListener('abort', () => { reject(new Error('closed')); }, { once: true });
    firstWrite();
  }));
  const fail = vi.fn();
  const queue = new AssetDownloads({ open, ready: () => Promise.resolve(), send, fail, log: vi.fn() });
  try {
    queue.request('first', 'hash-a');
    await entered;
    queue.request('second', 'hash-b');
    expect(read).toHaveBeenCalledExactlyOnceWith(0, ASSET_CHUNK_BYTES);
    expect(open).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(1);
  } finally {
    queue.stop();
  }
  await vi.waitFor(() => { expect(close).toHaveBeenCalledTimes(1); });
  expect(open).toHaveBeenCalledTimes(1);
  expect(fail).not.toHaveBeenCalled();
});

it('paces requests beyond the burst instead of refusing them', async () => {
  vi.useFakeTimers();
  const open = vi.fn(() => Promise.resolve(undefined));
  const fail = vi.fn();
  const queue = new AssetDownloads({ open, ready: () => Promise.resolve(), send: () => Promise.resolve(), fail, log: vi.fn() });
  try {
    for (let index = 0; index < 32; index++) queue.request(`r${index}`, `asset-${index}`);
    await vi.advanceTimersByTimeAsync(0);
    for (let index = 32; index < 42; index++) queue.request(`r${index}`, `asset-${index}`);
    await vi.advanceTimersByTimeAsync(0);
    expect(open).toHaveBeenCalledTimes(33);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(open).toHaveBeenCalledTimes(41);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(open).toHaveBeenCalledTimes(42);
    expect(fail).not.toHaveBeenCalledWith(expect.anything(), 'invalid_message', expect.anything());
  } finally {
    queue.stop();
    vi.useRealTimers();
  }
});

it('counts the deadline from the last progress, not from the time in the queue', async () => {
  vi.useFakeTimers();
  const chunks = 4;
  const open = vi.fn(() => Promise.resolve({
    size: chunks * ASSET_CHUNK_BYTES, mime: 'image/png' as const,
    read: (_: number, bytes: number) => Promise.resolve(Buffer.alloc(bytes)), close: () => Promise.resolve(),
  }));
  let stuck = false;
  const send = vi.fn((_id: string, _chunk: unknown, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
    signal.addEventListener('abort', () => { reject(new Error('cancelado')); }, { once: true });
    if (!stuck) setTimeout(resolve, 20_000);
  }));
  const fail = vi.fn();
  const queue = new AssetDownloads({ open, ready: () => Promise.resolve(), send, fail, log: vi.fn() });
  try {
    // Conexão lenta: 80 s por arquivo, sempre avançando. O segundo espera 80 s na fila.
    queue.request('slow', 'hash-a');
    queue.request('queued', 'hash-b');
    await vi.advanceTimersByTimeAsync(161_000);
    expect(send).toHaveBeenCalledTimes(2 * chunks);
    expect(fail).not.toHaveBeenCalled();
    stuck = true;
    queue.request('stalled', 'hash-c');
    await vi.advanceTimersByTimeAsync(24_000);
    expect(fail).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(fail).toHaveBeenCalledExactlyOnceWith('stalled', 'internal_error', expect.stringContaining('Tempo esgotado'));
  } finally {
    queue.stop();
    vi.useRealTimers();
  }
});
