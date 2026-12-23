import { TooltipButton } from '../tidy/quadrone/tooltips/TooltipButton';
import { useEffect, useState } from 'react';
import { variantPlaceholderSlots } from '../../../shared/encounter-placeholders';
import type { TableView } from '../../../shared/ipc';
import { MAX_COMBATANTS, MAX_INITIATIVE, MIN_INITIATIVE, type SavedEncounter, type EncounterBlueprint, type EncounterPlanDraft, type IntentData } from '../../../shared/protocol';
import { EventForm } from './DockEvents';
import type { useEncounterAction } from './EncounterManagement';
import { SecondaryActorPortrait } from '../tidy/quadrone/sheets/SecondaryActorPortrait';
import type { TidyEncounterMember } from '../tidy';
import { EncounterCombatTables, combatMemberColumns, combatRowAction, type CombatTableSection } from './EncounterCombatTables';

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
    image: plannedMembers[row]?.image, stats:plannedMembers[row], active: slot < (variant.rolledQuantities?.[row] ?? group.positions.length),
  }))) : encounter.tokenIds.flatMap(key => {
    const token = view.state.tokens[key];
    if (!token || token.mapId !== encounter.mapId) return [];
    return [{ key, name: token.name, image: members.find(m => m.tokenId === key)?.image ?? (token.image ? 'vtt-asset://' + token.image : null), stats:members.find(m=>m.tokenId===key), active: !token.dead }];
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
  const planHelp: Record<string,string> = {
    'Salvar plano':'Guardar inclusão, surpresa, visibilidade, iniciativas e eventos neste encontro.',
    'Colocar membros':'Abrir a colocação do modelo no mapa.',
    'Adicionar todos como marcadores':'Reservar os membros incluídos sem colocar tokens; a colocação preserva a iniciativa.',
    'Pré-rolar iniciativas':'Salvar o plano e rolar os valores pendentes no Host, sem iniciar combate.',
    'Preparar iniciativa':'Carregar o plano salvo para a preparação, sem rolar as iniciativas pendentes.',
    'Preparar e rolar pendentes':'Carregar o plano salvo e rolar valores pendentes no Host.',
    'Ação de covil':'Adicionar evento permanente na iniciativa 20.',
    'Incluir todos':'Incluir todos os membros no planejamento.',
    'Excluir todos':'Desmarcar a inclusão; não exclui criaturas ou tokens.',
  };
  const btn = (label: string, fn: () => void, inactive = false) => <TooltipButton type="button" className="button" title={planHelp[label]??label} disabled={disabled || inactive} onClick={fn}>{label}</TooltipButton>;
  const placeholderSlots=variant?variantPlaceholderSlots(variant):undefined;
  const canReserve=!!placeholderSlots?.length&&!stored&&!disabled;
  const reserve=(memberKeys?:string[])=>{
    if(!variant||!canReserve)return;
    void action.run({kind:'encounter.plan.placeholders',data:{encounterId:encounter.id,expectedRevision:encounter.revision,variant:variant.name,...(memberKeys?{memberKeys}:{})}});
  };
  const sections:CombatTableSection[]=[{
    key:'combat:roster',title:variant?'Criaturas planejadas':'Combatentes',className:'encounter-plan-table',actionWidth:variant?3.5:0,columns:['cr','quantity','include','surprised','hidden','initiative'],
    empty:<p className="hint">Ponha tokens no mapa para iniciar um combate.</p>,
    rows:rows.flatMap(row=>{
      const member=draft.members.find(m=>m.key===row.key);
      if(!member)return [];
      const saved=plan?.members.find(m=>m.key===row.key);
      const previous=saved?.surprised===member.surprised?saved.initiative:undefined;
      const value=member.manualInitiative!==undefined?member.manualInitiative:previous?.total;
      return [{id:row.key,name:row.name,className:!member.include||!row.active?'encounter-excluded':'',
        primary:<div className="secondary-member-name-cell"><SecondaryActorPortrait image={row.image} name={row.name} icon="fas fa-user"/>
          <div className="item-name flexcol flex1">{variant?<span className="cell-name">{row.name}</span>:<TooltipButton title="Abrir ficha da criatura" className="unbutton cell-name" type="button" onClick={()=>{onOpenMember(row.key);}}>{row.name}</TooltipButton>}{!row.active&&<span className="cell-context">Fora da quantidade atual</span>}</div></div>,
        cells:{...combatMemberColumns(row.stats),
          include:<input type="checkbox" checked={member.include} aria-label={'Incluir '+row.name} disabled={disabled} onChange={e=>{update(row.key,{include:e.target.checked});}}/>,
          surprised:<input type="checkbox" checked={member.surprised} aria-label={'Surpresa de '+row.name} disabled={disabled||!member.include} onChange={e=>{update(row.key,{surprised:e.target.checked});}}/>,
          hidden:<input type="checkbox" checked={member.hidden} aria-label={'Ocultar '+row.name+' no carrossel'} disabled={disabled||!member.include} onChange={e=>{update(row.key,{hidden:e.target.checked});}}/>,
          initiative:<div className="encounter-plan-initiative"><input type="number" aria-label={'Iniciativa de '+row.name} min={MIN_INITIATIVE} max={MAX_INITIATIVE} value={value!=null&&!Number.isNaN(value)?value:''} placeholder="—" disabled={disabled||!member.include} onChange={e=>{update(row.key,{manualInitiative:e.target.value===''?null:e.target.valueAsNumber});}}/>
            <small>{member.manualInitiative!=null?'Manual':previous&&member.manualInitiative!==null?(previous.source==='roll'?'Host':'Manual'):'Pendente'}</small></div>
        },actions:variant?{placeholder:combatRowAction('circle-dashed','Criar marcador de '+row.name,()=>{reserve([row.key]);},!canReserve||!placeholderSlots.some(slot=>slot.key===row.key))}:undefined}];
    })}];
  if(draft.events.length)sections.push({key:'combat:events',title:'Eventos planejados',className:'encounter-draft-events',columns:['initiative','duration','hidden'],actionWidth:3.5,
    rows:draft.events.map((event,index)=>({id:String(index),name:event.name,
      primary:<input aria-label={'Nome do evento '+String(index+1)} value={event.name} maxLength={100} disabled={disabled} onChange={e=>{updateEvent(index,{name:e.target.value});}}/>,
      cells:{
        initiative:<input type="number" aria-label={'Iniciativa do evento '+String(index+1)} min={MIN_INITIATIVE} max={MAX_INITIATIVE} value={Number.isNaN(event.initiative)?'':event.initiative} disabled={disabled} onChange={e=>{updateEvent(index,{initiative:e.target.valueAsNumber});}}/>,
        duration:<input type="number" aria-label={'Duração do evento '+String(index+1)} min={0} max={100} value={Number.isNaN(event.duration)?'':event.duration} disabled={disabled} onChange={e=>{updateEvent(index,{duration:e.target.valueAsNumber});}}/>,
        hidden:<input type="checkbox" aria-label={'Ocultar evento '+String(index+1)} checked={event.hidden} disabled={disabled} onChange={e=>{updateEvent(index,{hidden:e.target.checked});}}/>,
      },actions:{removeEvent:combatRowAction('trash','Remover evento planejado '+String(index+1),()=>{change({...draft,events:draft.events.filter((_,i)=>i!==index)});},disabled,undefined,true)}}))});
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
        {variant&&btn('Adicionar todos como marcadores',()=>{reserve();},!canReserve)}
        {variant&&!placeholderSlots&&<p className="hint">Pré-role as quantidades variáveis antes de criar marcadores.</p>}
        {variant&&stored&&<p className="hint">Salve o plano antes de criar marcadores vinculados.</p>}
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
        <div className="encounter-combat-buttons">{[20,15,10,0].map(initiative => <TooltipButton type="button" key={initiative} className="button" aria-label={'Adicionar evento na iniciativa ' + String(initiative)} disabled={disabled || draft.events.length >= MAX_COMBATANTS} onClick={() => {addEvent({name:'Evento '+String(initiative),initiative,duration:0,hidden:false});}}>{initiative}</TooltipButton>)}</div>
        <details><summary>Evento personalizado</summary><EventForm campaign={view.state.campaign.id} busy={disabled || draft.events.length >= MAX_COMBATANTS} send={intent => {if(intent.kind === 'combat.add_event') addEvent(intent.data);}} /></details>
      </section>
      {conflict && <p role="alert">O encontro foi alterado. Descarte o rascunho para editar novamente.</p>}
      {(error || action.error) && <p role="alert">{error || action.error}</p>}
      {overLimit && <p role="alert">Limite de {MAX_COMBATANTS} combatentes atingido.</p>}
    </aside>
    <div className="tab-right-column"><div className="tab-content">
      <EncounterCombatTables documentId={encounter.id} sections={sections} toolbar={rows.length?<div className="encounter-combat-buttons">{btn('Incluir todos',()=>{change({...draft,members:draft.members.map(m=>({...m,include:true}))});})}{btn('Excluir todos',()=>{change({...draft,members:draft.members.map(m=>({...m,include:false}))});})}</div>:undefined}/>
    </div></div>
  </div>;
}
