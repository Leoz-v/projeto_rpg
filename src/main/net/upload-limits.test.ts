import { afterEach, expect, it, vi } from 'vitest';
import { ASSET_CHUNK_BYTES, ASSET_TIMEOUT_MS, MAX_ASSET_BYTES } from '../../shared/protocol';
import { hostUploadBudget, PendingUploads, UploadBudget, UploadRate, uploadChunkBytes } from './upload-limits';

const ignoreTimeout = () => undefined;

afterEach(() => { vi.useRealTimers(); });

it('counts the retained chunks and the final copy against the shared reservation', () => {
  const budget = hostUploadBudget();
  const ana = new PendingUploads(budget);
  const bia = new PendingUploads(budget);
  const leo = new PendingUploads(budget);
  try {
    expect(ana.begin('a', 'hash', MAX_ASSET_BYTES, 'reply-a', ignoreTimeout)).toBeDefined();
    expect(ana.begin('b', 'hash', 1, 'reply-b', ignoreTimeout)).toBeUndefined();
    expect(bia.begin('c', 'hash', MAX_ASSET_BYTES, 'reply-c', ignoreTimeout)).toBeDefined();
    expect(leo.begin('d', 'hash', 1, 'reply-d', ignoreTimeout)).toBeUndefined();
    ana.finish('a');
    ana.finish('a');
    expect(leo.begin('d', 'hash', MAX_ASSET_BYTES, 'reply-d', ignoreTimeout)).toBeDefined();
  } finally {
    ana.clear(); bia.clear(); leo.clear();
  }
});

it('limits simultaneous transfers even when byte capacity remains', () => {
  const budget = new UploadBudget(4 * MAX_ASSET_BYTES, 2);
  const ana = new PendingUploads(budget);
  const bia = new PendingUploads(budget);
  try {
    expect(ana.begin('a', 'hash', 1, 'first', ignoreTimeout)).toBeDefined();
    expect(ana.begin('b', 'hash', 1, 'second', ignoreTimeout)).toBeDefined();
    expect(bia.begin('c', 'hash', 1, 'third', ignoreTimeout)).toBeUndefined();
    ana.clear();
    expect(bia.begin('c', 'hash', 1, 'third', ignoreTimeout)).toBeDefined();
  } finally {
    ana.clear(); bia.clear();
  }
});

it('times out at the original deadline and cancels timers when the connection is cleared', () => {
  vi.useFakeTimers();
  const budget = new UploadBudget(2 * MAX_ASSET_BYTES, 1);
  const ana = new PendingUploads(budget);
  const bia = new PendingUploads(budget);
  const expired = vi.fn<(replyTo: string) => void>();
  const entry = ana.begin('a', 'hash', MAX_ASSET_BYTES, 'first', expired);
  if (!entry) throw new Error('expected reservation');
  vi.advanceTimersByTime(ASSET_TIMEOUT_MS - 1);
  entry.replyTo = 'latest';
  expect(expired).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(expired).toHaveBeenCalledExactlyOnceWith('latest');
  expect(ana.get('a')).toBeUndefined();
  expect(bia.begin('b', 'hash', MAX_ASSET_BYTES, 'second', expired)).toBeDefined();
  bia.clear();
  vi.advanceTimersByTime(ASSET_TIMEOUT_MS);
  expect(expired).toHaveBeenCalledTimes(1);
  expect(vi.getTimerCount()).toBe(0);
});

it('releases an expired reservation even when its timer has not run yet', () => {
  vi.useFakeTimers();
  let now = 0;
  const budget = new UploadBudget(2 * MAX_ASSET_BYTES, 1);
  const ana = new PendingUploads(budget, () => now);
  const bia = new PendingUploads(budget, () => now);
  const expired = vi.fn<(replyTo: string) => void>();
  try {
    expect(ana.begin('a', 'hash', MAX_ASSET_BYTES, 'reply-a', expired)).toBeDefined();
    now = ASSET_TIMEOUT_MS - 1;
    expect(ana.get('a')).toBeDefined();
    now++;
    expect(ana.get('a')).toBeUndefined();
    expect(expired).toHaveBeenCalledExactlyOnceWith('reply-a');
    expect(bia.begin('b', 'hash', MAX_ASSET_BYTES, 'reply-b', ignoreTimeout)).toBeDefined();
  } finally {
    ana.clear();
    bia.clear();
  }
  vi.advanceTimersByTime(ASSET_TIMEOUT_MS);
  expect(expired).toHaveBeenCalledTimes(1);
});

it('refills processing and start allowances independently', () => {
  let now = 0;
  const rate = new UploadRate(ASSET_CHUNK_BYTES, ASSET_CHUNK_BYTES, 1, 1, () => now);
  expect(rate.allow(ASSET_CHUNK_BYTES, true)).toBe(true);
  expect(rate.allow(1, false)).toBe(false);
  now = 500;
  expect(rate.allow(100, true)).toBe(false);
  expect(rate.allow(ASSET_CHUNK_BYTES / 2, false)).toBe(true);
  now = 1000;
  expect(rate.allow(100, true)).toBe(true);
});

it('accounts for validated Base64 padding without allocating decoded bytes', () => {
  for (const size of [1, 2, 3, ASSET_CHUNK_BYTES]) {
    expect(uploadChunkBytes(Buffer.alloc(size).toString('base64'))).toBe(size);
  }
});
