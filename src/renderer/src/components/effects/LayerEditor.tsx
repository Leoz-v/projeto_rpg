import { useState } from 'react';
import { EFFECT_MATTERS, type EffectLayer, type EffectMatter, LAYER_KINDS, type MapEffects, MAX_EFFECT_LAYERS } from '../../../../shared/map-effect';
import { newLayer } from '../../canvas/layer-presets';
import { Icon } from '../Icon';
import { Slider, SoundFields } from './fields';
import { FADE_LABEL, LAYER_LABEL, layerName, MATTER_LABEL, PLACE_LABEL } from './labels';

const seconds = (ms: number): string => `${(ms / 1000).toFixed(2).replace('.', ',')} s`;
const whole = (value: number): string => String(value);
const turns = (value: number): string => (value === 0 ? 'Parado' : `${Math.abs(value).toFixed(2).replace('.', ',')} por s`);

/** The layers of an advanced effect (note 0291): the list, and the controls of the one selected. */
export function LayerEditor({ layers, main, selected, color, matter, area, sounds, onSelect, onMain, onChange }: {
  layers: readonly EffectLayer[]; main: boolean; selected: number; color: string; matter: EffectMatter; area: boolean; sounds: MapEffects['sounds'];
  onSelect: (index: number) => void; onMain: (main: boolean) => void; onChange: (layers: EffectLayer[]) => void;
}) {
  const [kind, setKind] = useState<EffectLayer['kind']>('glow');
  const layer = layers[selected];
  const full = layers.length >= MAX_EFFECT_LAYERS;
  const change = (part: Partial<EffectLayer>) => { onChange(layers.map((each, i) => (i === selected ? { ...each, ...part } : each))); };
  const insert = (added: EffectLayer, at: number) => { onChange([...layers.slice(0, at), added, ...layers.slice(at)]); onSelect(at); };
  const move = (to: number) => {
    if (!layer) return;
    const rest = layers.filter((_, i) => i !== selected);
    onChange([...rest.slice(0, to), layer, ...rest.slice(to)]);
    onSelect(to);
  };
  const add = () => {
    const made = newLayer(kind, { ...(kind === 'smoke' ? {} : { color }), matter });
    // Over an area, its edge says who is caught: a new layer starts out inside it.
    insert(area ? { ...made, from: Math.min(1, made.from), to: Math.min(1, made.to) } : made, layers.length);
  };
  const pieces = layer && ['smoke', 'particles', 'rays', 'lightning', 'sigil'].includes(layer.kind);
  const surface = layer && ['glow', 'ring', 'rays', 'sigil'].includes(layer.kind);

  return <fieldset className="effect-layers">
    <legend>Camadas</legend>
    <label className="check"><input type="checkbox" checked={main} onChange={(event) => { onMain(event.target.checked); }} /> Mostrar o efeito principal</label>
    {layers.length === 0 ? <p className="hint">Some camadas ao efeito principal, ou esconda-o e monte o seu do zero.</p>
      : <ol className="effect-list">
        {layers.map((each, i) => <li key={i}>
          <button type="button" className="effect-layer" aria-pressed={i === selected} onClick={() => { onSelect(i); }}>
            <span className="effect-swatch" style={{ background: each.color }} aria-hidden="true" /> {layerName(each)}
          </button>
        </li>)}
      </ol>}
    <div className="effect-source">
      <select aria-label="Tipo de camada" value={kind} onChange={(event) => { setKind(event.target.value as EffectLayer['kind']); }}>
        {LAYER_KINDS.map((each) => <option key={each} value={each}>{LAYER_LABEL[each]}</option>)}
      </select>
      <button type="button" className="secondary" disabled={full} onClick={add}><Icon name="plus" /> Adicionar camada</button>
    </div>
    {full && <p className="hint">Este efeito já tem o máximo de {MAX_EFFECT_LAYERS} camadas.</p>}

    {layer && <div className="effect-layer-fields" role="group" aria-label={`Camada: ${layerName(layer)}`}>
      <div className="effect-save">
        <button type="button" className="secondary" disabled={selected === 0} onClick={() => { move(selected - 1); }}>Para trás</button>
        <button type="button" className="secondary" disabled={selected === layers.length - 1} onClick={() => { move(selected + 1); }}>Para a frente</button>
        <button type="button" className="secondary" disabled={full} onClick={() => { insert({ ...layer }, selected + 1); }}>Duplicar</button>
        <button type="button" className="secondary danger" onClick={() => { onChange(layers.filter((_, i) => i !== selected)); onSelect(Math.max(0, selected - 1)); }}>Remover camada</button>
      </div>
      <label>Nome da camada
        <input type="text" value={layer.name} maxLength={40} placeholder={LAYER_LABEL[layer.kind]} onChange={(event) => { change({ name: event.target.value }); }} />
      </label>
      <label>Desenho
        <select value={layer.kind} onChange={(event) => { change({ kind: event.target.value as EffectLayer['kind'] }); }}>
          {LAYER_KINDS.map((each) => <option key={each} value={each}>{LAYER_LABEL[each]}</option>)}
        </select>
      </label>
      {layer.kind === 'particles' && <label>Matéria das partículas
        <select value={layer.matter} onChange={(event) => { change({ matter: event.target.value as EffectMatter }); }}>
          {EFFECT_MATTERS.map((each) => <option key={each} value={each}>{MATTER_LABEL[each]}</option>)}
        </select>
      </label>}

      <h4>Onde e quando</h4>
      <label>Lugar
        <select value={layer.place} onChange={(event) => { change({ place: event.target.value as EffectLayer['place'] }); }}>
          {(Object.keys(PLACE_LABEL) as EffectLayer['place'][]).map((each) => <option key={each} value={each}>{PLACE_LABEL[each]}</option>)}
        </select>
      </label>
      <label>Começa
        <select value={layer.moment} onChange={(event) => { change({ moment: event.target.value as EffectLayer['moment'] }); }}>
          <option value="leave">Quando o ataque sai</option><option value="land">Quando o ataque acerta</option>
        </select>
      </label>
      <Slider label="Espera" value={layer.delay} max={3000} step={10} format={seconds} onChange={(delay) => { change({ delay }); }} />
      <Slider label="Duração" value={layer.duration} min={100} max={4000} step={10} format={seconds} onChange={(duration) => { change({ duration }); }} />

      <h4>Aparência da camada</h4>
      <div className="effect-colors">
        <label>Cor<input type="color" value={layer.color} onChange={(event) => { change({ color: event.target.value }); }} /></label>
      </div>
      {surface && <label>Tinta
        <select value={layer.blend} onChange={(event) => { change({ blend: event.target.value as EffectLayer['blend'] }); }}>
          <option value="light">Luz, soma ao mapa</option><option value="solid">Sólida, cobre o mapa</option>
        </select>
      </label>}
      <label>Como aparece
        <select value={layer.fade} onChange={(event) => { change({ fade: event.target.value as EffectLayer['fade'] }); }}>
          {(Object.keys(FADE_LABEL) as EffectLayer['fade'][]).map((each) => <option key={each} value={each}>{FADE_LABEL[each]}</option>)}
        </select>
      </label>
      <Slider label="Opacidade" value={layer.opacity} max={1} onChange={(opacity) => { change({ opacity }); }} />
      <Slider label="Tamanho no começo" value={layer.from} max={4} onChange={(from) => { change({ from }); }} />
      <Slider label="Tamanho no fim" value={layer.to} max={4} onChange={(to) => { change({ to }); }} />
      <p className="hint">100% é a borda do token ou da área. Terminar menor puxa a camada para dentro.</p>
      {pieces && <Slider label={layer.kind === 'sigil' ? 'Pontas' : 'Quantidade'} value={layer.kind === 'sigil' ? Math.min(12, Math.max(3, layer.count)) : layer.count}
        min={layer.kind === 'sigil' ? 3 : 1} max={layer.kind === 'sigil' ? 12 : 40} step={1} format={whole} onChange={(count) => { change({ count }); }} />}
      {layer.kind !== 'glow' && <Slider label={layer.kind === 'smoke' || layer.kind === 'particles' ? 'Tamanho das peças' : 'Espessura'} value={layer.grain} min={0.2} max={3} onChange={(grain) => { change({ grain }); }} />}
      {pieces && <Slider label="Giro" value={layer.spin} min={-2} format={turns} onChange={(spin) => { change({ spin }); }} />}
      <Slider label="Subida" value={layer.rise} max={3} onChange={(rise) => { change({ rise }); }} />
      <SoundFields title="Som da camada" moments={['launch', 'swing', 'hit', 'area']} moment={layer.moment === 'leave' ? 'launch' : 'hit'} imported={sounds}
        value={layer.sound} onChange={(sound) => { change({ sound }); }} />
    </div>}
  </fieldset>;
}
