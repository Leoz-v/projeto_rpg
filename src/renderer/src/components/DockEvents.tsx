import { confirmThen } from '../store/confirm';
import { useState } from 'react';
import { MIN_INITIATIVE, MAX_INITIATIVE, type Combat, type Combatant, type Intent, type IntentData } from '../../../shared/protocol';

type EventData = IntentData<'combat.add_event'>;
type Actions = { busy: boolean; send: (intent: Intent) => void };
const blank: EventData = { name: '', duration: 1, initiative: 20, hidden: false };

function recentEvents(key: string): EventData[] {
  try {
    const entries = JSON.parse(localStorage.getItem(key) ?? '[]') as EventData[];
    return entries.filter(e => typeof e.name === 'string' && (!e.image || /^[a-f0-9]{64}$/.test(e.image))).slice(0, 10);
  } catch { return []; }
}

export function EventForm({ campaign, busy, send }: Actions & { campaign: string }) {
  const key = 'vtt.combat-events.' + campaign;
  const [recent, setRecent] = useState(() => recentEvents(key));
  const [data, setData] = useState(blank);
  const [error, setError] = useState('');
  return <form className="dock-event" onSubmit={e => {
    e.preventDefault();
    const entry = { ...data, name: data.name.trim() };
    if (!entry.name) return;
    send({ kind: 'combat.add_event', data: entry });
    const next = [entry, ...recent.filter(item => item.name !== entry.name)].slice(0, 10);
    setRecent(next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* Session only. */ }
    setData(blank);
    setError('');
  }}>
    <h3>Evento</h3>
    {recent.length > 0 && <div className="event-presets">{recent.map(item =>
      <button key={item.name} type="button" className="secondary" onClick={() => { setData(item); }}>{item.name}</button>)}</div>}
    <input name="event" placeholder="Evento" aria-label="Evento" required maxLength={100} value={data.name}
      onChange={e => { setData({ ...data, name: e.target.value }); }} />
    <label>Iniciativa<input type="number" min={MIN_INITIATIVE} max={MAX_INITIATIVE} required value={Number.isNaN(data.initiative) ? '' : data.initiative}
      onChange={e => { setData({ ...data, initiative: e.target.valueAsNumber }); }} /></label>
    <label>Rodadas (0 = permanente)<input type="number" min={0} max={100} required value={Number.isNaN(data.duration) ? '' : data.duration}
      onChange={e => { setData({ ...data, duration: e.target.valueAsNumber }); }} /></label>
    <label><input type="checkbox" checked={data.hidden} onChange={e => { setData({ ...data, hidden: e.target.checked }); }} /> Somente mestre</label>
    <div className="event-presets">
      <button type="button" className="secondary" onClick={() => {
        void window.vtt.importAsset().then(result => {
          if (!result.ok) { setError(result.error.message); return; }
          const file = result.value;
          if (file) setData(old => ({ ...old, image: file.sha256 }));
        });
      }}>Imagem…</button>
      {data.image && <button type="button" title="Remover imagem" onClick={() => {
        const next = { ...data };
        delete next.image;
        setData(next);
      }}><img src={'vtt-asset://' + data.image} alt="" width="30" /></button>}
      <button type="submit" disabled={busy}>Adicionar</button>
    </div>
    {error && <span role="alert">{error}</span>}
  </form>;
}

export function EventPortrait({ entry, round, gm, manage, send, busy }: Actions & {
  entry: Combatant; round: number; gm: boolean; manage: () => void;
}) {
  const event = entry.event;
  if (!event) return null;
  const left = event.expires ? event.expires - round : null;
  return <div className={'portrait event-portrait' + (entry.hidden ? ' concealed' : '')}>
    <button type="button" className="link" title={event.name} onClick={() => { if (gm) manage(); }}>
      {event.image ? <img src={'vtt-asset://' + event.image} alt="" draggable={false} /> : <i className="fa-solid fa-globe" />}
      <span className="portrait-name">{event.name}</span>
    </button>
    <span className="initiative"><i className="fa-solid fa-dice-d20" /><b>{entry.initiative}</b></span>
    {left !== null && event.duration && <div className="life-bars"><span><b style={{ height: String(100 * left / event.duration) + '%' }} /></span></div>}
    <span className="life">{left ?? '∞'} <i className="fa-solid fa-hourglass" /></span>
    {gm && <div className="portrait-actions">
      <button type="button" title={entry.hidden ? 'Revelar evento' : 'Ocultar evento'} disabled={busy}
        onClick={() => { send({ kind: 'combat.flag', data: { tokenId: entry.tokenId, flag: 'hidden', value: !entry.hidden } }); }}>
        <i className="fa-solid fa-eye-slash" /></button>
      <button type="button" title={'Remover evento ' + event.name} disabled={busy}
        onClick={() => { send({ kind: 'combat.remove', data: { tokenId: entry.tokenId } }); }}><i className="fa-solid fa-xmark" /></button>
    </div>}
  </div>;
}

const settings = {
  autoBegin: 'Iniciar quando todos rolarem',
  autoDefeat: 'Marcar e recuperar NPCs conforme os PV',
  autoEnd: 'Encerrar ao derrotar todos os NPCs',
  hideFirst: 'Ocultar NPCs até o primeiro turno deles',
  shareParty: 'Mostrar atributos dos personagens ao grupo',
  shareInitiative: 'Mostrar iniciativa de NPCs aos jogadores',
};

export function CombatSettings({ combat, busy, send }: Actions & { combat: Combat }) {
  return <details className="dock-settings">
    <summary>Regras e automação</summary>
    {(Object.keys(settings) as (keyof typeof settings)[]).map(key => <label key={key}>{settings[key]}
      <input type="checkbox" disabled={busy} checked={!!combat.options?.[key]} onChange={e => {
        const checked = e.target.checked;
        const save = () => { send({ kind: 'combat.options', data: { [key]: checked } }); };
        if (key === 'autoEnd' && checked) confirmThen({ title: 'Encerrar o combate automaticamente?', detail: 'Ele termina quando todos os NPCs sem dono forem derrotados.', action: 'Ativar' }, save);
        else save();
      }} /></label>)}
  </details>;
}
