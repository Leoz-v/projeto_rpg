import { useSyncExternalStore } from 'react';

/** A rolagem de tabela que o mestre está transformando em encontro (nota 0325): o chat abre, o painel do mestre desenha. */
let entryId: string | null = null;
const listeners = new Set<() => void>();

export function openEncounterDraft(id: string | null): void {
  entryId = id;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export const useEncounterDraft = (): string | null => useSyncExternalStore(subscribe, () => entryId);
