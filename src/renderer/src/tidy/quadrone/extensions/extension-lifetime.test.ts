import { describe, expect, it, vi } from 'vitest';
import { ProjetoRpgTidyApi } from '../ProjetoRpgTidyApi';
import { startExtensionLifetime, type ProjetoRpgExtensionLifetime } from './extension-lifetime';

describe('visible extension lifetime', () => {
  it('aborts before cleanup, which runs once for a particular surface lifetime', () => {
    const cleanup = vi.fn();
    const setup = vi.fn((_context: ProjetoRpgExtensionLifetime) => cleanup);
    const stop = startExtensionLifetime('demo', 'tab', setup);
    const active = setup.mock.calls[0]?.[0];
    expect(active?.signal.aborted).toBe(false);
    stop();
    stop();
    expect(active?.signal.aborted).toBe(true);
    expect(cleanup).toHaveBeenCalledOnce();
  });

  it('releases a late async disposer without touching the next activation', async () => {
    const oldCleanup = vi.fn();
    const nextCleanup = vi.fn();
    let resolve!: (cleanup: typeof oldCleanup) => void;
    const oldStop = startExtensionLifetime('demo', 'content', () => new Promise(done => { resolve = done; }));
    oldStop();
    const nextStop = startExtensionLifetime('demo', 'content', () => nextCleanup);
    resolve(oldCleanup);
    await Promise.resolve();
    expect(oldCleanup).toHaveBeenCalledOnce();
    expect(nextCleanup).not.toHaveBeenCalled();
    nextStop();
    expect(nextCleanup).toHaveBeenCalledOnce();
  });

  it('isolates callback and cleanup failures and does not recycle registration identities', async () => {
    const api = ProjetoRpgTidyApi.create();
    const tab = { id: 'demo', title: 'Demo' };
    const dispose = api.registerCharacterTab(tab);
    const token = api.getRegisteredCharacterTabs()[0]?.lifetimeKey;
    dispose();
    api.registerCharacterTab(tab);
    expect(api.getRegisteredCharacterTabs()[0]?.lifetimeKey).not.toEqual(token);

    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(() => startExtensionLifetime('bad', 'tab', () => { throw new Error('setup'); })()).not.toThrow();
      const stop = startExtensionLifetime('bad', 'tab', () => async () => { throw new Error('cleanup'); });
      stop();
      await Promise.resolve();
      expect(log).toHaveBeenCalledTimes(2);
    } finally { log.mockRestore(); }
  });
});
