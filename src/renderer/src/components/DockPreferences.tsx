import { useSyncExternalStore } from 'react';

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
const fieldGroups = {
  layout: ['fit', 'compact'],
  portraits: ['actor', 'disposition', 'damage'],
  resources: [],
  information: ['counters', 'initiative', 'effects', 'names', 'hideDead', 'details', 'showAc', 'showSpeed', 'showPools'],
} as const satisfies Record<DockPreferenceSection, readonly (keyof typeof toggles)[]>;

export function DockPreferenceFields({ prefs, update, section }: ReturnType<typeof useDockPreferences> & { section: DockPreferenceSection }) {
  return <>
    {section === 'layout' && <>
    <label>Posição<select value={prefs.position} onChange={e => { update({ position: e.target.value }); }}>
      <option value="top">Topo</option><option value="bottom">Base</option>
      <option value="left">Esquerda</option><option value="right">Direita</option>
      <option value="float">Flutuante horizontal</option><option value="column">Flutuante vertical</option>
    </select></label>
    <label>Alinhamento<select value={prefs.alignment} onChange={e => { update({ alignment: e.target.value }); }}>
      <option value="start">Início</option><option value="center">Centro</option><option value="end">Fim</option>
    </select></label>
    <label>Ordem<select value={prefs.order} onChange={e => { update({ order: e.target.value }); }}>
      <option value="center">Centralizar a vez</option><option value="first">Vez no início</option><option value="fixed">Iniciativa fixa</option>
    </select></label>
    <label>Tamanho<select aria-label="Tamanho" value={prefs.size} onChange={e => { update({ size: Number(e.target.value) }); }}>
      <option value={sizes[0]}>Pequeno (100%)</option>
      <option value={sizes[1]}>Médio (150%)</option>
      <option value={sizes[2]}>Grande (200%)</option>
    </select></label>
    {([['aspect', 'Proporção', 1, 2, 0.1], ['radius', 'Arredondamento', 0, 50, 1]] as const)
      .map(([field, title, min, max, step]) => <label key={field}>{title}
        <input type="range" min={min} max={max} step={step} value={prefs[field]} onChange={e => { update({ [field]: e.target.valueAsNumber }); }} />
        {prefs[field]}</label>)}
    </>}
    {section === 'resources' && <>
    <label>PV<select value={prefs.resources} onChange={e => { update({ resources: e.target.value }); }}>
      <option value="both">Barras e valores</option><option value="bar">Barras</option><option value="text">Valores</option><option value="off">Ocultar</option>
    </select></label>
    <label>Barras<select value={prefs.bars} onChange={e => { update({ bars: e.target.value }); }}>
      <option value="left">Esquerda</option><option value="right">Direita</option>
    </select></label>
    <label>PV<input type="color" value={prefs.color} onChange={e => { update({ color: e.target.value }); }} /></label>
    <label>PV temporários<input type="color" value={prefs.secondary} onChange={e => { update({ secondary: e.target.value }); }} /></label>
    <label>Recurso secundário<input placeholder="PV temporários" title="Nome ou ID da ficha. Use * para o primeiro recurso." value={prefs.resource} onChange={e => { update({ resource: e.target.value }); }} /></label>
    <label>Máximo da barra<input placeholder="Automático" title="Número positivo, PV ou nome de outro recurso da ficha" value={prefs.maxResource} onChange={e => { update({ maxResource: e.target.value }); }} /></label>
    <label>Colorir retrato pelo recurso secundário<input type="checkbox" checked={prefs.shadePool} onChange={e => { update({ shadePool: e.target.checked }); }} /></label>
    <label>Dano<input type="color" value={prefs.damageColor} onChange={e => { update({ damageColor: e.target.value }); }} /></label>
    </>}
    {section === 'portraits' && <>
    {(['background', 'border', 'initiativeImage'] as const).map(field => <div key={field} className="event-presets">
      <button type="button" className="secondary" onClick={() => {
        void window.vtt.importAsset().then(result => {
          if (result.ok && result.value) update({ [field]: result.value.sha256 });
        });
      }}>{field === 'background' ? 'Fundo do retrato…' : field === 'border' ? 'Ornamento…' : 'Ícone de iniciativa…'}</button>
      {prefs[field] && <button type="button" onClick={() => { update({ [field]: '' }); }}>Remover</button>}
    </div>)}
    </>}
    {fieldGroups[section].map(field => <label key={field}>{toggles[field]}
      <input type="checkbox" checked={prefs[field]} onChange={e => { update({ [field]: e.target.checked }); }} /></label>)}
  </>;
}

export function DockPreferences(preferences: ReturnType<typeof useDockPreferences>) {
  return <details className="dock-settings">
    <summary>Aparência do carrossel</summary>
    {(['layout', 'resources', 'portraits', 'information'] as const).map(section =>
      <DockPreferenceFields key={section} section={section} {...preferences} />)}
    <button type="button" className="secondary" onClick={() => { preferences.update(defaultDockPreferences); }}>Restaurar padrão</button>
  </details>;
}
