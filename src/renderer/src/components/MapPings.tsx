import { useEffect, useRef, useState } from 'react';
import { type GameMap, type MapPing, type Point, type SessionState, WORLD_UNITS_PER_CELL } from '../../../shared/protocol';
import { playerColorHex } from '../canvas/targeting';
import { onMapPing, sendIntent } from '../store/table';

export function pingHandler(map: GameMap, setError: (message: string | null) => void) {
  return ({ x, y }: Point) => {
    if (!(x >= 0 && y >= 0 && x < map.width * WORLD_UNITS_PER_CELL && y < map.height * WORLD_UNITS_PER_CELL)) return;
    const point = { x: Math.floor(x), y: Math.floor(y) };
    void sendIntent({ kind: 'map.ping', data: { mapId: map.id, point } }).then(setError);
  };
}

interface Props {
  mapId: string;
  stage: { projectPing(point: Point): Point | null };
  players: SessionState['players'];
}

export function MapPings({ mapId, stage, players }: Props) {
  const [pings, setPings] = useState<MapPing[]>([]);
  useEffect(() => {
    const timers = new Map<string, number>();
    const stop = onMapPing(ping => {
      if (ping.mapId !== mapId) return;
      const { playerId } = ping;
      const withoutSender = (list: MapPing[]) => list.filter(p => p.playerId !== playerId);
      setPings(list => [...withoutSender(list), ping]);
      window.clearTimeout(timers.get(playerId));
      timers.set(playerId, window.setTimeout(() => {
        timers.delete(playerId);
        setPings(withoutSender);
      }, 1800));
    });
    return () => {
      stop();
      for (const timer of timers.values()) window.clearTimeout(timer);
    };
  }, [mapId]);

  return pings.map(ping => (
    <Marker key={ping.playerId} ping={ping} stage={stage} name={players[ping.playerId]?.displayName ?? 'Jogador'} />
  ));
}

function Marker({ ping, stage, name }: { ping: MapPing; stage: Props['stage']; name: string }) {
  const marker = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const node = marker.current;
    if (!node) return;
    let frame: number;
    const update = () => {
      const at = stage.projectPing(ping.point);
      node.hidden = !at;
      if (at) node.style.transform = `translate(${at.x}px, ${at.y}px) translate(-50%, -50%)`;
      frame = requestAnimationFrame(update);
    };
    update();
    return () => { cancelAnimationFrame(frame); };
  }, [ping, stage]);

  const color = '#' + playerColorHex(ping.playerId).toString(16).padStart(6, '0');
  return <span ref={marker} className="map-ping" role="img" aria-label={`Sinal de ${name}`} style={{ color }} />;
}
