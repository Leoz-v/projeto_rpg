import { spaceSquares } from 'rules-engine';
import {
  computeMapLightGrid, computePlayerVisionGrid, decodeFogBits, getFogCell,
  type IntentData, WORLD_UNITS_PER_CELL,
} from '../../shared/protocol';
import { notAllowed, type SessionContext } from './context';
import { targetVisibilityFor } from './visibility';

/** Evento efêmero. A posição só trafega para quem enxerga a célula agora. */
export function resolveMapPing(ctx: SessionContext, playerId: string, { mapId, point }: IntentData<'map.ping'>) {
  const state = ctx.current;
  const map = state.maps[mapId];
  const x = Math.floor(point.x / WORLD_UNITS_PER_CELL);
  const y = Math.floor(point.y / WORLD_UNITS_PER_CELL);
  const denied = () => notAllowed('Escolha um ponto livre e visível no mapa ativo, fora de combate.');
  if (!Number.isSafeInteger(point.x) || !Number.isSafeInteger(point.y) || state.combat || !map || mapId !== state.activeMapId || x < 0 || y < 0 || x >= map.width || y >= map.height) throw denied();

  const tokens = Object.values(state.tokens).filter(t => t.mapId === mapId);
  // Uma recusa por ocupação não deve denunciar um token oculto ao remetente.
  const role = state.players[playerId]?.role ?? 'player';
  const visible = targetVisibilityFor(state, { role, playerId }, ctx.vision);
  for (const token of tokens) {
    const dx = point.x - token.position.x;
    const dy = point.y - token.position.y;
    const side = spaceSquares(token.size) * WORLD_UNITS_PER_CELL;
    if (dx >= 0 && dx < side && dy >= 0 && dy < side && visible(token.id)) throw denied();
  }

  const manualFogBits = decodeFogBits(map.fog.manual, map.width, map.height);
  const covered = getFogCell(manualFogBits, map.width, x, y);
  const scene = map.fog.autoEnabled && !covered ? ctx.vision.sceneFor(map) : null;
  const lightGrid = scene && computeMapLightGrid(map, tokens, scene);
  const recipients = new Set<string>();
  for (const [id, player] of Object.entries(state.players)) {
    if (!player.connected) continue;
    if (player.role !== 'gm') {
      if (covered) continue;
      if (scene && lightGrid) {
        const observers = ctx.vision.observerIdsFor(state, map, tokens, id);
        const grid = computePlayerVisionGrid(map, tokens,
          t => ctx.vision.profileFor(state, ctx.token(t.id), map),
          t => observers.has(t.id), { manualFogBits, lightGrid, heightfield: scene.heightfield });
        if (!getFogCell(grid.seenBits, map.width, x, y)) continue;
      }
    }
    recipients.add(id);
  }
  if (!recipients.has(playerId)) throw denied();
  return { ping: { mapId, point, playerId }, recipients };
}
