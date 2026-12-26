import { createContext, useSyncExternalStore } from 'react';
import type { Area } from 'rules-engine/schemas';
import type { AreaTemplate, Point } from '../../../shared/protocol';

/** Identifies the cast dialog whose draft is being picked on the live map. */
export const TeleportDraftOwnerContext = createContext<string | undefined>(undefined);

/**
 * A área que quem olha está posicionando no mapa (nota 0099): o formulário da
 * magia ou da ação pede, o mapa mostra a prévia e manda `template.place` no
 * clique. Só na tela deste cliente; o gabarito confirmado é do estado da sessão.
 */
export interface AreaPlacementRequest {
  area: Area;
  label: string;
  /** De quem parte (o Cone, a Linha, a Emanação). */
  fromTokenId?: string | undefined;
  source?: AreaTemplate['source'];
  areaIndex?: number;
  /** Seleciona um destino de teleporte, não cria um gabarito persistente. */
  teleport?: {
    entryId: string;
    part: number;
    tokenId: string;
    mapId: string;
    distanceFeet: number;
    requiresSight: boolean;
    /** Draft selections return coordinates; they never dispatch a spell intent. */
    draftOwner?: string | undefined;
    selectDestination?: ((destination: Point) => void) | undefined;
  };
  /**
   * O clique vai para quem pediu, no lugar do `template.place` (a criatura
   * invocada, com o espaço dela como Cubo; nota 0119). Quem pediu encerra.
   */
  place?: ((at: { x: number; y: number }) => void) | undefined;
}

let current: AreaPlacementRequest | null = null;
const listeners = new Set<() => void>();

const notify = (): void => {
  for (const listener of listeners) listener();
};

export function startAreaPlacement(request: AreaPlacementRequest): void {
  current = request;
  notify();
}

export function cancelAreaPlacement(): void {
  if (current === null) return;
  current = null;
  notify();
}

/** Compare identity before an asynchronous placement result closes a newer picker. */
export function getAreaPlacement(): AreaPlacementRequest | null { return current; }

/** A local draft callback must never resolve an old or replaced request. */
export function completeTeleportDraft(request:AreaPlacementRequest,destination:Point):boolean {
  const select=request.teleport?.selectDestination;
  if(current!==request||!select)return false;
  select(destination);
  if(current===request)cancelAreaPlacement();
  return true;
}

export function useAreaPlacement(): AreaPlacementRequest | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
    () => null,
  );
}
