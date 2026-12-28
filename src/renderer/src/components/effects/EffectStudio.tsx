import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { TableView } from '../../../../shared/ipc';
import { EFFECT_MATTERS, EFFECT_MOTIONS, type EffectLayer, type EffectMatter, layerPieces, MAX_LAYER_PIECES, type MapEffect, type MapEffects } from '../../../../shared/map-effect';
import { EFFECT_PRESETS, isMelee, type StageScene } from '../../canvas/effect-presets';
import { EffectStage, type EffectStageHandle, type StageClock } from '../../canvas/EffectStage';
import { fxAudio } from '../../canvas/fx-sound';
import { LAYERED_PRESETS } from '../../canvas/layer-presets';
import { setMapEffects, useMapEffects } from '../../store/map-effects';
import { confirmAction } from '../../store/confirm';
import { sendIntent } from '../../store/table';
import { EffectUses } from './EffectUses';
import { ImportedSounds } from './ImportedSounds';
import { Icon } from '../Icon';
import { Slider, SoundFields } from './fields';
import { MATTER_LABEL, MOTION_LABEL, SCENE_LABEL } from './labels';
import { LayerEditor } from './LayerEditor';
import { LayerTimeline } from './LayerTimeline';
import '../../styles/effects.css';

type Amounts = 'size' | 'speed' | 'glow' | 'particles' | 'smoke' | 'trail' | 'weight';
const COLORS: readonly (readonly ['main' | 'core' | 'spark', string])[] = [['main', 'Principal'], ['core', 'Centro'], ['spark', 'Partículas']];
const first = EFFECT_PRESETS.find((preset) => preset.id === 'area-fire') ?? EFFECT_PRESETS[0];

const SAVED = 'saved:';
const PRESETS = [...EFFECT_PRESETS, ...LAYERED_PRESETS];
const NOTHING: MapEffects = { effects: {}, uses: [], sounds: {} };

