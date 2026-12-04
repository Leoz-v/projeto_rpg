import type { VisionStatus } from './types';

/**
 * Modo Espectador (1-para-1 com `vision-5e/scripts/token.mjs` linhas 106–154):
 * quando todos os tokens com visão de um jogador estão derrotados (`defeated`),
 * petrificados (`petrified`) ou inconscientes (`unconscious`), os tokens com visão
 * de outros jogadores passam a servir de fonte de visão para ele.
 */

export interface SpectatorTokenCandidate {
  readonly id: string;
  readonly hidden: boolean;
  readonly hasSight: boolean;
  readonly isOwnedByViewer: boolean;
  readonly isOwnedByAnyPlayer: boolean;
  readonly statuses: ReadonlySet<VisionStatus>;
}

/** Um token derrotado, petrificado ou inconsciente não percebe nada (token.mjs line 107). */
export function canTokenPerceiveForSpectator(token: Pick<SpectatorTokenCandidate, 'hidden' | 'hasSight' | 'statuses'>): boolean {
  if (token.hidden || !token.hasSight) return false;
  return (
    !token.statuses.has('defeated') &&
    !token.statuses.has('petrified') &&
    !token.statuses.has('unconscious')
  );
}

/**
 * Retorna os IDs dos tokens que atuam como observadores para um jogador.
 * Se `spectatorMode` estiver ativo e o jogador possuir tokens mas NENHUM deles puder
 * perceber (todos mortos/petrificados/inconscientes), inclui tokens com visão de outros jogadores.
 */
export function resolveObserverTokenIdsWithSpectator(
  tokens: readonly SpectatorTokenCandidate[],
  spectatorMode: boolean,
): Set<string> {
  const ownTokens = tokens.filter((t) => t.isOwnedByViewer && !t.hidden);
  const observerIds = new Set<string>(ownTokens.map((t) => t.id));

  if (!spectatorMode || ownTokens.length === 0) {
    return observerIds;
  }

  if (ownTokens.some(canTokenPerceiveForSpectator)) {
    return observerIds;
  }

  for (const token of tokens) {
    if (token.isOwnedByAnyPlayer && canTokenPerceiveForSpectator(token)) {
      observerIds.add(token.id);
    }
  }
  return observerIds;
}
