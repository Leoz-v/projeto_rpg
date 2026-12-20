import { describe, expect, it } from 'vitest';
import { createNativeDicePreferences } from './table-preferences';

function memoryStorage() {
  const values = new Map<string, string>();
  return { getItem: (name: string) => values.get(name) ?? null, setItem: (name: string, value: string) => { values.set(name, value); } };
}

describe('native local presentation preferences', () => {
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
