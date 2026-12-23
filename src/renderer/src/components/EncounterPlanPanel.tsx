import { useEffect, useState } from 'react';
import type { TableView } from '../../../shared/ipc';
import { MAX_COMBATANTS, MAX_INITIATIVE, MIN_INITIATIVE, type SavedEncounter, type EncounterBlueprint, type EncounterPlanDraft, type IntentData } from '../../../shared/protocol';
import { EventForm } from './DockEvents';
import type { useEncounterAction } from './EncounterManagement';
import { SecondaryActorPortrait } from '../tidy/quadrone/sheets/SecondaryActorPortrait';
import type { TidyEncounterMember } from '../tidy';

type Variant = EncounterBlueprint['variants'][number];
type DraftMember = EncounterPlanDraft['members'][number];
type EventData = IntentData<'combat.add_event'>;
type Action = ReturnType<typeof useEncounterAction>;

export function EncounterPlanPanel({ view, encounter, variant, members, plannedMembers, action, onDirty, onPlaceMembers, onOpenMember, onVariant, blocked }: {
  view: TableView; encounter: SavedEncounter; variant: Variant | undefined; members: readonly TidyEncounterMember[];
  plannedMembers: readonly TidyEncounterMember[]; action: Action; onDirty: (dirty: boolean) => void;
  onPlaceMembers: () => void; onOpenMember: (id: string) => void; onVariant: (name: string) => void; blocked: boolean;
}) {
  const plan = variant ? variant.combatPlan : encounter.combatPlan;
  const rows = variant ? variant.enemies.flatMap((group, row) => group.positions.map((_, slot) => ({
    key: String(row) + ':' + String(slot), name: (plannedMembers[row]?.name ?? group.monsterId) + ' ' + String(slot + 1),
    image: plannedMembers[row]?.image, active: slot < (variant.rolledQuantities?.[row] ?? group.positions.length),
  }))) : encounter.tokenIds.flatMap(key => {
    const token = view.state.tokens[key];
    if (!token || token.mapId !== encounter.mapId) return [];
    return [{ key, name: token.name, image: members.find(m => m.tokenId === key)?.image ?? (token.image ? 'vtt-asset://' + token.image : null), active: !token.dead }];
  });
  const [stored, setStored] = useState<{ revision: number; value: EncounterPlanDraft } | null>(null);
  const [error, setError] = useState('');
  const conflict = stored !== null && stored.revision !== encounter.revision;
  const disabled = action.busy || blocked || conflict;
  const baseline: EncounterPlanDraft = {
    members: rows.map(row => {
      const saved = plan?.members.find(m => m.key === row.key);
      return { key: row.key, include: saved?.include ?? true, surprised: saved?.surprised ?? false, hidden: saved?.hidden ?? false };
    }),
    events: plan?.events ?? [],
  };
  const draft = stored?.value ?? baseline;
  useEffect(() => { onDirty(stored !== null); }, [stored, onDirty]);
  useEffect(() => () => { onDirty(false); }, [onDirty]);
  const change = (next: EncounterPlanDraft) => { setStored(old => ({ revision: old?.revision ?? encounter.revision, value: next })); setError(''); };
  const update = (key: string, patch: Partial<DraftMember>) => { change({ ...draft, members: draft.members.map(m => m.key === key ? { ...m, ...patch } : m) }); };
  const updateEvent = (index: number, patch: Partial<EventData>) => { change({ ...draft, events: draft.events.map((event, i) => i === index ? {...event,...patch} : event) }); };
  const addEvent = (event: EventData) => { if (!disabled && draft.events.length < MAX_COMBATANTS) change({ ...draft, events: [...draft.events, event] }); };
  const included = rows.filter(row => row.active && draft.members.find(m => m.key === row.key)?.include !== false).length;
  const overLimit = included + draft.events.length > MAX_COMBATANTS;
  const variableUnrolled = !!variant && !variant.rolledQuantities && variant.enemies.some(row => row.min !== row.positions.length);
  const save = async (preRoll: boolean) => {
    if (disabled) return;
    if (draft.events.some(e => !e.name.trim() || !Number.isInteger(e.initiative) || e.initiative < MIN_INITIATIVE || e.initiative > MAX_INITIATIVE || !Number.isInteger(e.duration) || e.duration < 0 || e.duration > 100) ||
      draft.members.some(m => m.manualInitiative != null && (!Number.isInteger(m.manualInitiative) || m.manualInitiative < MIN_INITIATIVE || m.manualInitiative > MAX_INITIATIVE))) {
      setError('Revise iniciativas, nomes e durações.'); return;
    }
    if (await action.run({ kind: 'encounter.plan.save', data: { encounterId: encounter.id, expectedRevision: stored?.revision ?? encounter.revision,
      ...(variant ? { variant: variant.name } : {}), members: draft.members, events: draft.events.map(e => ({ ...e, name: e.name.trim() })), preRoll } })) setStored(null);
  };
  const prepare = (preRoll: boolean) => { void action.run({ kind: 'encounter.plan.prepare', data: { encounterId: encounter.id, expectedRevision: encounter.revision, preRoll } }); };
  const btn = (label: string, fn: () => void, inactive = false) => <button type="button" className="button" disabled={disabled || inactive} onClick={fn}>{label}</button>;
  return <div className="encounter-combat-layout encounter-saved-plan">
    <aside className="sidebar expanded flexcol encounter-combat-sidebar">
      <section className="combat-sidebar-section">
        <h4 className="font-label-medium bordered"><i className="fas fa-street-view" /> Plano de combate</h4>
        {variant && <label>Variante<select value={variant.name} disabled={action.busy} onChange={e => { onVariant(e.target.value); }}>{encounter.blueprint?.variants.map(v => <option key={v.name}>{v.name}</option>)}</select></label>}
        <p className="hint">{variant ? 'Planejamento por posição, antes de criar tokens.' : 'Planejamento dos tokens deste encontro salvo.'}</p>
        {variableUnrolled && <p className="hint">Quantidades variáveis: a pré-rolagem sorteia as quantidades primeiro.</p>}
        {btn('Salvar plano', () => { void save(false); }, !stored || overLimit)}
        <button type="button" className="button" disabled={!stored || action.busy} onClick={() => { setStored(null); setError(''); }}>Descartar plano não salvo</button>
        {variant && btn('Colocar membros',onPlaceMembers,!!stored)}
        {plan && !stored && <p role="status">Plano salvo na campanha</p>}
      </section>
      <section className="combat-sidebar-section">
        <h4 className="font-label-medium bordered"><i className="fas fa-dice-d20" /> Iniciativa</h4>
        {btn('Pré-rolar iniciativas',() => { void save(true); }, !included || (overLimit && !variableUnrolled))}
        <p className="hint">A pré-rolagem é privada e não inicia a rodada. Valores manuais são preservados.</p>
        {!variant && <>
          {btn('Preparar iniciativa',() => { prepare(false); },!!stored || !included || overLimit)}
          {btn('Preparar e rolar pendentes',() => { prepare(true); },!!stored || !included || overLimit)}
        </>}
        <small>{included} criatura(s) + {draft.events.length} evento(s)</small>
      </section>
      <section className="combat-sidebar-section">
        <h4 className="font-label-medium bordered"><i className="fas fa-circle-dashed" /> Eventos sem token</h4>
        {btn('Ação de covil', () => { addEvent({ name:'Ação de covil',initiative:20,duration:0,hidden:false }); }, draft.events.length >= MAX_COMBATANTS)}
        <div className="encounter-combat-buttons">{[20,15,10,0].map(initiative => <button type="button" key={initiative} className="button" aria-label={'Adicionar evento na iniciativa ' + String(initiative)} disabled={disabled || draft.events.length >= MAX_COMBATANTS} onClick={() => {addEvent({name:'Evento '+String(initiative),initiative,duration:0,hidden:false});}}>{initiative}</button>)}</div>
        <details><summary>Evento personalizado</summary><EventForm campaign={view.state.campaign.id} busy={disabled || draft.events.length >= MAX_COMBATANTS} send={intent => {if(intent.kind === 'combat.add_event') addEvent(intent.data);}} /></details>
      </section>
      {conflict && <p role="alert">O encontro foi alterado. Descarte o rascunho para editar novamente.</p>}
      {(error || action.error) && <p role="alert">{error || action.error}</p>}
      {overLimit && <p role="alert">Limite de {MAX_COMBATANTS} combatentes atingido.</p>}
    </aside>
    <div className="tab-right-column"><div className="tab-content">
      <section className="tidy-table encounter-plan-table">
        <header className="tidy-table-header-row theme-dark"><div className="tidy-table-header-cell primary"><h3>{variant ? 'Criaturas planejadas' : 'Combatentes'}</h3></div><div className="tidy-table-header-cell">Incl.</div><div className="tidy-table-header-cell">Surp.</div><div className="tidy-table-header-cell">Ocult.</div><div className="tidy-table-header-cell">Ini.</div></header>
        {!rows.length && <p className="hint">Ponha tokens no mapa para iniciar um combate.</p>}
        {!!rows.length && <div className="encounter-combat-buttons">{btn('Incluir todos',() => {change({...draft,members:draft.members.map(m=>({...m,include:true}))});})}{btn('Excluir todos',() => {change({...draft,members:draft.members.map(m=>({...m,include:false}))});})}</div>}
        {rows.map(row => {
          const member = draft.members.find(m=>m.key===row.key);
          if (!member) return null;
          const saved = plan?.members.find(m=>m.key===row.key);
          const previous = saved?.surprised === member.surprised ? saved.initiative : undefined;
          const value = member.manualInitiative !== undefined ? member.manualInitiative : previous?.total;
          return <div className={'tidy-table-row'+(!member.include || !row.active ? ' encounter-excluded' : '')} key={row.key}>
            <div className="tidy-table-cell primary item-label secondary-member-name-cell"><SecondaryActorPortrait image={row.image} name={row.name} icon="fas fa-user" /><div className="item-name flexcol flex1">{variant ? <span className="cell-name">{row.name}</span> : <button className="unbutton cell-name" type="button" onClick={()=>{onOpenMember(row.key);}}>{row.name}</button>}{!row.active && <span className="cell-context">Fora da quantidade atual</span>}</div></div>
            <div className="tidy-table-cell"><input type="checkbox" checked={member.include} aria-label={'Incluir '+row.name} disabled={disabled} onChange={e=>{update(row.key,{include:e.target.checked});}} /></div>
            <div className="tidy-table-cell"><input type="checkbox" checked={member.surprised} aria-label={'Surpresa de '+row.name} disabled={disabled || !member.include} onChange={e=>{update(row.key,{surprised:e.target.checked});}} /></div>
            <div className="tidy-table-cell"><input type="checkbox" checked={member.hidden} aria-label={'Ocultar '+row.name+' no carrossel'} disabled={disabled || !member.include} onChange={e=>{update(row.key,{hidden:e.target.checked});}} /></div>
            <div className="tidy-table-cell encounter-plan-initiative"><input type="number" aria-label={'Iniciativa de '+row.name} min={MIN_INITIATIVE} max={MAX_INITIATIVE} value={value != null && !Number.isNaN(value) ? value : ''} placeholder="—" disabled={disabled || !member.include} onChange={e=>{update(row.key,{manualInitiative:e.target.value === '' ? null : e.target.valueAsNumber});}} /><small>{member.manualInitiative != null ? 'Manual' : previous && member.manualInitiative !== null ? (previous.source === 'roll' ? 'Host' : 'Manual') : 'Pendente'}</small></div>
          </div>;
        })}
      </section>
      {!!draft.events.length && <section className="tidy-table encounter-draft-events">
        <header className="tidy-table-header-row theme-dark"><div className="tidy-table-header-cell primary"><h3>Eventos planejados</h3></div><div className="tidy-table-header-cell">Ini.</div><div className="tidy-table-header-cell">Rod.</div><div className="tidy-table-header-cell">Ocultar</div><div className="tidy-table-header-cell" /></header>
        {draft.events.map((event,index)=><div className="tidy-table-row" key={index}>
          <div className="tidy-table-cell primary"><input aria-label={'Nome do evento '+String(index+1)} value={event.name} maxLength={100} disabled={disabled} onChange={e=>{updateEvent(index,{name:e.target.value});}} /></div>
          <div className="tidy-table-cell"><input type="number" aria-label={'Iniciativa do evento '+String(index+1)} min={MIN_INITIATIVE} max={MAX_INITIATIVE} value={Number.isNaN(event.initiative)?'':event.initiative} disabled={disabled} onChange={e=>{updateEvent(index,{initiative:e.target.valueAsNumber});}} /></div>
          <div className="tidy-table-cell"><input type="number" aria-label={'Duração do evento '+String(index+1)} min={0} max={100} value={Number.isNaN(event.duration)?'':event.duration} disabled={disabled} onChange={e=>{updateEvent(index,{duration:e.target.valueAsNumber});}} /></div>
          <div className="tidy-table-cell"><input type="checkbox" aria-label={'Ocultar evento '+String(index+1)} checked={event.hidden} disabled={disabled} onChange={e=>{updateEvent(index,{hidden:e.target.checked});}} /></div>
          <div className="tidy-table-cell"><button className="button button-borderless" type="button" aria-label={'Remover evento planejado '+String(index+1)} disabled={disabled} onClick={()=>{change({...draft,events:draft.events.filter((_,i)=>i!==index)});}}><i className="fas fa-trash"/></button></div>
        </div>)}
      </section>}
    </div></div>
  </div>;
}
