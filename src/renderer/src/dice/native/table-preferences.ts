import { InteractiveDicePreferenceSchema, type InteractiveDicePreference } from '../../../../shared/protocol';

type PreferenceStore = Pick<Storage, 'getItem' | 'setItem'>;
export interface NativeDicePreferences {
  getInteractive(): InteractiveDicePreference;
  setInteractive(value: InteractiveDicePreference): Promise<void>;
  getAutoSpawn(): boolean;
  setAutoSpawn(value: boolean): Promise<void>;
}

/** Local campaign/player preferences, not part of a portable appearance profile. */
export function createNativeDicePreferences(campaignId: string, playerId: string, storage: PreferenceStore): NativeDicePreferences {
  const key = (name: string) => 'projeto-rpg:native-dice:1:' + JSON.stringify([campaignId, playerId, name]);
  const oldKey = (name: string) => 'projeto-rpg:dsn:1:' + JSON.stringify([campaignId, playerId, name]);
  function read(path: string): unknown {
    try {
      const raw = storage.getItem(path);
      return raw === null ? undefined : JSON.parse(raw) as unknown;
    } catch { return undefined; }
  }
  function oldValue(name: string): unknown {
    const bundle = read(oldKey(':portable-flags'));
    if (bundle && typeof bundle === 'object' && Object.hasOwn(bundle, name)) return Reflect.get(bundle, name) as unknown;
    return read(oldKey(name));
  }
  function get(name: string): unknown {
    return read(key(name)) ?? oldValue(name);
  }
  function put(name: string, value: string | boolean): void {
    storage.setItem(key(name), JSON.stringify(value));
  }
  return {
    getInteractive() {
      const result = InteractiveDicePreferenceSchema.safeParse(get('interactiveDicePreference'));
      return result.success ? result.data : 'table';
    },
    setInteractive(value) {
      return Promise.resolve().then(() => {
        put('interactiveDicePreference', InteractiveDicePreferenceSchema.parse(value));
      });
    },
    getAutoSpawn() { return get('automaticTrayPlacement') === true; },
    setAutoSpawn(value) { return Promise.resolve().then(() => { put('automaticTrayPlacement', value); }); },
  };
}
