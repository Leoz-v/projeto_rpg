import { z } from 'zod';
import { defaultMedia, MediaSchema, type DiceMedia } from './media';
import { InteractiveDicePreferenceSchema, type InteractiveDicePreference } from '../../../../shared/protocol';

export const MAX_HOLD_MS = 15000;
export const MAX_FADE_MS = 1500;
const DismissalSchema = z.object({
  autoHide: z.boolean(),
  holdMs: z.int().min(0).max(MAX_HOLD_MS),
  pickupMs: z.int().min(0).max(MAX_HOLD_MS),
  fadeMs: z.int().min(0).max(MAX_FADE_MS),
  clickToDismiss: z.boolean(),
}).readonly();
export type DiceDismissal = z.infer<typeof DismissalSchema>;
export const defaultDismissal: DiceDismissal = Object.freeze({
  autoHide: true, holdMs: 3500, pickupMs: 6000, fadeMs: 400, clickToDismiss: true,
});

const AreaSchema = z.object({
  width: z.int().min(35).max(100), height: z.int().min(35).max(100),
  x: z.int().min(0).max(100), y: z.int().min(0).max(100),
}).readonly();
export type RollingArea = z.infer<typeof AreaSchema>;
export const defaultArea: RollingArea = Object.freeze({ width: 90, height: 80, x: 50, y: 50 });

const PlaybackSchema = z.object({
  area: AreaSchema.optional(),
  size: z.int().min(75).max(200).optional(),
  layer: z.enum(['under', 'normal', 'over']).optional(),
  placement: z.enum(['top', 'center', 'bottom']).optional(),
  celebrations: z.boolean().optional(),
  effectVolume: z.int().min(0).max(100).optional(),
  enabled: z.boolean(),
  force: z.literal([0.5, 1, 2]),
  throwStyle: z.enum(['scatter', 'roll', 'arc', 'drop']).optional(),
  // Even two queued throws must fit the existing chat reveal budget at normal speed.
  speed: z.literal([1, 1.5, 2]),
  volume: z.number().int().min(0).max(100),
  dismissal: DismissalSchema.optional(),
}).readonly();
export type DicePlaybackSettings = z.infer<typeof PlaybackSchema>;
export const defaultSize = 150;
export const defaultPlayback: DicePlaybackSettings = Object.freeze({
  enabled: true, force: 1, speed: 1, volume: 75, size: defaultSize, throwStyle: 'arc',
  area: defaultArea, celebrations: true, effectVolume: 100, dismissal: defaultDismissal,
});

export function rollingArea(settings: DicePlaybackSettings): RollingArea {
  return settings.area ?? { ...defaultArea, y: settings.placement === 'top' ? 0 : settings.placement === 'bottom' ? 100 : 50 };
}

export function areaStyle(area: RollingArea) {
  return { width: String(area.width) + '%', height: String(area.height) + '%',
    left: String(area.x * (100 - area.width) / 100) + '%', top: String(area.y * (100 - area.height) / 100) + '%' };
}

type PreferenceStore = Pick<Storage, 'getItem' | 'setItem'>;
export interface NativeDicePreferences {
  getMedia: () => DiceMedia;
  setMedia(value: DiceMedia): void;
  getPlayback: () => DicePlaybackSettings;
  setPlayback(value: DicePlaybackSettings): void;
  subscribePlayback: (listener: () => void) => () => void;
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
  function put(name: string, value: string | boolean | DicePlaybackSettings | DiceMedia): void {
    storage.setItem(key(name), JSON.stringify(value));
  }
  const saved = PlaybackSchema.safeParse(read(key('playback')));
  const savedMedia = MediaSchema.safeParse(read(key('media')));
  let media = savedMedia.success ? savedMedia.data : defaultMedia;
  let playback = saved.success ? saved.data : defaultPlayback;
  const listeners = new Set<() => void>();
  return {
    getMedia: () => media,
    setMedia(value) {
      const next = MediaSchema.parse(value);
      put('media', next);
      media = next;
      for (const listener of listeners) listener();
    },
    getPlayback: () => playback,
    setPlayback(value) {
      const next = PlaybackSchema.parse(value);
      put('playback', next);
      playback = next;
      for (const listener of listeners) listener();
    },
    subscribePlayback(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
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
