import { useState, useSyncExternalStore } from 'react';

const sizes = [70, 105, 140] as const;

export const defaultDockPreferences = {
  showAc: true, showSpeed: true, showPools: true, maxResource: '', shadePool: false, initiativeImage: '',
  x: 50, y: 18, alignment: 'center', counters: true, damageColor: '#e62121', background: '', border: '', details: true, resource: '', position: 'top', order: 'center', size: sizes[0] as number, aspect: 1.5, radius: 0,
  bars: 'left', resources: 'both', color: '#41aa7d', secondary: '#ffcd00',
  fit: true, initiative: true, effects: true, names: false, hideDead: false,
  compact: false, actor: true, damage: false, disposition: true,
};
type Preferences = typeof defaultDockPreferences;
const key = 'vtt.combat-dock.v1';

function read(): Preferences {
  const settings = { ...defaultDockPreferences };
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, unknown>;
    for (const [field, value] of Object.entries(defaultDockPreferences)) {
      if (typeof saved[field] === typeof value) Object.assign(settings, { [field]: saved[field] });
    }
  } catch { /* Use defaults if storage is unavailable. */ }
  // Map previously saved slider values to the nearest supported preset.
  settings.size = sizes.reduce((nearest, size) =>
    Math.abs(size - settings.size) < Math.abs(nearest - settings.size) ? size : nearest);
  return settings;
}

let current = read();
const listeners = new Set<() => void>();
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
function snapshot(): Preferences { return current; }
function update(changes: Partial<Preferences>): void {
  current = { ...current, ...changes };
  try { localStorage.setItem(key, JSON.stringify(current)); } catch { /* Session only. */ }
  for (const listener of listeners) listener();
}

export function useDockPreferences() {
  return { prefs: useSyncExternalStore(subscribe, snapshot), update };
}

const toggles = {
  counters: 'Ação, bônus e reação', fit: 'Ajustar ao espaço', initiative: 'Iniciativa', effects: 'Efeitos', names: 'Nomes',
  hideDead: 'Ocultar derrotados', compact: 'Menos botões', actor: 'Preferir retrato da ficha',
  details: 'Atributos no cartão', showAc: 'Classe de Armadura', showSpeed: 'Deslocamento', showPools: 'Recursos da ficha', damage: 'Destacar dano', disposition: 'Cores de vínculo',
} as const;

export type DockPreferenceSection = 'layout' | 'portraits' | 'resources' | 'information';
const artwork = {
  background: 'Fundo do retrato',
  border: 'Ornamento',
  initiativeImage: 'Ícone de iniciativa',
};

