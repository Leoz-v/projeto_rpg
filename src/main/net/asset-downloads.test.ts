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

it('applies the request budget even when quick requests have already finished', async () => {
  let now = 0;
  const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
  const open = vi.fn(() => Promise.resolve(undefined));
  const fail = vi.fn();
  const queue = new AssetDownloads({ open, ready: () => Promise.resolve(), send: () => Promise.resolve(), fail, log: vi.fn() });
  try {
    for (let index = 0; index < 33; index++) queue.request(`r${index}`, `asset-${index}`);
    await vi.waitFor(() => { expect(fail).toHaveBeenCalledTimes(33); });
    queue.request('over-budget', 'next-asset');
    expect(fail).toHaveBeenLastCalledWith('over-budget', 'invalid_message', expect.stringContaining('Limite de downloads'));
    expect(open).toHaveBeenCalledTimes(33);

    now = 125;
    queue.request('after-refill', 'different-asset');
    await vi.waitFor(() => { expect(open).toHaveBeenCalledTimes(34); });
  } finally {
    queue.stop();
    clock.mockRestore();
  }
});
