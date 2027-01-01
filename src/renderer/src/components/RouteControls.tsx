import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { type GameMap, MAX_ROUTE_WAYPOINTS, type Role, type Token } from '../../../shared/protocol';
import { allowsMapShortcut } from '../canvas/map-keyboard';
import type { MapStage } from '../canvas/MapStage';
import { formatRulerLabel, measureRulerPath, type RulerUnit } from '../canvas/ruler';
import type { RulerPath } from '../canvas/ruler-path';
import { canTraverseMap, type TopDownMovementSurface } from '../canvas/token-movement';
import { sendIntent } from '../store/table';

interface Props {
  path: RulerPath;
  movement: Pick<MapStage, 'prepareRoute'>;
  map: GameMap;
  tokens: Readonly<Record<string, Token>>;
  playerId: string;
  role: Role;
  surface: TopDownMovementSurface | undefined;
  unit: RulerUnit;
  onClose: () => void;
  onError: (error: string | null) => void;
}

/** A line belongs to the token under its first point, independent of selection. */
export function RouteControls({ path, movement, map, tokens, playerId, role, surface, unit, onClose, onError }: Props) {
  const plan = useSyncExternalStore(path.subscribe, path.snapshot);
  const token = plan && tokens[plan.token.id];
  const valid = plan && token && token.mapId === map.id && plan.token.mapId === map.id
    && token.size === plan.token.size && token.position.x === plan.token.position.x
    && token.position.y === plan.token.position.y && (role === 'gm' || token.ownerIds.includes(playerId));

  useEffect(() => {
    if (plan && !valid && path.snapshot() === plan) path.clear();
  }, [path, plan, valid]);

  const waypoints = plan?.waypoints;
  const tooLong = (waypoints?.length ?? 0) > MAX_ROUTE_WAYPOINTS;
  const blocked = token && waypoints && !tooLong ? waypoints.findIndex((to, i) =>
    !canTraverseMap(map, { size: token.size, elevation: token.elevation, position: waypoints[i - 1] ?? token.position },
      to, role, 'walk', surface)) : -1;
  const ready = valid && waypoints?.length && !tooLong && blocked < 0;
  const confirm = useCallback(() => {
    if (!ready || path.snapshot() !== plan) return;
    const from = token.position;
    const finish = movement.prepareRoute(token.id, from, waypoints);
    path.clear();
    onClose();
    void sendIntent({ kind: 'token.route', data: { tokenId: token.id, mapId: map.id, from, waypoints } }).then(error => {
      finish(error);
      onError(error);
    });
  }, [ready, token, waypoints, path, plan, movement, onClose, map.id, onError]);

  useEffect(() => {
    if (!ready) return;
    function onKey(event: KeyboardEvent) {
      if (event.code !== 'Space' || event.altKey || event.ctrlKey || event.metaKey || !allowsMapShortcut(event)) return;
      if (event.target instanceof Element && event.target.closest('button, a, [role="button"], [role="checkbox"]')) return;
      event.preventDefault();
      if (!event.repeat) confirm();
    }
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); };
  }, [ready, confirm]);

  if (!valid || !waypoints) return <span className="ruler-hint">Comece no seu token para mover. Shift adiciona curvas.</span>;
  return (
    <div className="route-controls" role="group" aria-label="Rota do token">
      <strong>{token.name}</strong>
      <output>{formatRulerLabel(measureRulerPath(path.points), unit)} · {waypoints.length}/{MAX_ROUTE_WAYPOINTS} pontos</output>
      <span className="ruler-hint">Shift adiciona curvas. Esc cancela.</span>
      {tooLong && <span className="error" role="alert">Use Desfazer para reduzir a rota a {MAX_ROUTE_WAYPOINTS} pontos.</span>}
      {blocked >= 0 && <span className="error" role="alert">Trecho {blocked + 1} bloqueado. Desfaça e escolha outro caminho.</span>}
      <button type="button" disabled={!waypoints.length} onClick={() => { path.undo(); }}>Desfazer</button>
      <button type="button" onClick={() => { path.clear(); }}>Cancelar</button>
      <button type="button" className="active" aria-keyshortcuts="Space" disabled={!ready} onClick={confirm}>
        Confirmar <kbd aria-hidden="true">Espaço</kbd>
      </button>
    </div>
  );
}
