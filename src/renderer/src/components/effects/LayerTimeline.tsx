import { useRef } from 'react';
import type { EffectLayer } from '../../../../shared/map-effect';
import type { StageClock } from '../../canvas/EffectStage';
import { layerName } from './labels';

/**
 * The layers over the time of the effect, under its preview. A bar selects its
 * layer and can be dragged; the "Espera" control does the same by keyboard.
 */
export function LayerTimeline({ layers, clock, speed, selected, onSelect, onDelay }: {
  layers: readonly EffectLayer[]; clock: StageClock; speed: number; selected: number; onSelect: (index: number) => void; onDelay: (index: number, delay: number) => void;
}) {
  const drag = useRef<{ x: number; delay: number; scale: number } | null>(null);
  if (layers.length === 0) return null;
  const share = (ms: number) => `${Math.min(100, (ms / clock.length) * 100)}%`;
  return <div className="effect-tracks" role="group" aria-label="Linha do tempo das camadas">
    {layers.map((layer, i) => {
      const start = (layer.moment === 'land' ? clock.land : 0) + layer.delay / speed;
      return <div key={i} className="effect-track">
        <button type="button" aria-pressed={i === selected} title="Arraste para mudar a espera" style={{ left: share(start), width: share(layer.duration / speed), borderColor: layer.color }}
          onClick={() => { onSelect(i); }}
          onPointerDown={(event) => {
            const track = event.currentTarget.parentElement;
            if (event.button !== 0 || !track) return;
            // The scale is kept while dragging, even as the effect gets longer.
            drag.current = { x: event.clientX, delay: layer.delay, scale: (clock.length * speed) / track.clientWidth };
            event.currentTarget.setPointerCapture(event.pointerId);
            onSelect(i);
          }}
          onPointerMove={(event) => {
            const from = drag.current;
            if (!from || Math.abs(event.clientX - from.x) < 3) return;
            onDelay(i, Math.min(3000, Math.max(0, Math.round((from.delay + (event.clientX - from.x) * from.scale) / 10) * 10)));
          }}
          onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
          <span>{layerName(layer)}</span>
        </button>
      </div>;
    })}
    <span className="effect-mark" style={{ left: share(clock.land) }} aria-hidden="true" title="Acerto" />
    <span className="effect-playhead" style={{ left: share(clock.time) }} aria-hidden="true" />
  </div>;
}