function Studio({ view, onClose }: { view: TableView; onClose: () => void }) {
  const campaign = view.state.mapEffects ?? NOTHING;
  const [presetId, setPresetId] = useState(first?.id ?? '');
  /** The saved effect being edited, by id; by name while a new one comes back from the Host. */
  const [open, setOpen] = useState<{ id: string } | { name: string } | null>(null);
  const [name, setName] = useState(first?.label ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [effect, setEffect] = useState<MapEffect | undefined>(first?.effect);
  const [scene, setScene] = useState<StageScene>(first?.scene ?? 'token');
  const [clock, setClock] = useState<StageClock>({ time: 0, land: 0, length: 1, playing: false });
  const [rate, setRate] = useState(1);
  const [loop, setLoop] = useState(true);
  const [bright, setBright] = useState(false);
  const [view3d, setView3d] = useState(false);
  const [obstacle, setObstacle] = useState(false);
  const [picked, setPicked] = useState(0);
  const [failed, setFailed] = useState(false);
  const [stage, setStage] = useState<EffectStageHandle | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const lastTime = useRef(0);
  const restoredFor = useRef<EffectStageHandle | null>(null);
  const { volume } = useMapEffects();
  const title = useId();
  const preset = PRESETS.find((each) => each.id === presetId);
  const saved = Object.values(campaign.effects).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  const record = open && ('id' in open ? campaign.effects[open.id] : saved.find((each) => each.name === open.name));
  const start = record ?? (preset && { name: preset.label, scene: preset.scene, effect: preset.effect });
  const groups = useMemo(() => [...new Set(PRESETS.map((each) => each.group))], []);

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    fxAudio.load();
    return () => { element?.close(); };
  }, []);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let made: EffectStageHandle | undefined;
    let gone = false;
    const observer = new ResizeObserver(() => { made?.resize(element.clientWidth, element.clientHeight); });
    const createStage = view3d
      ? import('../../canvas3d/render/effectStage3d').then(({ EffectStage3d }) => EffectStage3d.create(element, setClock))
      : EffectStage.create(element, setClock);
    void createStage.then((created) => {
      if (gone) { created.destroy(); return; }
      made = created;
      created.resize(element.clientWidth, element.clientHeight);
      observer.observe(element);
      setFailed(false);
      setStage(created);
    }, () => { if (!gone) setFailed(true); });
    return () => {
      gone = true;
      observer.disconnect();
      made?.destroy();
      setStage(null);
    };
  }, [view3d]);

  useEffect(() => { lastTime.current = clock.time; }, [clock.time]);
  useEffect(() => { if (volume > 0) fxAudio.loadImported(Object.keys(campaign.sounds)); }, [campaign.sounds, volume]);
  useEffect(() => {
    if (!stage || !effect) return;
    const fresh = restoredFor.current !== stage;
    stage.show(effect, scene);
    if (fresh) {
      restoredFor.current = stage;
      if (lastTime.current > 0) stage.seek(lastTime.current);
    }
  }, [stage, effect, scene]);
  useEffect(() => { stage?.setBright(bright); }, [stage, bright]);
  useEffect(() => { stage?.setPace(rate, loop); }, [stage, rate, loop]);
  useEffect(() => { stage?.setObstacle?.(obstacle); }, [stage, obstacle]);

  if (!effect) return null;
  const change = (part: Partial<MapEffect>) => { setEffect({ ...effect, ...part }); };
  const advanced = effect.advanced ?? { main: true, layers: [] };
  const changeLayers = (layers: EffectLayer[]) => { change({ advanced: { ...advanced, layers } }); };
  const setMode = async (mode: string) => {
    if (mode === 'advanced') { change({ advanced: { main: true, layers: [] } }); return; }
    if (advanced.layers.length > 0 && !await confirmAction({ title: 'Voltar ao modo simples?', detail: 'As camadas deste efeito serão removidas.', action: 'Remover camadas', danger: true })) return;
    const simple = { ...effect };
    delete simple.advanced;
    setEffect(simple);
  };
  const heavy = layerPieces(advanced.layers) > MAX_LAYER_PIECES;
  const amount = (key: Amounts, label: string, min = 0) => <Slider label={label} value={effect[key]} min={min} onChange={(value) => { change({ [key]: value }); }} />;
  const area = scene !== 'token';
  const melee = !area && isMelee(effect);
  const changed = JSON.stringify(effect) !== JSON.stringify(start?.effect) || (record ? name !== record.name || scene !== record.scene : false);

  const show = (next: { name: string; scene: StageScene; effect: MapEffect }) => { setName(next.name); setScene(next.scene); setEffect(next.effect); setPicked(0); setError(null); };
  const mayLeave = async (): Promise<boolean> => !changed || confirmAction({ title: 'Descartar as mudanças do efeito?', detail: 'O que não foi salvo se perde.', action: 'Descartar', danger: true });
  const leave = () => { void mayLeave().then((ok) => { if (ok) onClose(); }); };
  const pick = async (value: string) => {
    if (!await mayLeave()) return;
    const next = value.startsWith(SAVED) ? campaign.effects[value.slice(SAVED.length)] : undefined;
    if (next) { setOpen({ id: next.id }); show(next); return; }
    const model = PRESETS.find((each) => each.id === value);
    if (!model) return;
    setOpen(null);
    setPresetId(model.id);
    show({ name: model.label, scene: model.scene, effect: model.effect });
  };
  const run = async (work: () => Promise<string | null>): Promise<boolean> => {
    setBusy(true);
    setError(null);
    const problem = await work().catch(() => 'Não foi possível falar com a mesa.');
    setBusy(false);
    setError(problem);
    return problem === null;
  };
  const data = { name: name.trim(), scene, effect };
  const create = async () => { if (await run(() => sendIntent({ kind: 'map_effect.create', data }))) { setName(data.name); setOpen({ name: data.name }); } };
  const update = async () => {
    if (record && await run(() => sendIntent({ kind: 'map_effect.update', data: { ...data, id: record.id, expectedRevision: record.revision } }))) { setName(data.name); setOpen({ id: record.id }); }
  };
  const remove = async () => {
    if (!record) return;
    const uses = campaign.uses.filter((use) => use.effectId === record.id).length;
    if (!await confirmAction({ title: `Excluir o efeito ${record.name}?`, ...(uses ? { detail: 'As magias e armas ligadas a ele voltam ao efeito automático.' } : {}), action: 'Excluir', danger: true })) return;
    if (await run(() => sendIntent({ kind: 'map_effect.remove', data: { id: record.id, expectedRevision: record.revision } }))) setOpen(null);
  };

  return <dialog ref={dialog} className="effect-studio" aria-labelledby={title} onCancel={(event) => { event.preventDefault(); leave(); }}>
    <header>
      <h2 id={title}><Icon name="sparkles" /> Estúdio de efeitos</h2>
      <button type="button" className="secondary" onClick={leave}><Icon name="xmark" /> Fechar</button>
    </header>
    <div className="effect-studio-body">
      <section className="effect-preview" aria-label="Prévia">
        <div ref={host} className="effect-stage" role="img" aria-label={`Prévia do efeito: ${start?.name ?? ''}`} data-playing={clock.playing} data-time={Math.round(clock.time)} data-view={view3d ? '3d' : '2d'} />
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
          <label><input type="checkbox" checked={view3d} onChange={(event) => { setFailed(false); setView3d(event.target.checked); }} /> Visão 3D</label>
          {view3d && <label><input type="checkbox" checked={obstacle} onChange={(event) => { setObstacle(event.target.checked); }} /> Parede</label>}
        </div>
        <input type="range" className="effect-timeline" aria-label="Momento da animação" min={0} max={Math.ceil(clock.length)} step={1} value={Math.round(clock.time)} disabled={!stage}
          aria-valuetext={`${(clock.time / 1000).toFixed(2)} de ${(clock.length / 1000).toFixed(2)} segundos`}
          onChange={(event) => { stage?.pause(); stage?.seek(event.target.valueAsNumber); }} />
        <p className="hint">{(clock.time / 1000).toFixed(2)} s de {(clock.length / 1000).toFixed(2)} s.{rate === 1 ? '' : ' O som toca só na velocidade normal.'}{view3d ? ' Arraste na prévia para girar a câmera 3D.' : ''}</p>
        {effect.advanced && <LayerTimeline layers={effect.advanced.layers} clock={clock} speed={effect.speed} selected={picked} onSelect={setPicked}
          onDelay={(index, delay) => { changeLayers(advanced.layers.map((layer, i) => (i === index ? { ...layer, delay } : layer))); }} />}
        {volume === 0 && <p className="hint">Os efeitos estão sem som. <button type="button" className="link" onClick={() => { setMapEffects({ volume: 50 }); fxAudio.load(); }}>Ligar o som</button></p>}
      </section>
      <section className="effect-controls" aria-label="Ajustes do efeito">
        <label>Começar de
          <select value={record ? SAVED + record.id : presetId} disabled={busy} onChange={(event) => { void pick(event.target.value); }}>
            {saved.length > 0 && <optgroup label="Da campanha">
              {saved.map((each) => <option key={each.id} value={SAVED + each.id}>{each.name}</option>)}
            </optgroup>}
            {groups.map((group) => <optgroup key={group} label={group}>
              {PRESETS.filter((each) => each.group === group).map((each) => <option key={each.id} value={each.id}>{each.label}</option>)}
            </optgroup>)}
          </select>
        </label>
        <label>Nome do efeito
          <input type="text" value={name} maxLength={60} onChange={(event) => { setName(event.target.value); }} />
        </label>
        <div className="effect-save">
          {record && <button type="button" disabled={busy || !changed || !data.name || heavy} onClick={() => { void update(); }}>Salvar</button>}
          <button type="button" className={record ? 'secondary' : undefined} disabled={busy || !data.name || heavy} onClick={() => { void create(); }}>{record ? 'Salvar como novo' : 'Salvar na campanha'}</button>
          <button type="button" className="secondary" disabled={!changed} onClick={() => { if (start) show(start); }}>{record ? 'Desfazer mudanças' : 'Voltar ao modelo'}</button>
          {record && <button type="button" className="secondary danger" disabled={busy} onClick={() => { void remove(); }}>Excluir</button>}
        </div>
        {heavy && <p role="alert" className="error">As camadas somam {layerPieces(advanced.layers)} peças; o máximo é {MAX_LAYER_PIECES}. Diminua a quantidade de alguma.</p>}
        {error && <p role="alert" className="error">{error}</p>}
        <EffectUses campaign={campaign} record={record ?? undefined} onSend={run} />
        <label>Modo
          <select value={effect.advanced ? 'advanced' : 'simple'} onChange={(event) => { void setMode(event.target.value); }}>
            <option value="simple">Simples</option><option value="advanced">Avançado, com camadas</option>
          </select>
        </label>
        {effect.advanced && <LayerEditor layers={advanced.layers} main={advanced.main} selected={picked} color={effect.colors.main} matter={effect.matter} area={area} sounds={campaign.sounds}
          onSelect={setPicked} onMain={(main) => { change({ advanced: { ...advanced, main } }); }} onChange={changeLayers} />}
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
          imported={campaign.sounds} value={effect.sounds.leave} onChange={(leave) => { change({ sounds: { ...effect.sounds, leave } }); }} />
        <SoundFields title={area ? 'Som da explosão' : 'Som do impacto'} moments={area ? ['area', 'hit'] : ['hit', 'area']} moment={area ? 'area' : 'hit'}
          imported={campaign.sounds} value={effect.sounds.land} onChange={(land) => { change({ sounds: { ...effect.sounds, land } }); }} />
        <ImportedSounds sounds={campaign.sounds} onSend={run} onError={setError} busy={busy} />
      </section>
    </div>
  </dialog>;
}

/** The entrance to the studio, among the GM's homebrew tools. */
export function EffectStudioButton({ view }: { view: TableView }) {
  const [open, setOpen] = useState(false);
  if (view.info.role !== 'gm') return null;
  return <>
    <button type="button" className="secondary" onClick={() => { setOpen(true); }}><Icon name="sparkles" /> Estúdio de efeitos</button>
    {/* Out of the compendium panel, whose styles are made for a narrow column. */}
    {open && createPortal(<Studio view={view} onClose={() => { setOpen(false); }} />, document.body)}
  </>;
}
