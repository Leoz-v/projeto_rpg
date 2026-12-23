import type { KeyValueStorage } from '../components/SidebarSection';

/**
 * Quais tutoriais este computador já mostrou (nota 0312). A tela inicial, a mesa
 * do mestre e a do jogador são telas diferentes: cada uma se apresenta na primeira visita.
 */

export const TUTORIAL_PLACES = ['lobby', 'gm', 'player'] as const;
export type TutorialPlace = (typeof TUTORIAL_PLACES)[number];

export const TUTORIAL_KEY = 'vtt:tutorial-seen';

/** Os guias avançados já lidos até o fim, para marcar na lista. */
export const GUIDES_KEY = 'vtt:guides-done';

function browserStorage(): KeyValueStorage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function read(storage: KeyValueStorage, key = TUTORIAL_KEY): string[] {
  try {
    const value: unknown = JSON.parse(storage.getItem(key) ?? '[]');
    return Array.isArray(value) ? value.filter((v) => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

/** Sem onde lembrar, o tutorial não abre sozinho: ele voltaria toda vez. */
export function tutorialSeen(place: TutorialPlace, storage = browserStorage()): boolean {
  return storage === null || read(storage).includes(place);
}

export function markTutorialSeen(places: readonly TutorialPlace[], storage = browserStorage()): void {
  if (!storage) return;
  try {
    storage.setItem(TUTORIAL_KEY, JSON.stringify([...new Set([...read(storage), ...places])]));
  } catch { /* Perfil sem armazenamento local. */ }
}

export const guidesDone = (storage = browserStorage()): readonly string[] => (storage ? read(storage, GUIDES_KEY) : []);

export function markGuideDone(id: string, storage = browserStorage()): void {
  if (!storage) return;
  try {
    storage.setItem(GUIDES_KEY, JSON.stringify([...new Set([...read(storage, GUIDES_KEY), id])]));
  } catch { /* Perfil sem armazenamento local. */ }
}
