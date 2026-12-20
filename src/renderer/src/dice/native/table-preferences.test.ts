import { describe, expect, it } from 'vitest';
import { createNativeDicePreferences } from './table-preferences';

function memoryStorage() {
  const values = new Map<string, string>();
  return { getItem: (name: string) => values.get(name) ?? null, setItem: (name: string, value: string) => { values.set(name, value); } };
}

describe('native local presentation preferences', () => {
  it('saves playback settings per player and campaign, with silent defaults and validated changes', () => {
    const storage = memoryStorage();
    const prefs = createNativeDicePreferences('camp', 'me', storage);
    const defaults = { enabled: true, force: 1, speed: 1, volume: 0 };
    const custom = { enabled: false, force: 2, speed: 1.5, volume: 45 } as const;
    expect(prefs.getPlayback()).toEqual(defaults);
    const updates: number[] = [];
    const unsubscribe = prefs.subscribePlayback(() => updates.push(prefs.getPlayback().volume));
    prefs.setPlayback(custom);
    expect(createNativeDicePreferences('camp', 'me', storage).getPlayback()).toEqual(custom);
    expect(createNativeDicePreferences('camp', 'other', storage).getPlayback()).toEqual(defaults);
    expect(createNativeDicePreferences('other', 'me', storage).getPlayback()).toEqual(defaults);
    expect(() => { prefs.setPlayback({ ...custom, volume: 101 }); }).toThrow();
    expect(prefs.getPlayback()).toEqual(custom);
    unsubscribe();
    prefs.setPlayback({ ...custom, volume: 0 });
    expect(updates).toEqual([45]);
    const corrupt = { ...storage, getItem: () => JSON.stringify({ ...custom, speed: 0 }) };
    expect(createNativeDicePreferences('camp', 'me', corrupt).getPlayback()).toEqual(defaults);
  });

  it('defaults safely and retains explicit changes only for the same campaign and player', async () => {
    const storage = memoryStorage();
    const me = createNativeDicePreferences('camp', 'me', storage);
    expect(me.getInteractive()).toBe('table');
    expect(me.getAutoSpawn()).toBe(false);
    await me.setInteractive('always');
    await me.setAutoSpawn(true);
    expect(createNativeDicePreferences('camp', 'me', storage).getInteractive()).toBe('always');
    expect(createNativeDicePreferences('camp', 'me', storage).getAutoSpawn()).toBe(true);
    expect(createNativeDicePreferences('camp', 'other', storage).getInteractive()).toBe('table');
    expect(createNativeDicePreferences('other', 'me', storage).getAutoSpawn()).toBe(false);
  });

  it('keeps the current mute setting when storage rejects a change', () => {
    const prefs = createNativeDicePreferences('camp', 'me', {
      getItem: () => null,
      setItem() { throw new Error('Unavailable'); },
    });
    expect(() => { prefs.setPlayback({ ...prefs.getPlayback(), volume: 50 }); }).toThrow('Unavailable');
    expect(prefs.getPlayback().volume).toBe(0);
  });

  it('reads legacy settings without changing them and explicit defaults do not revive old flags', async () => {
    const storage = memoryStorage();
    const legacy = 'projeto-rpg:dsn:1:' + JSON.stringify(['camp', 'me', ':portable-flags']);
    storage.setItem(legacy, JSON.stringify({ automaticTrayPlacement: true, interactiveDicePreference: 'requested' }));
    const prefs = createNativeDicePreferences('camp', 'me', storage);
    expect(prefs.getAutoSpawn()).toBe(true);
    expect(prefs.getInteractive()).toBe('requested');
    await prefs.setAutoSpawn(false);
    await prefs.setInteractive('table');
    expect(prefs.getAutoSpawn()).toBe(false);
    expect(prefs.getInteractive()).toBe('table');
    expect(JSON.parse(storage.getItem(legacy) ?? '{}')).toEqual({ automaticTrayPlacement: true, interactiveDicePreference: 'requested' });
  });

  it('handles invalid prior values without adopting them', () => {
    const storage = memoryStorage();
    storage.setItem('projeto-rpg:dsn:1:' + JSON.stringify(['camp', 'me', 'interactiveDicePreference']), '"wrong"');
    const prefs = createNativeDicePreferences('camp', 'me', storage);
    expect(prefs.getInteractive()).toBe('table');
    expect(prefs.getAutoSpawn()).toBe(false);
  });
});
