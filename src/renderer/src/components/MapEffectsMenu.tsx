import { useEffect, useId, useRef, useState } from 'react';
import { fxAudio } from '../canvas/fx-sound';
import { type MapEffectsMode, setMapEffects, useMapEffects } from '../store/map-effects';
import { Icon } from './Icon';

/** What the attack and spell effects show and how loud they are, only on this computer. */
export function MapEffectsMenu() {
  const { mode } = useMapEffects();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useId();

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside, true);
    return () => { document.removeEventListener('pointerdown', outside, true); };
  }, [open]);

  return (
    <div ref={root} className="map-effects" onKeyDown={(event) => {
      if (event.key !== 'Escape' || !open) return;
      event.stopPropagation();
      setOpen(false);
      button.current?.focus();
    }}>
      <button ref={button} type="button" aria-label="Efeitos no mapa" title="Efeitos no mapa" aria-expanded={open} aria-controls={panel}
        data-off={mode === 'off'} onClick={() => { setOpen(!open); }}>
        <Icon name="sparkles" />
      </button>
      {open && <div id={panel} role="group" aria-label="Opções dos efeitos" className="map-effects-panel">
        <MapEffectsControls />
      </div>}
    </div>
  );
}

/** The same local controls are available without a map in the app options. */
export function MapEffectsControls() {
  const { mode, volume } = useMapEffects();
  return <div className="map-effects-controls">
    <label>Ataques e magias
      <select value={mode} onChange={(event) => { setMapEffects({ mode: event.target.value as MapEffectsMode }); }}>
        <option value="full">Animações e números</option>
        <option value="numbers">Só números e avisos</option>
        <option value="off">Desligados</option>
      </select>
    </label>
    <label>Volume dos efeitos
      <span className="row">
        <input type="range" min={0} max={100} step={5} value={volume} disabled={mode !== 'full'}
          aria-valuetext={volume ? `${volume}%` : 'Sem som'} onChange={(event) => { setMapEffects({ volume: event.target.valueAsNumber }); }} />
        <output>{volume ? `${volume}%` : 'Sem som'}</output>
      </span>
    </label>
    <button type="button" className="secondary small" disabled={mode !== 'full' || volume === 0}
      onClick={() => { fxAudio.play({ moment: 'hit', element: 'fire' }); }}>Testar som</button>
    <p className="hint">Só para você, neste computador.</p>
  </div>;
}
