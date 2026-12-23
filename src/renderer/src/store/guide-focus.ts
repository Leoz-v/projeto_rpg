import { useSyncExternalStore } from 'react';

/** A `SidebarSection` que o passo do tutorial precisa aberta (nota 0329). Não muda a preferência de quem usa. */
let section: string | undefined;
const listeners = new Set<() => void>();

export function setGuideSection(next: string | undefined): void {
  if (section === next) return;
  section = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export const useGuideSection = (): string | undefined => useSyncExternalStore(subscribe, () => section);
