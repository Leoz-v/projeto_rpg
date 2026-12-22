import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { EFFECT_MATTERS, EFFECT_MOTIONS, type EffectMatter, type EffectSound, type MapEffect } from '../../../../shared/map-effect';
import { EFFECT_PRESETS, isMelee, mixSound, type StageScene } from '../../canvas/effect-presets';
import { EffectStage, type StageClock } from '../../canvas/EffectStage';
import { mixNames, RECORDED_FILES } from '../../canvas/fx-recordings';
import { type FxMoment, fxAudio } from '../../canvas/fx-sound';
import { setMapEffects, useMapEffects } from '../../store/map-effects';
import { Icon } from '../Icon';
import { fileLabel, MATTER_LABEL, MOTION_LABEL, SCENE_LABEL, soundLabel } from './labels';
import '../../styles/effects.css';

type Amounts = 'size' | 'speed' | 'glow' | 'particles' | 'smoke' | 'trail' | 'weight';
const percent = (value: number): string => `${Math.round(value * 100)}%`;

function Slider({ label, value, min = 0, max = 2, onChange }: { label: string; value: number; min?: number; max?: number; onChange: (value: number) => void }) {
  return <label className="effect-slider">
    <span>{label}</span>
    <input type="range" min={min} max={max} step={0.05} value={value} aria-valuetext={percent(value)} onChange={(event) => { onChange(event.target.valueAsNumber); }} />
    <output>{percent(value)}</output>
  </label>;
}

