import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TextureCache } from './texture-cache';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

it('shares one load per image', async () => {
  const cache = new TextureCache<string>();
  const load = vi.fn(() => Promise.resolve('img'));
  expect(await Promise.all([cache.get('a', load), cache.get('a', load)])).toEqual(['img', 'img']);
  expect(load).toHaveBeenCalledTimes(1);
});

it('retries a failed image and delivers it to whoever asked first', async () => {
  const cache = new TextureCache<string>();
  const load = vi.fn<() => Promise<string | null>>().mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockResolvedValue('img');
  const first = cache.get('a', load);
  await vi.advanceTimersByTimeAsync(8_000);
  expect(await first).toBe('img');
  expect(await cache.get('a', load)).toBe('img');
  expect(load).toHaveBeenCalledTimes(3);
});

it('stops after a few failures and starts over on the next request', async () => {
  const cache = new TextureCache<string>();
  const load = vi.fn<() => Promise<string | null>>().mockResolvedValue(null);
  const first = cache.get('a', load);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(await first).toBeNull();
  expect(load).toHaveBeenCalledTimes(4);
  expect(cache.size).toBe(0);
  load.mockResolvedValue('img');
  expect(await cache.get('a', load)).toBe('img');
});

it('keeps the images of the current and previous maps only', async () => {
  const cache = new TextureCache<string>();
  const load = vi.fn(() => Promise.resolve('img'));
  await cache.get('map-1', load);
  await cache.get('shared', load);
  cache.mapChanged();
  await cache.get('map-2', load);
  await cache.get('shared', load);
  expect(cache.size).toBe(3);
  cache.mapChanged();
  expect(cache.size).toBe(2);
  await cache.get('shared', load);
  expect(load).toHaveBeenCalledTimes(3);
});

it('ends pending retries when the stage closes', async () => {
  const cache = new TextureCache<string>();
  const load = vi.fn<() => Promise<string | null>>().mockResolvedValue(null);
  const first = cache.get('a', load);
  await vi.advanceTimersByTimeAsync(0);
  cache.close();
  expect(await first).toBeNull();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(load).toHaveBeenCalledTimes(1);
});
