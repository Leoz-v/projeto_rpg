import { useEffect, useRef, useState } from 'react';
import { spaceSquares } from 'rules-engine/space';
import type { VisionProfile } from 'rules-engine/vision';
import { type GameMap, type Point, type Token, WORLD_UNITS_PER_CELL } from '../../../shared/protocol';
import { MapStage } from '../canvas/MapStage';
import { useTable } from '../store/table';

interface Props {
  map: GameMap;
  token: Token;
  distanceFeet: number;
  requiresSight: boolean;
  selected?: Point | undefined;
  onSelect: (destination: Point) => void;
}

/** Same Pixi map, assets and fog as the table, with no token-editing intents. */
export function TeleportDestinationPicker({ map, token, distanceFeet, requiresSight, selected, onSelect }: Props) {
  const table = useTable();
  const view = table.status === 'table' ? table.view : undefined;
  const host = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<MapStage | null>(null);
  const [error, setError] = useState(false);
  const [blocked,setBlocked]=useState<string|null>(null);
  const [profiles, setProfiles] = useState<Record<string, VisionProfile>>({});
  const onPick = useRef(onSelect);
  useEffect(() => { onPick.current = onSelect; }, [onSelect]);
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let cancelled = false;
    let created: MapStage | undefined;
    const noop = () => {};
    void MapStage.create(element, {
      onMove: noop, onSelect: noop, onRotate: noop, onOpenSheet: noop, onToggleTarget: noop,
      onFogPaint: noop, onFogRect: noop, onOpenHud: noop, onOpenLightHud: noop, onCloseHud: noop,
    }).then(value => {
      if (cancelled) { value.destroy(); return; }
      created = value;
      setStage(value);
    }).catch(() => { if (!cancelled) setError(true); });
    return () => { cancelled = true; created?.destroy(); };
  }, []);
  const tokens = view?.state.tokens;
  const characters = view?.state.characters;
  const maps = view?.state.maps;
  const content = view?.state.content;
  useEffect(() => {
    let current = true;
    void window.vtt.tokenVisionProfiles().then(result => {
      if (current && result.ok) setProfiles(result.value);
    }).catch(() => {});
    return () => { current = false; };
  }, [tokens, characters, maps, content]);
  useEffect(() => {
    if (!stage || !view) return;
    stage.setScene({
      map, tokens: Object.values(view.state.tokens), characters: view.state.characters, visionProfiles: profiles,
      viewer: { role: view.info.role, playerId: view.info.playerId },
      canDrag: () => false, selectedIds: [], targetedIds: [], activeId: null,
      conditions: () => [], health: () => null, isDead: t => t.dead,
      fogTool: 'none', keyboardMovementBlocked: true,
    });
  }, [stage, map, profiles, view]);
  useEffect(() => {
    if (!stage) return;
    stage.setAreaPlacement({
      area: { shape: 'cube', size: spaceSquares(token.size) * 5, origin: 'point' },
      teleport: { tokenId: token.id, distanceFeet, requiresSight, selected },
      onBlocked:setBlocked,
      onPlace: at => {
        setBlocked(null);
        const side = spaceSquares(token.size);
        if (at.x < 0 || at.y < 0 || at.x + side > map.width || at.y + side > map.height) return;
        onPick.current({ x: at.x * WORLD_UNITS_PER_CELL, y: at.y * WORLD_UNITS_PER_CELL });
      },
    });
  }, [stage, token.id, token.size, distanceFeet, requiresSight, selected, map.width, map.height]);
  useEffect(() => {
    if (!stage) return;
    const half = spaceSquares(token.size) * WORLD_UNITS_PER_CELL / 2;
    stage.centerOn({ x: token.position.x + half, y: token.position.y + half });
    // Use a close view for local spells rather than the whole campaign map.
    const width = host.current?.clientWidth ?? 0;
    const height = host.current?.clientHeight ?? 0;
    const span = (distanceFeet * 2 / 5 + spaceSquares(token.size) + 2) * WORLD_UNITS_PER_CELL;
    const zoom = Math.min(width, height) / span;
    if (zoom > 0) stage.zoomFromCenter(zoom / stage.zoomLevel());
  }, [stage, map.id, token.id, token.size, token.position.x, token.position.y, distanceFeet]);
  return <div>
    <p className="hint">Clique no mapa para escolher. Verde: prévia válida; vermelho: bloqueado; amarelo: visão ainda não confirmada. A borda dourada marca a escolha.</p>
    {error && <p role="alert">Não foi possível abrir o mapa. Use as coordenadas abaixo.</p>}
    <div ref={host} aria-label="Mapa de destino do teleporte" style={{ width: '100%', height: 'min(58vh, 560px)', minHeight: 320, overflow: 'hidden', position: 'relative', background: '#101115' }} />
    {blocked&&<p role="status">{blocked}</p>}
    <div className="row">
      <button type="button" disabled={!stage} onClick={() => stage?.zoomFromCenter(1.25)} aria-label="Ampliar mapa">+</button>
      <button type="button" disabled={!stage} onClick={() => stage?.zoomFromCenter(0.8)} aria-label="Reduzir mapa">−</button>
    </div>
  </div>;
}
