import { type MouseEvent, useEffect, useId, useRef, useState } from 'react';
import { spaceSquares } from 'rules-engine/space';
import { type GameMap, MAX_PARTY_TRANSFER_TOKENS, type Point, type Token, WORLD_UNITS_PER_CELL } from '../../../shared/protocol';
import type { TableView } from '../../../shared/ipc';
import { isPartyTransferToken, planPartyArrival } from '../../../shared/party-transfer';
import { backgroundWorldRect } from '../canvas/map-grid';
import { sendIntent } from '../store/table';
import './party-transfer.css';

const CELL = WORLD_UNITS_PER_CELL;

export function PartyTransferDialog({ view, sourceId, map, close }: {
  view: TableView;
  sourceId: string;
  map: GameMap;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const grid = useId();
  const tokens = Object.values(view.state.tokens);
  const eligible = tokens.filter(t => t.mapId === sourceId && isPartyTransferToken(t));
  const [selection, setSelection] = useState(() => new Set(eligible.slice(0, MAX_PARTY_TRANSFER_TOKENS).map(t => t.id)));
  const [column, setColumn] = useState('');
  const [row, setRow] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [image, setImage] = useState<{ hash: string; width: number; height: number } | null>(null);

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => { element?.close(); };
  }, []);
  useEffect(() => {
    if (map.background === null) return;
    const hash = map.background;
    const img = new Image();
    img.onload = () => { setImage({ hash, width: img.naturalWidth, height: img.naturalHeight }); };
    img.src = `vtt-asset://${hash}`;
    return () => { img.onload = null; };
  }, [map.background]);

  const travelers = eligible.filter(t => selection.has(t.id));
  // Keep larger footprints first, so the arrival cell has space for the largest traveler.
  travelers.sort((a, b) => spaceSquares(b.size) - spaceSquares(a.size) || a.name.localeCompare(b.name, 'pt-BR') || a.id.localeCompare(b.id));
  const occupants = tokens.filter(t => t.mapId === map.id);
  const validCell = (value: string, limit: number): boolean => /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= limit;
  const arrival = validCell(column, map.width) && validCell(row, map.height)
    ? { x: (Number(column) - 1) * CELL, y: (Number(row) - 1) * CELL } : null;
  const placements = arrival ? planPartyArrival(map, arrival, travelers, occupants) : null;
  const mounted = travelers.some(t => t.mounted !== null || tokens.some(other => other.mounted?.tokenId === t.id));
  const blocked = view.state.combat !== null || view.state.activeMapId !== sourceId || map.scene3d !== null;
  const width = map.width * CELL;
  const height = map.height * CELL;
  const background = image && image.hash === map.background ? backgroundWorldRect(map, image) : null;

  function pick(event: MouseEvent<SVGSVGElement>) {
    if (busy) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const column = Math.floor((event.clientX - rect.left) / rect.width * map.width) + 1;
    const row = Math.floor((event.clientY - rect.top) / rect.height * map.height) + 1;
    if (column >= 1 && column <= map.width && row >= 1 && row <= map.height) {
      setColumn(String(column));
      setRow(String(row));
      setError(null);
    }
  }

  async function confirm() {
    if (!arrival || !placements || blocked || mounted || busy) return;
    setBusy(true);
    try {
      const message = await sendIntent({ kind: 'map.transfer_party', data: {
        fromMapId: sourceId, toMapId: map.id, arrival, placements,
      } });
      if (message === null) close();
      else setError(message);
    } catch {
      setError('Não foi possível confirmar a transferência.');
    } finally {
      setBusy(false);
    }
  }

  const footprint = (t: Pick<Token, 'size'>, position: Point, className: string, label?: number) => {
    const side = spaceSquares(t.size) * CELL;
    return <g className={className}>
      <rect x={position.x} y={position.y} width={side} height={side} />
      {label !== undefined && <text x={position.x + side / 2} y={position.y + side / 2}
        textAnchor="middle" dominantBaseline="central" fontSize={CELL * 0.65}>{label}</text>}
    </g>;
  };

  return <dialog ref={dialog} className="party-transfer panel" aria-label="Transferir grupo" onCancel={event => {
    event.preventDefault();
    if (!busy) close();
  }}>
    <h2>Transferir grupo para {map.name}</h2>
    <p>Selecione os viajantes e marque a chegada no mapa ou pelas coordenadas. Nada muda até confirmar.</p>
    <div className="party-transfer-layout">
      <fieldset className="stack" disabled={busy}>
        <legend>Viajantes ({travelers.length}/{MAX_PARTY_TRANSFER_TOKENS})</legend>
        {eligible.length === 0 && <p>Nenhum token do grupo na cena de origem.</p>}
        {eligible.map(t => <label className="check" key={t.id}>
          <input type="checkbox" checked={selection.has(t.id)}
            disabled={!selection.has(t.id) && travelers.length >= MAX_PARTY_TRANSFER_TOKENS}
            onChange={() => {
              setError(null);
              setSelection(old => {
                const next = new Set(old);
                if (next.has(t.id)) next.delete(t.id); else next.add(t.id);
                return next;
              });
            }} />{t.name}
        </label>)}
      </fieldset>
      <div className="stack">
        <div className="row">
          <label>Coluna <input type="number" min={1} max={map.width} value={column} disabled={busy}
            onChange={e => { setColumn(e.target.value); setError(null); }} /></label>
          <label>Linha <input type="number" min={1} max={map.height} value={row} disabled={busy}
            onChange={e => { setRow(e.target.value); setError(null); }} /></label>
        </div>
        <svg className="party-transfer-map" role="img" aria-label="Prévia do mapa de chegada" viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio="none" style={{ aspectRatio: `${width} / ${height}` }} onClick={pick}>
          <defs><pattern id={grid} width={CELL} height={CELL} patternUnits="userSpaceOnUse">
            <path d={`M ${CELL} 0 H 0 V ${CELL}`} fill="none" stroke="currentColor" vectorEffect="non-scaling-stroke" />
          </pattern></defs>
          {background && map.background && <image href={`vtt-asset://${map.background}`} x={background.x} y={background.y} width={background.width}
            height={background.height} preserveAspectRatio="none" />}
          <rect width={width} height={height} fill={`url(#${grid})`} className="party-transfer-grid" />
          {map.walls.map(w => <line key={w.id} x1={w.x1 * CELL} y1={w.y1 * CELL} x2={w.x2 * CELL} y2={w.y2 * CELL}
            stroke="currentColor" vectorEffect="non-scaling-stroke" />)}
          {occupants.map(t => <g key={t.id}>{footprint(t, t.position, 'party-transfer-occupied')}</g>)}
          {placements?.map((p, i) => {
            const t = travelers[i];
            return t ? <g key={t.id}>{footprint(t, p.position, 'party-transfer-destination', i + 1)}</g> : null;
          })}
        </svg>
        {placements && <ol className="party-transfer-coordinates" aria-label="Posições de chegada">
          {placements.map((p, i) => <li key={p.tokenId}>
            {travelers[i]?.name}: coluna {p.position.x / CELL + 1}, linha {p.position.y / CELL + 1}
          </li>)}
        </ol>}
      </div>
    </div>
    {blocked && <p role="alert">A cena mudou ou há combate em andamento.</p>}
    {mounted && <p role="alert">Desmonte os viajantes antes de transferir o grupo.</p>}
    {arrival && travelers.length > 0 && !placements && <p role="status">Não há espaço suficiente perto dessa chegada.</p>}
    {error && <p role="alert" className="error">{error}</p>}
    <div className="row">
      <button type="button" onClick={() => void confirm()} disabled={!placements || blocked || mounted || busy}>Confirmar transferência</button>
      <button type="button" className="secondary" onClick={close} disabled={busy}>Cancelar</button>
    </div>
  </dialog>;
}
