import { useContext, useState, useSyncExternalStore } from 'react';
import type { TableView } from '../../../shared/ipc';
import { MAX_COMBATANTS, MAX_INITIATIVE, MIN_INITIATIVE, type Intent, type IntentData, type Combatant } from '../../../shared/protocol';
import { confirmThen } from '../store/confirm';
import { DiceChatRevealContext } from '../dice/chat-reveal-context';
import { initiativeRoster } from '../dice/chat-reveal';
import { CombatSettings, EventForm } from './DockEvents';
import { type useEncounterAction } from './EncounterManagement';
import { SecondaryActorPortrait } from '../tidy/quadrone/sheets/SecondaryActorPortrait';
import type { TidyEncounterMember } from '../tidy';

type Action = ReturnType<typeof useEncounterAction>;
type EventData = IntentData<'combat.add_event'>;
type DraftEvent = EventData & { key: number };
const noMask = () => null;
const noSubscription = () => () => {};
const toggled = (values: ReadonlySet<string>, id: string, value: boolean) => {
  const next = new Set(values);
  if (value) next.add(id); else next.delete(id);
  return next;
};

function InitiativeField({ entry, name, action }: { entry: Combatant; name: string; action: Action }) {
  const value = entry.pendingRoll ? '' : String(entry.initiative ?? '');
  const [saved, setSaved] = useState(value);
  const [draft, setDraft] = useState(value);
  if (saved !== value) { setSaved(value); setDraft(value); }
  const commit = () => {
    if (draft === value) return;
    const numeric = Number(draft);
    if (!draft.trim() || !Number.isInteger(numeric) || numeric < MIN_INITIATIVE || numeric > MAX_INITIATIVE) {
      setDraft(value); return;
    }
    void action.run({ kind: 'combat.set_initiative', data: { tokenId: entry.tokenId, initiative: numeric } }).then(ok => { if (!ok) setDraft(value); });
  };
  return <input className="initiative-input" type="number" min={MIN_INITIATIVE} max={MAX_INITIATIVE}
    aria-label={'Iniciativa de ' + name} placeholder="—" value={draft} disabled={action.busy || !!entry.follows}
    onChange={e => { setDraft(e.target.value); }} onBlur={commit}
    onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />;
}

