import { useEffect, useMemo, useState } from 'react';
import { type GameMap, MAX_ROUTE_WAYPOINTS, type Point, type Role, type Token, WORLD_UNITS_PER_CELL } from '../../../shared/protocol';
import { placeToken, tokenSide } from '../canvas/geometry';
import type { MapStage } from '../canvas/MapStage';
import { formatRulerLabel, measureRulerPath, type RulerUnit } from '../canvas/ruler';
import { canTraverseMap, type TopDownMovementSurface } from '../canvas/token-movement';
import { sendIntent } from '../store/table';

interface Props {
  stage: MapStage;
  map: GameMap;
  token: Token;
  role: Role;
  surface: TopDownMovementSurface | undefined;
  unit: RulerUnit;
  onClose: () => void;
  onError: (error: string | null) => void;
}

/** O rascunho pertence só à seleção e à posição inicial desta instância. */
export function RouteControls({ stage, map, token, role, surface, unit, onClose, onError }: Props) {
  const [waypoints, setWaypoints] = useState<Point[]>([]);
  const { position: from, size } = token;
  const half = tokenSide(size) / 2;
  // A régua desenha nos centros. O protocolo usa o canto do token.
  const points = useMemo(() => [from, ...waypoints].map(p => ({
    x: (p.x + half) / WORLD_UNITS_PER_CELL - 0.5,
    y: (p.y + half) / WORLD_UNITS_PER_CELL - 0.5,
  })), [from, waypoints, half]);
  const blocked = waypoints.findIndex((to, i) =>
    !canTraverseMap(map, { size, elevation: token.elevation, position: waypoints[i - 1] ?? from }, to, role, 'walk', surface));

  useEffect(() => {
    stage.setRulerOptions({ shape: 'line', unit });
    stage.setRulerMode(true, {
      points,
      onWaypoint: world => {
        const to = placeToken({ x: world.x - half, y: world.y - half }, size, map);
        setWaypoints(current => {
          const last = current.at(-1) ?? from;
          if (current.length >= MAX_ROUTE_WAYPOINTS || (last.x === to.x && last.y === to.y)) return current;
          return [...current, to];
        });
      },
    });
    return () => { stage.setRulerMode(false); };
  }, [stage, points, half, size, map, from, unit]);

  function confirm() {
    onClose();
    void sendIntent({ kind: 'token.route', data: { tokenId: token.id, mapId: map.id, from, waypoints } }).then(onError);
  }

  return (
    <div className="ruler-popover route-controls" role="group" aria-label="Rota do token">
      <strong>{token.name}</strong>
      <span className="ruler-hint">Clique no mapa para adicionar pontos. Esc cancela.</span>
      <output>{formatRulerLabel(measureRulerPath(points), unit)} · {waypoints.length}/{MAX_ROUTE_WAYPOINTS} pontos</output>
      {blocked >= 0 && <span className="error" role="alert">Trecho {blocked + 1} bloqueado. Desfaça e escolha outro caminho.</span>}
      <button type="button" disabled={!waypoints.length} onClick={() => { setWaypoints(waypoints.slice(0, -1)); }}>Desfazer</button>
      <button type="button" onClick={onClose}>Cancelar</button>
      <button type="button" className="active" disabled={!waypoints.length || blocked >= 0} onClick={confirm}>Confirmar rota</button>
    </div>
  );
}
