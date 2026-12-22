import { useSyncExternalStore } from 'react';
import { fxAudio } from '../canvas/fx-sound';

/** Personal choices for this computer: how much of the attack and spell effects shows, and how loud. */
export type MapEffectsMode = 'full' | 'numbers' | 'off';
export interface MapEffects { mode: MapEffectsMode; volume: number }

const KEY = 'vtt.map-effects.v2';
/** The first version only turned everything on or off. */
const OLD_KEY = 'vtt.map-effects.v1';
const listeners = new Set<() => void>();

export function parseMapEffects(saved: string | null, old: string | null): MapEffects {
  const settings: MapEffects = { mode: old === 'off' ? 'off' : 'full', volume: 50 };
  try {
    const value = JSON.parse(saved ?? '{}') as Record<string, unknown> | null;
    if (value?.['mode'] === 'full' || value?.['mode'] === 'numbers' || value?.['mode'] === 'off') settings.mode = value['mode'];
    const volume = value?.['volume'];
    if (typeof volume === 'number' && volume >= 0 && volume <= 100) settings.volume = volume;
  } catch { /* Keep the defaults. */ }
  return settings;
}

function read(): MapEffects {
  try { return parseMapEffects(localStorage.getItem(KEY), localStorage.getItem(OLD_KEY)); } catch { return parseMapEffects(null, null); }
}
let current = read();
fxAudio.volume = current.volume;

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export function setMapEffects(change: Partial<MapEffects>): void {
  current = { ...current, ...change };
  fxAudio.volume = current.volume;
  try { localStorage.setItem(KEY, JSON.stringify(current)); } catch { /* This session only. */ }
  for (const listener of listeners) listener();
}

export const useMapEffects = (): MapEffects => useSyncExternalStore(subscribe, () => current);
