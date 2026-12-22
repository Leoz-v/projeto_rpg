import { useSyncExternalStore } from 'react';

/** Personal choice for this computer: show the attack and spell effects on the map. On by default. */
const KEY = 'vtt.map-effects.v1';
const listeners = new Set<() => void>();

function read(): boolean {
  try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; }
}
let enabled = read();

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export function setMapEffects(next: boolean): void {
  enabled = next;
  try { localStorage.setItem(KEY, next ? 'on' : 'off'); } catch { /* This session only. */ }
  for (const listener of listeners) listener();
}

export const useMapEffects = (): boolean => useSyncExternalStore(subscribe, () => enabled);
