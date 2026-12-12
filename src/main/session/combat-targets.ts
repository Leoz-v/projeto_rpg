import { type Role, type Token } from '../../shared/protocol';
import { type SessionContext, notAllowed } from './context';
import { targetVisibilityFor } from './visibility';

type CombatSource = { tokenId: string } | { characterId: string };

/**
 * Valida os IDs escolhidos pelo cliente, não a lista de mira nem a visão antiga.
 * Uma criatura não detectada pode ser atingida por adjudicação do mestre (por
 * exemplo, atacar uma posição presumida ou resolver uma área). O cliente não
 * pode usar um ID oculto como substituto dessa adjudicação.
 */
export function requireCombatTargets(
  ctx: SessionContext,
  playerId: string,
  role: Role,
  ids: readonly string[],
  source?: CombatSource,
): Token[] {
  if (role === 'gm') return ids.map((id) => ctx.token(id));
  const isVisible = targetVisibilityFor(ctx.current, { playerId, role }, ctx.vision);
  const maps = new Set<string>();
  if (source && 'tokenId' in source) {
    const token = ctx.current.tokens[source.tokenId];
    if (token) maps.add(token.mapId);
  } else if (source) {
    for (const token of Object.values(ctx.current.tokens)) {
      if (token.characterId === source.characterId) maps.add(token.mapId);
    }
    // Uma ficha sem token ainda pode resolver ações no mapa ativo.
    if (maps.size === 0 && ctx.current.activeMapId !== null) maps.add(ctx.current.activeMapId);
  } else if (ctx.current.activeMapId !== null) {
    maps.add(ctx.current.activeMapId);
  }
  return ids.map((id) => {
    const token = ctx.current.tokens[id];
    if (!token || !maps.has(token.mapId) || !isVisible(id)) throw notAllowed('Alvo não disponível para esta ação');
    return token;
  });
}
