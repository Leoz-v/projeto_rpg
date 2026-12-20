import { useState } from 'react';
import type { DiceStyle } from '../../../shared/protocol';
import { MAX_NATIVE_DESIGNS, NATIVE_DESIGN_KINDS, type NativeDiceLibrary, type NativeDesignKind, type NativeDieDesign } from '../dice/native/design-library';
import { nativeAppearance } from '../dice/native/native-appearance';
import { NativeFaceEditor } from './NativeFaceEditor';
import { NativeModelEditor } from './NativeModelEditor';
import { coatings, defaultFinish, motions, patterns, type DiceMedia, type DieFinish } from '../dice/native/media';

const materials = { plastic: 'Plástico', metal: 'Metal', wood: 'Madeira', glass: 'Vidro', stone: 'Pedra' } as const;
type Draft = Omit<NativeDieDesign, 'id'> & { id?: string };
const initial = (): Draft => ({ name: '', dieType: 'd20', style: {
  diceColor: '#344a70', labelColor: '#ffffff', outlineColor: '#0d1828', edgeColor: '#26344d', material: 'plastic', texture: 'none',
} });

export function NativeDiceDesignPanel({ library, media }: { library: NativeDiceLibrary; media: DiceMedia }) {
  const [designs, setDesigns] = useState(() => library.list());
  const [draft, setDraft] = useState<Draft>(initial);
  const [removing, setRemoving] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(false);
  function changeStyle(style: Partial<DiceStyle>) {
    setDraft(current => ({ ...current, style: { ...current.style, ...style } }));
  }
  function refresh() { setDesigns(library.list()); }
  function run(action: () => void, message: string) {
    try { action(); refresh(); setStatus(message); }
    catch (error) { setStatus(error instanceof Error ? error.message : 'Não foi possível salvar o visual.'); }
  }
  function edit(design: NativeDieDesign) {
    setDraft({ ...design, style: { ...design.style } });
    setRemoving(null);
    setStatus('');
  }
  const finish = draft.finish ?? defaultFinish;
  const pattern = draft.style.texture && draft.style.texture !== 'none' ? draft.style.texture : finish.pattern;
  function changeFinish(patch: Partial<DieFinish>) {
    setDraft(current => {
      const next = { ...defaultFinish, ...current.finish, ...patch };
      const style = { ...current.style };
      if (patch.pattern) {
        // Retain the original VTT material recipes for the three native textures.
        const id = patch.pattern;
        style.texture = id === 'marble' || id === 'paper' || id === 'cloudy' ? id : 'none';
        if (style.texture !== 'none') next.pattern = 'auto';
      }
      const plain = !next.spectrum && next.coating === 'base' && next.pattern === 'auto' && next.motion === 'still';
      return { ...current, style, finish: plain ? undefined : next };
    });
  }
  const appearance = { ...nativeAppearance(draft.style), media, model: draft.model, finish: draft.finish };

  return <section className="vtt-dsn-shared" aria-label="Dados personalizados">
    <p className="hint">Visuais locais: não mudam os resultados nem são enviados aos outros jogadores. Estilos da mesa têm prioridade.</p>
    {designs.length === 0 && <p>Nenhum design local salvo.</p>}
    <ul inert={loading}>{designs.map(design => <li key={design.id}>
      <strong>{design.name}</strong>{' '}{design.dieType}{' '}
      <button type="button" onClick={() => { edit(design); }}>Editar {design.name}</button>{' '}
      {library.equipped(design.dieType) === design.id
        ? <button type="button" onClick={() => { run(() => { library.equip(design.dieType, null); }, 'Visual desequipado.'); }}>Desequipar {design.name}</button>
        : <button type="button" onClick={() => { run(() => { library.equip(design.dieType, design.id); }, 'Visual equipado.'); }}>Equipar {design.name}</button>}{' '}
      {removing === design.id ? <>
        <button type="button" onClick={() => { run(() => { library.remove(design.id); if (draft.id === design.id) setDraft(initial()); setRemoving(null); }, 'Visual removido.'); }}>Confirmar remoção</button>{' '}
        <button type="button" onClick={() => { setRemoving(null); }}>Cancelar remoção</button>
      </> : <button type="button" onClick={() => { setRemoving(design.id); }}>Remover {design.name}</button>}
    </li>)}</ul>
    <form onSubmit={event => {
      event.preventDefault();
      if (loading) return;
      run(() => { const saved = library.save(draft); edit(saved); }, 'Visual salvo.');
    }}>
      <fieldset disabled={loading} className="vtt-design-editor">
        <legend>{draft.id ? 'Editar design' : 'Criar design'}</legend>
        <label>Nome do design <input required maxLength={40} value={draft.name}
          onChange={event => { const name = event.currentTarget.value; setDraft(current => ({ ...current, name })); }} /></label>{' '}
        <label>Formato <select disabled={draft.id !== undefined} value={draft.dieType} onChange={event => {
          const kind = NATIVE_DESIGN_KINDS.find(option => option === event.currentTarget.value);
          if (kind) setDraft(current => ({ ...current, dieType: kind, faces: undefined, model: undefined, rules: undefined }));
        }}>{NATIVE_DESIGN_KINDS.map(kind => <option key={kind}>{kind}</option>)}</select></label>{' '}
        <label>Cor do dado <input type="color" value={draft.style.diceColor ?? '#344a70'} onChange={event => { changeStyle({ diceColor: event.currentTarget.value }); }} /></label>{' '}
        <label>Cor dos números <input type="color" value={draft.style.labelColor ?? '#ffffff'} onChange={event => { changeStyle({ labelColor: event.currentTarget.value }); }} /></label>{' '}
        <label>Contorno <input type="checkbox" checked={draft.style.outlineColor !== ''} onChange={event => { changeStyle({ outlineColor: event.currentTarget.checked ? '#0d1828' : '' }); }} /></label>{' '}
        <label>Cor do contorno <input type="color" disabled={draft.style.outlineColor === ''} value={draft.style.outlineColor || '#0d1828'} onChange={event => { changeStyle({ outlineColor: event.currentTarget.value }); }} /></label>{' '}
        <label>Arestas <input type="checkbox" checked={draft.style.edgeColor !== ''} onChange={event => { changeStyle({ edgeColor: event.currentTarget.checked ? '#26344d' : '' }); }} /></label>{' '}
        <label>Cor das arestas <input type="color" disabled={draft.style.edgeColor === ''} value={draft.style.edgeColor || '#26344d'} onChange={event => { changeStyle({ edgeColor: event.currentTarget.value }); }} /></label>{' '}
        <div className="vtt-dice-playback-fields vtt-design-surface">
        <label>Material <select value={draft.style.material ?? 'plastic'} onChange={event => {
          const material = (Object.keys(materials) as (keyof typeof materials)[]).find(option => option === event.currentTarget.value);
          if (material) changeStyle({ material });
        }}>{Object.entries(materials).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        <label>Revestimento <select value={finish.coating} onChange={event => {
          changeFinish({ coating: event.currentTarget.value as DieFinish['coating'] });
        }}>{Object.entries(coatings).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        <label>Textura <select value={pattern} onChange={event => {
          changeFinish({ pattern: event.currentTarget.value as DieFinish['pattern'] });
        }}>{Object.entries(patterns).map(([id, label]) => <option key={id} value={id}>{id === 'auto' ? 'Padrão da aparência' : label}</option>)}</select></label>
        <label>Animação <select value={finish.motion} onChange={event => {
          changeFinish({ motion: event.currentTarget.value as DieFinish['motion'] });
        }}>{Object.entries(motions).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        {finish.motion !== 'still' && <label className="vtt-motion-speed">Velocidade da textura · {finish.speed.toLocaleString('pt-BR')}×
          <input type="range" min="0.25" max="3" step="0.25" value={finish.speed}
            onChange={event => { changeFinish({ speed: event.currentTarget.valueAsNumber }); }} />
        </label>}
        </div>
        {finish.motion !== 'still' && (!media.animateTextures || media.quality === 'economy' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) &&
          <p className="hint">A animação está pausada pelas preferências de aparência ou de movimento reduzido.</p>}
        <label><input type="checkbox" checked={finish.spectrum} onChange={event => {
          changeFinish({ spectrum: event.currentTarget.checked });
        }} /> Faces Spectrum</label>
        <NativeModelEditor key={'model-' + (draft.id ?? draft.dieType)} kind={draft.dieType} model={draft.model}
          setLoading={setLoading} onChange={model => { setDraft(current => ({ ...current, model })); }} />
        <NativeFaceEditor key={draft.id ?? draft.dieType} kind={draft.dieType} name={draft.name}
          appearance={appearance} faces={draft.faces} setLoading={setLoading}
          rules={draft.rules ?? []} setRules={rules => { setDraft(current => ({ ...current, rules: rules.length ? rules : undefined })); }}
          onChange={faces => { setDraft(current => ({ ...current, faces })); }} />
        <button type="submit" disabled={!draft.id && designs.length >= MAX_NATIVE_DESIGNS}>Salvar design</button>{' '}
        <button type="button" onClick={() => { setDraft(initial()); setStatus(''); }}>Novo design</button>
      </fieldset>
    </form>
    {status && <p role="status">{status}</p>}
  </section>;
}
