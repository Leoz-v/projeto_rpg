import { useRef, type PointerEvent } from 'react';
import { areaStyle, defaultArea, type RollingArea } from '../dice/native/table-preferences';

const percent = (n: number) => Math.round(Math.min(100, Math.max(0, n)));

export function RollingAreaEditor({ area, change }: { area: RollingArea; change: (next: RollingArea) => void }) {
  const drag = useRef<{ id: number; x: number; y: number; start: RollingArea } | undefined>(undefined);
  function move(event: PointerEvent<HTMLDivElement>) {
    const grip = drag.current;
    const bounds = event.currentTarget.parentElement?.getBoundingClientRect();
    if (!grip || event.pointerId !== grip.id || !bounds?.width || !bounds.height) return;
    const { start } = grip;
    change({ ...start,
      x: start.width === 100 ? start.x : percent(start.x + 10000 * (event.clientX - grip.x) / bounds.width / (100 - start.width)),
      y: start.height === 100 ? start.y : percent(start.y + 10000 * (event.clientY - grip.y) / bounds.height / (100 - start.height)),
    });
  }
  return <>
    <div className="vtt-dice-art-options">
      <button type="button" className="secondary" onClick={() => { change({ ...defaultArea, width: 55, height: 50 }); }}>Compacta</button>
      <button type="button" className="secondary" onClick={() => { change(defaultArea); }}>Ampla</button>
      <button type="button" className="secondary" onClick={() => { change({ ...defaultArea, width: 100, height: 100 }); }}>Mapa inteiro</button>
      <button type="button" className="secondary" onClick={() => { change({ ...area, x: 50, y: 50 }); }}>Centralizar</button>
    </div>
    <div className="vtt-area-editor">
      <div className="vtt-area-map" aria-hidden="true">
        <div style={areaStyle(area)} onPointerDown={event => {
          if (!event.isPrimary || event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, start: area };
        }} onPointerMove={move} onLostPointerCapture={() => { drag.current = undefined; }}>
          {Math.round(area.width * area.height / 100)}%
        </div>
      </div>
      <div>
        {(['width', 'height', 'x', 'y'] as const).map(key => <label key={key}>
          {{ width: 'Largura', height: 'Altura', x: 'Horizontal', y: 'Vertical' }[key]}
          <input type="range" min={key === 'width' || key === 'height' ? 35 : 0} max={100} value={area[key]}
            disabled={(key === 'x' && area.width === 100) || (key === 'y' && area.height === 100)}
            onChange={event => { change({ ...area, [key]: event.currentTarget.valueAsNumber }); }} />
          <span>{area[key]}%</span>
        </label>)}
      </div>
    </div>
    <p className="hint">Arraste o retângulo para posicionar a bandeja. A porcentagem no centro indica a área do mapa coberta.</p>
  </>;
}
