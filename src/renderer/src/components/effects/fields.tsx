import type { EffectSound, MapEffects } from '../../../../shared/map-effect';
import { mixSound } from '../../canvas/effect-presets';
import { mixNames, RECORDED_FILES } from '../../canvas/fx-recordings';
import { type FxMoment, fxAudio } from '../../canvas/fx-sound';
import { Icon } from '../Icon';
import { fileLabel, soundLabel } from './labels';

export const percent = (value: number): string => `${Math.round(value * 100)}%`;

export function Slider({ label, value, min = 0, max = 2, step = 0.05, format = percent, onChange }: {
  label: string; value: number; min?: number; max?: number; step?: number; format?: (value: number) => string; onChange: (value: number) => void;
}) {
  return <label className="effect-slider">
    <span>{label}</span>
    <input type="range" min={min} max={max} step={step} value={value} aria-valuetext={format(value)} onChange={(event) => { onChange(event.target.valueAsNumber); }} />
    <output>{format(value)}</output>
  </label>;
}

export function SoundFields({ title, moments, value, moment, imported, onChange }: {
  imported: MapEffects['sounds'];
  title: string; moments: readonly ('swing' | 'launch' | 'hit' | 'area')[]; value: EffectSound | null; moment: FxMoment; onChange: (sound: EffectSound | null) => void;
}) {
  const change = (part: Partial<EffectSound>) => { if (value) onChange({ ...value, ...part }); };
  return <fieldset>
    <legend>{title}</legend>
    <div className="row effect-source">
      <select aria-label={`Som: ${title}`} value={value?.source ?? ''} onChange={(event) => {
        const source = event.target.value;
        onChange(source ? { ...(value ?? mixSound('hit:fire')), source } : null);
      }}>
        <option value="">Sem som</option>
        {moments.map((each) => <optgroup key={each} label={{ swing: 'Golpes no ar', launch: 'Lançamentos', hit: 'Impactos', area: 'Explosões' }[each]}>
          {mixNames(each).map((name) => <option key={name} value={`mix:${name}`}>{soundLabel(name)}</option>)}
        </optgroup>)}
        {Object.keys(imported).length > 0 && <optgroup label="Importados">
          {Object.entries(imported).map(([sha, { name }]) => <option key={sha} value={`asset:${sha}`}>{name}</option>)}
        </optgroup>}
        <optgroup label="Gravações avulsas">
          {RECORDED_FILES.map((file) => <option key={file} value={`file:${file}`}>{fileLabel(file)}</option>)}
        </optgroup>
      </select>
      <button type="button" className="secondary" disabled={!value} aria-label={`Ouvir: ${title}`} onClick={() => { if (value) fxAudio.play({ moment, element: 'steel', sound: value }); }}>
        <Icon name="play" /> Ouvir
      </button>
    </div>
    {value && <>
      <Slider label="Volume" value={value.volume} onChange={(volume) => { change({ volume }); }} />
      <Slider label="Tom" value={value.pitch} min={0.5} onChange={(pitch) => { change({ pitch }); }} />
      <Slider label="Grave" value={value.bass} onChange={(bass) => { change({ bass }); }} />
      <Slider label="Eco" value={value.echo} onChange={(echo) => { change({ echo }); }} />
    </>}
  </fieldset>;
}