function SoundFields({ title, moments, value, moment, onChange }: {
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

const COLORS: readonly (readonly ['main' | 'core' | 'spark', string])[] = [['main', 'Principal'], ['core', 'Centro'], ['spark', 'Partículas']];
const first = EFFECT_PRESETS.find((preset) => preset.id === 'area-fire') ?? EFFECT_PRESETS[0];

function Studio({ onClose }: { onClose: () => void }) {
  const [presetId, setPresetId] = useState(first?.id ?? '');
  const [effect, setEffect] = useState<MapEffect | undefined>(first?.effect);
  const [scene, setScene] = useState<StageScene>(first?.scene ?? 'token');
  const [clock, setClock] = useState<StageClock>({ time: 0, length: 1, playing: false });
  const [rate, setRate] = useState(1);
  const [loop, setLoop] = useState(true);
  const [bright, setBright] = useState(false);
  const [failed, setFailed] = useState(false);
  const [stage, setStage] = useState<EffectStage | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const { volume } = useMapEffects();
  const title = useId();
  const preset = EFFECT_PRESETS.find((each) => each.id === presetId);
  const groups = useMemo(() => [...new Set(EFFECT_PRESETS.map((each) => each.group))], []);

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    fxAudio.load();
    return () => { element?.close(); };
  }, []);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let made: EffectStage | undefined;
    let gone = false;
    const observer = new ResizeObserver(() => { made?.resize(element.clientWidth, element.clientHeight); });
    void EffectStage.create(element, setClock).then((created) => {
      if (gone) { created.destroy(); return; }
      made = created;
      created.resize(element.clientWidth, element.clientHeight);
      observer.observe(element);
      setStage(created);
    }, () => { if (!gone) setFailed(true); });
    return () => {
      gone = true;
      observer.disconnect();
      made?.destroy();
      setStage(null);
    };
  }, []);

  useEffect(() => { if (stage && effect) stage.show(effect, scene); }, [stage, effect, scene]);
  useEffect(() => { stage?.setBright(bright); }, [stage, bright]);
  useEffect(() => { stage?.setPace(rate, loop); }, [stage, rate, loop]);

  if (!effect) return null;
  const change = (part: Partial<MapEffect>) => { setEffect({ ...effect, ...part }); };
  const amount = (key: Amounts, label: string, min = 0) => <Slider label={label} value={effect[key]} min={min} onChange={(value) => { change({ [key]: value }); }} />;
  const area = scene !== 'token';
  const melee = !area && isMelee(effect);
  const changed = JSON.stringify(effect) !== JSON.stringify(preset?.effect);

  return <dialog ref={dialog} className="effect-studio" aria-labelledby={title} onClose={onClose}>
    <header>
      <h2 id={title}><Icon name="sparkles" /> Estúdio de efeitos</h2>
      <button type="button" className="secondary" onClick={onClose}><Icon name="xmark" /> Fechar</button>
    </header>
    <div className="effect-studio-body">
      <section className="effect-preview" aria-label="Prévia">
        <div ref={host} className="effect-stage" role="img" aria-label={`Prévia do efeito: ${preset?.label ?? ''}`} data-playing={clock.playing} data-time={Math.round(clock.time)} />
        {failed && <p role="alert">Não foi possível abrir a prévia neste computador.</p>}
        <div className="effect-transport" role="group" aria-label="Controles da prévia">
          <button type="button" disabled={!stage} onClick={() => { if (clock.playing) stage?.pause(); else stage?.play(); }}>
            <Icon name={clock.playing ? 'pause' : 'play'} /> {clock.playing ? 'Pausar' : 'Tocar'}
          </button>
          <button type="button" className="secondary" disabled={!stage} onClick={() => { stage?.step(-1); }}>Quadro anterior</button>
          <button type="button" className="secondary" disabled={!stage} onClick={() => { stage?.step(1); }}>Próximo quadro</button>
          <label>Velocidade
            <select value={rate} onChange={(event) => { setRate(Number(event.target.value)); }}>
              <option value={1}>Normal</option><option value={0.5}>Metade</option><option value={0.25}>Um quarto</option><option value={0.1}>Um décimo</option>
            </select>
          </label>
          <label><input type="checkbox" checked={loop} onChange={(event) => { setLoop(event.target.checked); }} /> Repetir</label>
          <label><input type="checkbox" checked={bright} onChange={(event) => { setBright(event.target.checked); }} /> Mapa claro</label>
        </div>
        <input type="range" className="effect-timeline" aria-label="Momento da animação" min={0} max={Math.ceil(clock.length)} step={1} value={Math.round(clock.time)} disabled={!stage}
          aria-valuetext={`${(clock.time / 1000).toFixed(2)} de ${(clock.length / 1000).toFixed(2)} segundos`}
          onChange={(event) => { stage?.pause(); stage?.seek(event.target.valueAsNumber); }} />
        <p className="hint">{(clock.time / 1000).toFixed(2)} s de {(clock.length / 1000).toFixed(2)} s.{rate === 1 ? '' : ' O som toca só na velocidade normal.'}</p>
        {volume === 0 && <p className="hint">Os efeitos estão sem som. <button type="button" className="link" onClick={() => { setMapEffects({ volume: 50 }); fxAudio.load(); }}>Ligar o som</button></p>}
      </section>
      <section className="effect-controls" aria-label="Ajustes do efeito">
        <p className="hint">Área de testes: nada aqui muda a mesa, e as alterações se perdem ao fechar. Salvar e ligar a magias vem na próxima etapa.</p>
        <label>Começar de
          <select value={presetId} onChange={(event) => {
            const next = EFFECT_PRESETS.find((each) => each.id === event.target.value);
            if (!next) return;
            setPresetId(next.id);
            setEffect(next.effect);
            setScene(next.scene);
          }}>
            {groups.map((group) => <optgroup key={group} label={group}>
              {EFFECT_PRESETS.filter((each) => each.group === group).map((each) => <option key={each.id} value={each.id}>{each.label}</option>)}
            </optgroup>)}
          </select>
        </label>
        <button type="button" className="secondary" disabled={!changed} onClick={() => { if (preset) { setEffect(preset.effect); setScene(preset.scene); } }}>Voltar ao modelo</button>
        <fieldset>
          <legend>Movimento</legend>
          <label>Testar em
            <select value={scene} onChange={(event) => { setScene(event.target.value as StageScene); }}>
              {(Object.keys(SCENE_LABEL) as StageScene[]).map((each) => <option key={each} value={each}>{SCENE_LABEL[each]}</option>)}
            </select>
          </label>
          <label>Como chega
            <select value={effect.motion} onChange={(event) => { change({ motion: event.target.value as MapEffect['motion'] }); }}>
              {EFFECT_MOTIONS.map((each) => <option key={each} value={each}>{MOTION_LABEL[each]}</option>)}
            </select>
          </label>
          {amount('speed', 'Rapidez', 0.5)}
          {amount('size', 'Tamanho', 0.5)}
        </fieldset>
        <fieldset>
          <legend>Aparência</legend>
          <label>Matéria
            <select value={effect.matter} onChange={(event) => { change({ matter: event.target.value as EffectMatter }); }}>
              {EFFECT_MATTERS.map((each) => <option key={each} value={each}>{MATTER_LABEL[each]}</option>)}
            </select>
          </label>
          <div className="effect-colors">
            {COLORS.map(([key, label]) => <label key={key}>{label}
              <input type="color" value={effect.colors[key]} onChange={(event) => { change({ colors: { ...effect.colors, [key]: event.target.value } }); }} />
            </label>)}
            <label>Fumaça
              <input type="color" value={effect.colors.smoke ?? '#888888'} onChange={(event) => { change({ colors: { ...effect.colors, smoke: event.target.value } }); }} />
            </label>
          </div>
          {amount('glow', 'Brilho')}
          {amount('particles', 'Quantidade de partículas')}
          {effect.colors.smoke !== null && amount('smoke', 'Quantidade de fumaça')}
          {!melee && amount('trail', 'Rastro')}
          {amount('weight', 'Peso do impacto')}
        </fieldset>
        <SoundFields title={melee ? 'Som do golpe no ar' : 'Som ao sair'} moments={melee ? ['swing', 'launch'] : ['launch', 'swing']} moment={melee ? 'swing' : 'launch'}
          value={effect.sounds.leave} onChange={(leave) => { change({ sounds: { ...effect.sounds, leave } }); }} />
        <SoundFields title={area ? 'Som da explosão' : 'Som do impacto'} moments={area ? ['area', 'hit'] : ['hit', 'area']} moment={area ? 'area' : 'hit'}
          value={effect.sounds.land} onChange={(land) => { change({ sounds: { ...effect.sounds, land } }); }} />
      </section>
    </div>
  </dialog>;
}

/** The entrance to the studio, among the GM's homebrew tools. */
export function EffectStudioButton() {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="secondary" onClick={() => { setOpen(true); }}><Icon name="sparkles" /> Estúdio de efeitos</button>
    {/* Out of the compendium panel, whose styles are made for a narrow column. */}
    {open && createPortal(<Studio onClose={() => { setOpen(false); }} />, document.body)}
  </>;
}