/** Native Quadrone combat table. The combat carousel remains on the map. */
export function EncounterCombatPanel({ view, mapId, candidateTokenIds, members, action, onOpenMember, onPlaceMembers }: {
  view: TableView; mapId: string; candidateTokenIds?: readonly string[] | undefined;
  members: readonly TidyEncounterMember[]; action: Action;
  onOpenMember: (id: string) => void; onPlaceMembers: () => void;
}) {
  const { state, info } = view;
  const combat = state.combat;
  const gm = info.role === 'gm';
  const dice = useContext(DiceChatRevealContext);
  const mask = useSyncExternalStore(dice?.subscribe ?? noSubscription, dice?.initiativeSnapshot ?? noMask);
  const choices = Object.values(state.tokens).filter(token => token.mapId === mapId && !token.dead &&
    (candidateTokenIds === undefined || candidateTokenIds.includes(token.id)));
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());
  const [surprised, setSurprised] = useState<ReadonlySet<string>>(new Set());
  const [concealed, setConcealed] = useState<ReadonlySet<string>>(new Set());
  const [draftEvents, setDraftEvents] = useState<DraftEvent[]>([]);
  const [nextKey, setNextKey] = useState(1);
  const [draftError, setDraftError] = useState('');
  const selected = choices.filter(t => !excluded.has(t.id));
  const selectedIds = selected.map(t => t.id);
  const overLimit = selectedIds.length + draftEvents.length > MAX_COMBATANTS;
  const rows = combat ? initiativeRoster(combat.combatants, mask) : [];
  const outside = choices.filter(t => !rows.some(row => row.tokenId === t.id));
  const ready = combat?.preparing && !combat.combatants.some(c => !c.defeated && c.pendingRoll);
  const pending = rows.filter(c => c.pendingRoll && !c.defeated && !c.event && !c.follows);
  const canRoll = (scope: 'all' | 'npc') => rows.some(c => !c.event && !c.follows &&
    (!combat?.preparing || c.pendingRoll) && (scope === 'all' || (!state.tokens[c.tokenId]?.characterId && !state.tokens[c.tokenId]?.ownerIds.length)));
  const full = combat ? combat.combatants.length >= MAX_COMBATANTS : draftEvents.length >= MAX_COMBATANTS;
  const send = (intent: Intent) => { void action.run(intent); };
  const addEvent = (data: EventData) => {
    if (full || action.busy) return;
    if (combat) send({ kind: 'combat.add_event', data });
    else { setDraftEvents(old => [...old, { ...data, key: nextKey }]); setNextKey(key => key + 1); setDraftError(''); }
  };
  const updateDraft = (key: number, patch: Partial<EventData>) => { setDraftEvents(old => old.map(event => event.key === key ? { ...event, ...patch } : event)); };
  const prepare = async (preRoll: boolean) => {
    if (!selectedIds.length || overLimit || action.busy || combat) return;
    if (draftEvents.some(e => !e.name.trim() || !Number.isInteger(e.initiative) || e.initiative < MIN_INITIATIVE || e.initiative > MAX_INITIATIVE || !Number.isInteger(e.duration) || e.duration < 0 || e.duration > 100)) {
      setDraftError('Revise o nome, a iniciativa e a duração dos eventos.'); return;
    }
    setDraftError('');
    const events = draftEvents.map(({ name, initiative, duration, hidden, image }) => ({ name: name.trim(), initiative, duration, hidden, ...(image ? { image } : {}) }));
    if (await action.run({ kind: 'combat.prepare', data: { tokenIds: selectedIds, surprisedTokenIds: selectedIds.filter(id => surprised.has(id)),
      hiddenTokenIds: selectedIds.filter(id => concealed.has(id)), preRoll, events } })) {
      setDraftEvents([]); setExcluded(new Set()); setSurprised(new Set()); setConcealed(new Set());
    }
  };
  const end = () => { confirmThen({ title: combat?.preparing ? 'Cancelar a preparação?' : 'Encerrar o combate?', action: combat?.preparing ? 'Cancelar preparação' : 'Encerrar combate', danger: true }, () => { send({ kind: 'combat.end', data: {} }); }); };
  const remove = (id: string, name: string) => {
    confirmThen({ title: 'Tirar ' + name + ' do combate?', action: 'Retirar', danger: true }, () => { send({ kind: 'combat.remove', data: { tokenId: id } }); });
  };
  const flag = (entry: Combatant, key: 'hidden' | 'defeated') => { send({ kind: 'combat.flag', data: { tokenId: entry.tokenId, flag: key, value: !entry[key] } }); };
  const button = (icon: string, label: string, run: () => void, disabled = false, pressed?: boolean) =>
    <button type="button" className="button button-borderless" title={label} aria-label={label} aria-pressed={pressed} disabled={action.busy || disabled} onClick={run}><i className={'fas fa-' + icon} aria-hidden /></button>;
  const member = (id: string) => members.find(m => m.tokenId === id);
  const memberName = (id: string, fallback: string, image?: string) => {
    const m = member(id), token = state.tokens[id];
    return <div className="tidy-table-cell primary item-label secondary-member-name-cell">
      <SecondaryActorPortrait image={m?.image ?? (image ? 'vtt-asset://' + image : token?.image ? 'vtt-asset://' + token.image : null)} name={m?.name ?? fallback} icon={token ? 'fas fa-user' : 'fas fa-circle-dashed'} />
      <div className="item-name flexcol flex1">{token ? <button type="button" className="unbutton cell-name" onClick={() => { onOpenMember(id); }}>{token.name}</button> : <span className="cell-name">{fallback}</span>}
        {token?.hidden && <span className="cell-context color-text-lighter">Oculto no mapa</span>}{m?.subtitle && <span className="cell-context color-text-gold">{m.subtitle}</span>}
      </div>
    </div>;
  };
  return <div className="encounter-combat-layout">
    <aside className="sidebar expanded flexcol encounter-combat-sidebar">
      <section className="combat-sidebar-section">
        <h4 className="font-label-medium bordered"><i className="fas fa-street-view" /> Colocação</h4>
        <button type="button" className="button" disabled={!!combat || !gm || action.busy} onClick={onPlaceMembers}>Colocar membros</button>
        {!combat && <p className="hint">Coloque os membros do modelo antes de preparar a iniciativa.</p>}
      </section>
      <section className="combat-sidebar-section">
        <h4 className="font-label-medium bordered"><i className="fas fa-dice-d20" /> Iniciativa</h4>
        {!combat && gm && <>
          <button type="button" className="button button-primary" disabled={action.busy || !selectedIds.length || overLimit} onClick={() => { void prepare(true); }}>Pré-rolar iniciativas</button>
          <button type="button" className="button" disabled={action.busy || !selectedIds.length || overLimit} onClick={() => { void prepare(false); }}>Preparar iniciativa</button>
          <p className="hint">{selectedIds.length} criatura(s) + {draftEvents.length} evento(s). A rodada só começa após confirmação.</p>
        </>}
        {combat && gm && <>
          <button type="button" className="button button-primary" disabled={action.busy || !!mask || !canRoll('all')} onClick={() => { send({kind:'combat.reroll', data:{scope:'all'}}); }}>Rolar todas as iniciativas</button>
          <button type="button" className="button" disabled={action.busy || !!mask || !canRoll('npc')} onClick={() => { send({kind:'combat.reroll', data:{scope:'npc'}}); }}>Rolar iniciativas de NPCs</button>
          {combat.preparing && <><span className="hint">{pending.length} iniciativa(s) pendente(s)</span><button type="button" className="button button-gold" disabled={action.busy || !ready || !!mask} onClick={() => { send({ kind: 'combat.begin', data: {} }); }}>Começar rodada</button></>}
          {!combat.preparing && <div className="encounter-combat-buttons">{button('chevron-left','Turno anterior',() => { send({kind:'combat.previous',data:{}}); })}<span>Rodada {combat.round}</span>{button('chevron-right','Próximo turno',() => { send({kind:'combat.next',data:{}}); })}</div>}
          <button type="button" className="button danger" disabled={action.busy} onClick={end}>{combat.preparing ? 'Cancelar preparação' : 'Encerrar combate'}</button>
          <CombatSettings combat={combat} busy={action.busy} send={send} />
        </>}
      </section>
      {gm && <section className="combat-sidebar-section">
        <h4 className="font-label-medium bordered"><i className="fas fa-circle-dashed" /> Eventos sem token</h4>
        <button type="button" className="button" disabled={full || action.busy} onClick={() => { addEvent({name:'Ação de covil', initiative:20, duration:0, hidden:false}); }}>Ação de covil</button>
        <small>Adicionar na iniciativa</small>
        <div className="encounter-combat-buttons">{[20,15,10,0].map(initiative => <button key={initiative} type="button" className="button" disabled={full || action.busy} aria-label={'Adicionar evento na iniciativa ' + String(initiative)} onClick={() => { addEvent({name:'Evento ' + String(initiative), initiative, duration:0, hidden:false}); }}>{initiative}</button>)}</div>
        <details><summary>Evento personalizado</summary><EventForm campaign={state.campaign.id} busy={action.busy || full} send={intent => { if (intent.kind === 'combat.add_event') addEvent(intent.data); }} /></details>
      </section>}
      {(action.error || draftError) && <p role="alert" className="error">{action.error ?? draftError}</p>}
      {overLimit && !combat && <p role="alert">Limite de {MAX_COMBATANTS} combatentes atingido.</p>}
    </aside>
    <div className="tab-right-column"><div className="tab-content">
      {!combat && <section className="tidy-table encounter-combat-table">
        <header className="tidy-table-header-row theme-dark"><div className="tidy-table-header-cell primary"><h3>Combatentes</h3><span>{selectedIds.length}/{choices.length}</span></div><div className="tidy-table-header-cell">Incluir</div><div className="tidy-table-header-cell">Surpresa</div><div className="tidy-table-header-cell">Ocultar</div></header>
        {!choices.length && <p className="hint">Ponha tokens no mapa para iniciar um combate.</p>}
        {!!choices.length && gm && <div className="encounter-combat-buttons"><button type="button" className="button button-small" onClick={() => { setExcluded(new Set()); }}>Incluir todos</button><button type="button" className="button button-small" onClick={() => { setExcluded(new Set(choices.map(t => t.id))); }}>Excluir todos</button></div>}
        {choices.map(token => <div key={token.id} className={'tidy-table-row' + (excluded.has(token.id) ? ' encounter-excluded' : '')}>
          {memberName(token.id,token.name)}
          <div className="tidy-table-cell"><input type="checkbox" aria-label={'Incluir ' + token.name} checked={!excluded.has(token.id)} disabled={action.busy || !gm} onChange={e => { setExcluded(old => toggled(old,token.id,!e.target.checked)); }} /></div>
          <div className="tidy-table-cell"><input type="checkbox" aria-label={'Surpresa de ' + token.name} checked={surprised.has(token.id)} disabled={action.busy || !gm || excluded.has(token.id)} onChange={e => { setSurprised(old => toggled(old,token.id,e.target.checked)); }} /></div>
          <div className="tidy-table-cell"><input type="checkbox" aria-label={'Ocultar ' + token.name + ' no carrossel'} checked={concealed.has(token.id)} disabled={action.busy || !gm || excluded.has(token.id)} onChange={e => { setConcealed(old => toggled(old,token.id,e.target.checked)); }} /></div>
        </div>)}
      </section>}
      {!combat && draftEvents.length > 0 && <section className="tidy-table encounter-draft-events">
        <header className="tidy-table-header-row theme-dark"><div className="tidy-table-header-cell primary"><h3>Eventos planejados</h3></div><div className="tidy-table-header-cell">Ini.</div><div className="tidy-table-header-cell">Rod.</div><div className="tidy-table-header-cell">Ocultar</div><div className="tidy-table-header-cell" /></header>
        {draftEvents.map((event,index) => <div className="tidy-table-row" key={event.key}>
          <div className="tidy-table-cell primary"><i className="fas fa-circle-dashed" /><input aria-label={'Nome do evento ' + String(index + 1)} value={event.name} disabled={action.busy} maxLength={100} onChange={e => {updateDraft(event.key,{name:e.target.value});}} /></div>
          <div className="tidy-table-cell"><input type="number" aria-label={'Iniciativa do evento ' + String(index + 1)} min={MIN_INITIATIVE} max={MAX_INITIATIVE} disabled={action.busy} value={Number.isNaN(event.initiative) ? '' : event.initiative} onChange={e => {updateDraft(event.key,{initiative:e.target.valueAsNumber});}} /></div>
          <div className="tidy-table-cell"><input type="number" aria-label={'Duração do evento ' + String(index + 1)} min={0} max={100} disabled={action.busy} value={Number.isNaN(event.duration) ? '' : event.duration} onChange={e => {updateDraft(event.key,{duration:e.target.valueAsNumber});}} /></div>
          <div className="tidy-table-cell"><input type="checkbox" aria-label={'Ocultar evento ' + String(index + 1)} checked={event.hidden} disabled={action.busy} onChange={e => {updateDraft(event.key,{hidden:e.target.checked});}} /></div>
          <div className="tidy-table-cell">{button('trash','Remover evento planejado ' + String(index + 1),() => {setDraftEvents(old=>old.filter(e=>e.key!==event.key));})}</div>
        </div>)}
      </section>}
      {combat && <section className="tidy-table encounter-combat-live">
        <header className="tidy-table-header-row theme-dark"><div className="tidy-table-header-cell primary"><h3>{combat.preparing ? 'Preparação de iniciativa' : 'Ordem de combate'}</h3><span>{rows.length}</span></div><div className="tidy-table-header-cell">Iniciativa</div><div className="tidy-table-header-cell">Ações</div></header>
        {rows.map(entry => {
          const token = state.tokens[entry.tokenId];
          const name = entry.event?.name ?? token?.name ?? 'Fora da visão';
          const active = !combat.preparing && !combat.hiddenTurn && mask?.showCurrent !== false && combat.combatants[combat.turn]?.tokenId === entry.tokenId;
          const rolling = mask?.tokens.has(entry.tokenId) === true;
          return <div className={'tidy-table-row' + (active ? ' current-turn' : '') + (entry.defeated ? ' encounter-excluded' : '')} key={entry.tokenId} data-combatant-id={entry.tokenId} aria-current={active ? 'step' : undefined}>
            {entry.event ? <div className="tidy-table-cell primary item-label secondary-member-name-cell"><SecondaryActorPortrait image={entry.event.image ? 'vtt-asset://' + entry.event.image : null} name={name} icon="fas fa-circle-dashed" /><div className="item-name flexcol flex1"><span className="cell-name">{name}</span><span className="cell-context color-text-gold">{entry.event.expires ? String(entry.event.expires - combat.round) + ' rodada(s)' : 'Evento permanente'}{active ? ' · Turno atual' : ''}</span></div></div> : memberName(entry.tokenId,name)}
            <div className="tidy-table-cell">{rolling ? <span aria-label={'Iniciativa de ' + name + ' em andamento'}><i className="fas fa-hourglass-half"/></span> : gm && entry.initiative !== null ? <InitiativeField entry={entry} name={name} action={action} /> : <span>{entry.pendingRoll ? '—' : entry.initiative ?? '—'}</span>}</div>
            <div className="tidy-table-cell encounter-combat-buttons">
              {gm && entry.pendingRoll && !entry.event && !entry.follows && button('dice-d20','Rolar iniciativa de ' + name,() => {send({kind:'combat.roll',data:{tokenId:entry.tokenId}});},rolling)}
              {gm && button(entry.hidden ? 'eye-slash':'eye',(entry.hidden ? 'Revelar ':'Ocultar ') + name + ' no carrossel',() => {flag(entry,'hidden');},false,!!entry.hidden)}
              {gm && !entry.event && button('skull',(entry.defeated ? 'Recuperar ':'Marcar como derrotado ') + name,() => {flag(entry,'defeated');},false,!!entry.defeated)}
              {gm && button('xmark','Tirar ' + name + ' do combate',() => {remove(entry.tokenId,name);},rolling)}
            </div>
          </div>;
        })}
      </section>}
      {gm && combat && outside.length > 0 && <section className="tidy-table encounter-combat-outside">
        <header className="tidy-table-header-row theme-dark"><div className="tidy-table-header-cell primary"><h3>Fora do combate</h3></div><div className="tidy-table-header-cell">Incluir</div></header>
        {outside.map(token => <div className="tidy-table-row" key={token.id}>{memberName(token.id,token.name)}<div className="tidy-table-cell">{button('plus','Incluir ' + token.name + ' no combate',() => {send({kind:'combat.add',data:{tokenIds:[token.id]}});},full)}</div></div>)}
      </section>}
    </div></div>
  </div>;
}
