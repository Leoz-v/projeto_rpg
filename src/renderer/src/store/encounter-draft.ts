import { useSyncExternalStore } from 'react';

/** O sorteio que o mestre está transformando em encontro (nota 0326) ou em saque (nota 0328): o chat abre, o painel do mestre desenha. */
interface Draft { kind: 'encounter' | 'treasure'; entryId: string }
let draft: Draft | null = null;
const listeners = new Set<() => void>();

export function openDraft(next: Draft | null): void {
  draft = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** O id da entrada do chat aberta nesta janela, ou `null`. */
export const useDraft = (kind: Draft['kind']): string | null => useSyncExternalStore(subscribe, () => (draft?.kind === kind ? draft.entryId : null));
