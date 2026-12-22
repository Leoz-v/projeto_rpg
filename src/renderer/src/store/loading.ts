import { useSyncExternalStore } from 'react';
import type { TableEvent } from '../../../shared/ipc';

/** Andamento das esperas da tela (nota 0271): arquivos vindos do Host e a entrada na mesa. */

type LoadingEvent = Extract<TableEvent, { kind: 'assetProgress' | 'connecting' }>;

const assets = new Map<string, number>();
let receivingTable = false;
const listeners = new Set<() => void>();
const notify = () => { for (const listener of listeners) listener(); };

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function reportLoading(event: LoadingEvent): void {
  if (event.kind === 'connecting') receivingTable = true;
  else assets.set(event.sha256, event.received / event.total);
  notify();
}

/** Outra mesa, ou nenhuma: o que estava em andamento não vale mais. */
export function resetLoading(): void {
  assets.clear();
  receivingTable = false;
  notify();
}

/** De 0 a 1, ou `undefined` se o arquivo ainda não começou a chegar (ou já estava neste computador). */
export const assetProgress = (sha256: string | null | undefined): number | undefined => (sha256 ? assets.get(sha256) : undefined);
export const isReceivingTable = (): boolean => receivingTable;

export const useAssetProgress = (sha256: string | null | undefined): number | undefined =>
  useSyncExternalStore(subscribe, () => assetProgress(sha256));

/** O Host já aceitou a entrada e está mandando a mesa. */
export const useReceivingTable = (): boolean => useSyncExternalStore(subscribe, isReceivingTable);