export function DockPreferenceFields({ prefs, update, section }: ReturnType<typeof useDockPreferences> & { section: DockPreferenceSection }) {
  const [error, setError] = useState('');
  const floating = prefs.position === 'float' || prefs.position === 'column';

  function toggle(field: keyof typeof toggles, disabled = false) {
    return <label className="carousel-toggle">
      <input type="checkbox" checked={prefs[field]} disabled={disabled}
        onChange={event => { update({ [field]: event.currentTarget.checked }); }} />
      {toggles[field]}
    </label>;
  }

  function slider(field: 'x' | 'y' | 'aspect' | 'radius', label: string, min: number, max: number, step = 1) {
    return <label>
      <span>{label} <output>{field === 'aspect' ? prefs.aspect.toFixed(1) : String(Math.round(prefs[field])) + '%'}</output></span>
      <input type="range" aria-label={label} min={min} max={max} step={step} value={prefs[field]}
        onChange={event => { update({ [field]: event.currentTarget.valueAsNumber }); }} />
    </label>;
  }

  async function selectImage(field: keyof typeof artwork) {
    setError('');
    const result = await window.vtt.importAsset();
    if (!result.ok) { setError(result.error.message); return; }
    if (result.value) update({ [field]: result.value.sha256 });
  }

  if (section === 'layout') return <>
    <fieldset className="window-settings-group">
      <legend>Posição e ordem</legend>
      <div className="vtt-settings-fields">
        <label>Posição<select value={prefs.position} onChange={e => { update({ position: e.target.value }); }}>
          <option value="top">Topo</option><option value="bottom">Base</option>
          <option value="left">Esquerda</option><option value="right">Direita</option>
          <option value="float">Flutuante horizontal</option><option value="column">Flutuante vertical</option>
        </select></label>
        <label>Ordem<select value={prefs.order} onChange={e => { update({ order: e.target.value }); }}>
          <option value="center">Centralizar a vez</option><option value="first">Vez no início</option><option value="fixed">Iniciativa fixa</option>
        </select></label>
        {floating ? <>
          {slider('x', 'Posição horizontal', 0, 100)}
          {slider('y', 'Posição vertical', 0, 100)}
        </> : <label>Alinhamento<select value={prefs.alignment} onChange={e => { update({ alignment: e.target.value }); }}>
          <option value="start">Início</option><option value="center">Centro</option><option value="end">Fim</option>
        </select></label>}
      </div>
    </fieldset>
    <fieldset className="window-settings-group">
      <legend>Dimensões dos retratos</legend>
      <div className="vtt-settings-fields">
        <label>Tamanho<select aria-label="Tamanho" value={prefs.size} onChange={e => { update({ size: Number(e.target.value) }); }}>
          <option value={sizes[0]}>Pequeno (100%)</option>
          <option value={sizes[1]}>Médio (150%)</option>
          <option value={sizes[2]}>Grande (200%)</option>
        </select></label>
        {toggle('fit')}
        {slider('aspect', 'Proporção', 1, 2, 0.1)}
        {slider('radius', 'Arredondamento', 0, 50)}
      </div>
    </fieldset>
  </>;

  if (section === 'portraits') return <>
    <fieldset className="window-settings-group">
      <legend>Personagens e tokens</legend>
      <div className="vtt-settings-fields">{toggle('actor')}{toggle('disposition')}</div>
    </fieldset>
    <fieldset className="window-settings-group">
      <legend>Imagens personalizadas</legend>
      {(['background', 'border', 'initiativeImage'] as const).map(field => (
        <div key={field} className="carousel-artwork">
          {prefs[field] ? <img src={'vtt-asset://' + prefs[field]} alt={artwork[field]} /> : <span>Padrão</span>}
          <button type="button" className="secondary" onClick={() => { void selectImage(field); }}>{artwork[field]}…</button>
          {prefs[field] && <button type="button" className="link" aria-label={'Remover ' + artwork[field]}
            onClick={() => { update({ [field]: '' }); }}>Remover</button>}
        </div>
      ))}
      {error && <p role="alert" className="error">{error}</p>}
    </fieldset>
  </>;

  if (section === 'resources') return <>
    <fieldset className="window-settings-group">
      <legend>Pontos de vida</legend>
      <div className="vtt-settings-fields">
        <label>PV<select value={prefs.resources} onChange={e => { update({ resources: e.target.value }); }}>
          <option value="both">Barras e valores</option><option value="bar">Barras</option>
          <option value="text">Valores</option><option value="off">Ocultar</option>
        </select></label>
        <label>Barras<select value={prefs.bars} disabled={prefs.resources === 'text' || prefs.resources === 'off'}
          onChange={e => { update({ bars: e.target.value }); }}>
          <option value="left">Esquerda</option><option value="right">Direita</option>
        </select></label>
        <label className="carousel-color">Cor dos PV<input type="color" value={prefs.color} onChange={e => { update({ color: e.target.value }); }} /></label>
        <label className="carousel-color">Cor do recurso secundário<input type="color" value={prefs.secondary} onChange={e => { update({ secondary: e.target.value }); }} /></label>
      </div>
    </fieldset>
    <fieldset className="window-settings-group">
      <legend>Segunda barra</legend>
      <div className="vtt-settings-fields">
        <label>Recurso secundário<input placeholder="PV temporários" value={prefs.resource} onChange={e => { update({ resource: e.target.value }); }} /></label>
        <label>Máximo da barra<input placeholder="Automático" value={prefs.maxResource} onChange={e => { update({ maxResource: e.target.value }); }} /></label>
      </div>
      <p className="hint">Use o nome ou ID de um recurso da ficha ou * para o primeiro disponível. O máximo aceita um número positivo, PV ou outro recurso.</p>
    </fieldset>
    <fieldset className="window-settings-group">
      <legend>Dano no retrato</legend>
      <div className="vtt-settings-fields">
        {toggle('damage')}
        <label className="carousel-color">Cor do dano<input type="color" value={prefs.damageColor} onChange={e => { update({ damageColor: e.target.value }); }} /></label>
        <label className="carousel-toggle"><input type="checkbox" disabled={!prefs.damage} checked={prefs.shadePool}
          onChange={e => { update({ shadePool: e.target.checked }); }} />Colorir retrato pelo recurso secundário</label>
      </div>
    </fieldset>
  </>;

  return <>
    <fieldset className="window-settings-group">
      <legend>Faixa de turnos</legend>
      <div className="vtt-settings-fields">
        {toggle('initiative')}{toggle('names')}{toggle('effects')}{toggle('counters')}{toggle('hideDead')}{toggle('compact')}
      </div>
    </fieldset>
    <fieldset className="window-settings-group">
      <legend>Ao passar o mouse</legend>
      <div className="vtt-settings-fields">
        {toggle('details')}{toggle('showAc', !prefs.details)}{toggle('showSpeed', !prefs.details)}{toggle('showPools', !prefs.details)}
      </div>
    </fieldset>
  </>;
}
