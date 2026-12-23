import { TooltipButton } from '../tidy/quadrone/tooltips/TooltipButton';
import { useContext, useState, useSyncExternalStore } from 'react';
import type { TableView } from '../../../shared/ipc';
import { MAX_COMBATANTS, MAX_INITIATIVE, MIN_INITIATIVE, type Intent, type IntentData, type Combatant, type SavedEncounter } from '../../../shared/protocol';
import { linkedMemberPlaceholders, samePlaceholderSlot, variantPlaceholderSlots } from '../../../shared/encounter-placeholders';
import { confirmThen } from '../store/confirm';
import { DiceChatRevealContext } from '../dice/chat-reveal-context';
import { initiativeRoster } from '../dice/chat-reveal';
import { CombatSettings, EventForm } from './DockEvents';
import { type useEncounterAction } from './EncounterManagement';
import { SecondaryActorPortrait } from '../tidy/quadrone/sheets/SecondaryActorPortrait';
import type { TidyEncounterMember } from '../tidy';
import { EncounterCombatTables, combatMemberColumns, combatRowAction, type CombatTableSection } from './EncounterCombatTables';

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
export function EncounterCombatPanel({ view, mapId, documentId, candidateTokenIds, members, action, onOpenMember, onPlaceMembers, placeholderSource, placeholderVariant, plannedMembers=[], onVariant, blocked=false }: {
  view: TableView; mapId: string; documentId:string; candidateTokenIds?: readonly string[] | undefined;
  members: readonly TidyEncounterMember[]; action: Action;
  onOpenMember: (id: string) => void; onPlaceMembers: () => void;
  placeholderSource?:SavedEncounter;placeholderVariant?:string;plannedMembers?:readonly TidyEncounterMember[];onVariant?:(name:string)=>void;blocked?:boolean;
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
  const linkedVariant=placeholderSource?.blueprint?.variants.find(v=>v.name===placeholderVariant);
  const linked=placeholderSource&&linkedVariant?linkedMemberPlaceholders(combat,placeholderSource.id,linkedVariant.name):[];
  const availableSlots=linkedVariant&&variantPlaceholderSlots(linkedVariant);
  const unreserved=availableSlots?.filter(slot=>!linked.some(({link})=>samePlaceholderSlot(link,placeholderSource?.id??'',linkedVariant?.name??'',slot.key)))??[];
  const mayReserve=!!combat&&!!placeholderSource&&!!linkedVariant&&gm&&!blocked&&!action.busy&&view.state.activeMapId===placeholderSource.mapId;
  const reserve=(memberKeys?:string[])=>{if(mayReserve)void action.run({kind:'encounter.plan.placeholders',data:{encounterId:placeholderSource.id,expectedRevision:placeholderSource.revision,variant:linkedVariant.name,...(memberKeys?{memberKeys}:{})}});};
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
    <TooltipButton type="button" className="button button-borderless" title={label} aria-label={label} aria-pressed={pressed} disabled={action.busy || disabled} onClick={run}><i className={'fas fa-' + icon} aria-hidden /></TooltipButton>;
  const rowAction=(icon:string,label:string,run:()=>void,disabled=false,pressed?:boolean,danger=false)=>combatRowAction(icon,label,run,action.busy||disabled,pressed,danger);
  const member = (id: string) => members.find(m => m.tokenId === id);
  const memberName = (id: string, fallback: string, image?: string) => {
    const m = member(id), token = state.tokens[id];
    return <div className="secondary-member-name-cell">
      <SecondaryActorPortrait image={m?.image ?? (image ? 'vtt-asset://' + image : token?.image ? 'vtt-asset://' + token.image : null)} name={m?.name ?? fallback} icon={token ? 'fas fa-user' : 'fas fa-circle-dashed'} />
      <div className="item-name flexcol flex1">{token ? <TooltipButton title="Abrir ficha do combatente" type="button" className="unbutton cell-name" onClick={() => { onOpenMember(id); }}>{token.name}</TooltipButton> : <span className="cell-name">{fallback}</span>}
        {token?.hidden && <span className="cell-context color-text-lighter">Oculto no mapa</span>}{m?.subtitle && <span className="cell-context color-text-gold">{m.subtitle}</span>}
      </div>
    </div>;
  };
  const sections:CombatTableSection[]=[];
  if(!combat){
    sections.push({key:'combat:roster',title:'Combatentes',className:'encounter-combat-table',columns:['cr','quantity','include','surprised','hidden'],
      empty:<p className="hint">Ponha tokens no mapa para iniciar um combate.</p>,
      rows:choices.map(token=>({id:token.id,name:token.name,primary:memberName(token.id,token.name),className:excluded.has(token.id)?'encounter-excluded':'',
        cells:{...combatMemberColumns(member(token.id)),
          include:<input type="checkbox" aria-label={'Incluir '+token.name} checked={!excluded.has(token.id)} disabled={action.busy||!gm} onChange={e=>{setExcluded(old=>toggled(old,token.id,!e.target.checked));}}/>,
          surprised:<input type="checkbox" aria-label={'Surpresa de '+token.name} checked={surprised.has(token.id)} disabled={action.busy||!gm||excluded.has(token.id)} onChange={e=>{setSurprised(old=>toggled(old,token.id,e.target.checked));}}/>,
          hidden:<input type="checkbox" aria-label={'Ocultar '+token.name+' no carrossel'} checked={concealed.has(token.id)} disabled={action.busy||!gm||excluded.has(token.id)} onChange={e=>{setConcealed(old=>toggled(old,token.id,e.target.checked));}}/>,
        }}))});
    if(draftEvents.length)sections.push({key:'combat:events',title:'Eventos planejados',className:'encounter-draft-events',columns:['initiative','duration','hidden'],actionWidth:3.5,
      rows:draftEvents.map((event,index)=>({id:String(event.key),name:event.name,
        primary:<div className="flexrow"><i className="fas fa-circle-dashed"/><input aria-label={'Nome do evento '+String(index+1)} value={event.name} disabled={action.busy} maxLength={100} onChange={e=>{updateDraft(event.key,{name:e.target.value});}}/></div>,
        cells:{
          initiative:<input type="number" aria-label={'Iniciativa do evento '+String(index+1)} min={MIN_INITIATIVE} max={MAX_INITIATIVE} disabled={action.busy} value={Number.isNaN(event.initiative)?'':event.initiative} onChange={e=>{updateDraft(event.key,{initiative:e.target.valueAsNumber});}}/>,
          duration:<input type="number" aria-label={'Duração do evento '+String(index+1)} min={0} max={100} disabled={action.busy} value={Number.isNaN(event.duration)?'':event.duration} onChange={e=>{updateDraft(event.key,{duration:e.target.valueAsNumber});}}/>,
          hidden:<input type="checkbox" aria-label={'Ocultar evento '+String(index+1)} checked={event.hidden} disabled={action.busy} onChange={e=>{updateDraft(event.key,{hidden:e.target.checked});}}/>,
        },actions:{removeEvent:rowAction('trash','Remover evento planejado '+String(index+1),()=>{setDraftEvents(old=>old.filter(e=>e.key!==event.key));},false,undefined,true)}}))});
  }else{
    sections.push({key:'combat:live',title:combat.preparing?'Preparação de iniciativa':'Ordem de combate',className:'encounter-combat-live',columns:['cr','quantity','initiative'],actionWidth:gm?6.5:0,
      rows:rows.map(entry=>{
        const token=state.tokens[entry.tokenId];
        const name=entry.event?.name??token?.name??'Fora da visão';
        const active=!combat.preparing&&!combat.hiddenTurn&&mask?.showCurrent!==false&&combat.combatants[combat.turn]?.tokenId===entry.tokenId;
        const rolling=mask?.tokens.has(entry.tokenId)===true;
        return {id:entry.tokenId,name,combatantId:entry.tokenId,current:active,className:(active?'current-turn ':'')+(entry.defeated?'encounter-excluded':''),
          primary:entry.event?<div className="secondary-member-name-cell"><SecondaryActorPortrait image={entry.event.image?'vtt-asset://'+entry.event.image:null} name={name} icon="fas fa-circle-dashed"/>
            <div className="item-name flexcol flex1"><span className="cell-name">{name}</span><span className="cell-context color-text-gold">{entry.placeholder?'Marcador de criatura':entry.event.expires?String(entry.event.expires-combat.round)+' rodada(s)':'Evento permanente'}{active?' · Turno atual':''}</span></div></div>:memberName(entry.tokenId,name),
          cells:{...(!entry.event&&token?combatMemberColumns(member(entry.tokenId)):{}),
            initiative:rolling?<span aria-label={'Iniciativa de '+name+' em andamento'}><i className="fas fa-hourglass-half"/></span>:gm&&entry.initiative!==null?<InitiativeField entry={entry} name={name} action={action}/>:<span>{entry.pendingRoll?'—':entry.initiative??'—'}</span>},
          actions:{
            roll:gm&&entry.pendingRoll&&!entry.event&&!entry.follows&&rowAction('dice-d20','Rolar iniciativa de '+name,()=>{send({kind:'combat.roll',data:{tokenId:entry.tokenId}});},rolling),
            visibility:gm&&rowAction(entry.hidden?'eye-slash':'eye',(entry.hidden?'Revelar ':'Ocultar ')+name+' no carrossel',()=>{flag(entry,'hidden');},false,!!entry.hidden),
            defeated:gm&&!entry.event&&rowAction('skull',(entry.defeated?'Recuperar ':'Marcar como derrotado ')+name,()=>{flag(entry,'defeated');},false,!!entry.defeated),
            remove:gm&&rowAction('xmark','Tirar '+name+' do combate',()=>{remove(entry.tokenId,name);},rolling,undefined,true),
          }};
      })});
    if(gm&&outside.length)sections.push({key:'combat:outside',title:'Fora do combate',className:'encounter-combat-outside',columns:['cr','quantity'],actionWidth:3,
      rows:outside.map(token=>({id:token.id,name:token.name,primary:memberName(token.id,token.name),cells:combatMemberColumns(member(token.id)),
        actions:{add:rowAction('plus','Incluir '+token.name+' no combate',()=>{send({kind:'combat.add',data:{tokenIds:[token.id]}});},full)}}))});
  }
  return <div className="encounter-combat-layout">
    <aside className="sidebar expanded flexcol encounter-combat-sidebar">
      <section className="combat-sidebar-section">
        <h4 className="font-label-medium bordered"><i className="fas fa-street-view" /> Colocação</h4>
        <TooltipButton title="Abrir a colocação do modelo no mapa." type="button" className="button" disabled={(!!combat&&!linked.length) || !gm || action.busy || blocked} onClick={onPlaceMembers}>Colocar membros</TooltipButton>
        {!combat && <p className="hint">Coloque os membros do modelo antes de preparar a iniciativa.</p>}
      </section>
      <section className="combat-sidebar-section">
        <h4 className="font-label-medium bordered"><i className="fas fa-dice-d20" /> Iniciativa</h4>
        {!combat && gm && <>
          <TooltipButton title="Rolar as iniciativas no Host e preparar o combate sem iniciar a rodada." type="button" className="button button-primary" disabled={action.busy || !selectedIds.length || overLimit} onClick={() => { void prepare(true); }}>Pré-rolar iniciativas</TooltipButton>
          <TooltipButton title="Preparar o combate com iniciativas pendentes; a rodada ainda não começa." type="button" className="button" disabled={action.busy || !selectedIds.length || overLimit} onClick={() => { void prepare(false); }}>Preparar iniciativa</TooltipButton>
          <p className="hint">{selectedIds.length} criatura(s) + {draftEvents.length} evento(s). A rodada só começa após confirmação.</p>
        </>}
        {combat && gm && <>
          <TooltipButton title="Rolar iniciativa de todos os combatentes elegíveis." type="button" className="button button-primary" disabled={action.busy || !!mask || !canRoll('all')} onClick={() => { send({kind:'combat.reroll', data:{scope:'all'}}); }}>Rolar todas as iniciativas</TooltipButton>
          <TooltipButton title="Rolar apenas os NPCs sem jogador responsável." type="button" className="button" disabled={action.busy || !!mask || !canRoll('npc')} onClick={() => { send({kind:'combat.reroll', data:{scope:'npc'}}); }}>Rolar iniciativas de NPCs</TooltipButton>
          {combat.preparing && <><span className="hint">{pending.length} iniciativa(s) pendente(s)</span><TooltipButton title="Iniciar a primeira rodada após resolver as iniciativas pendentes." type="button" className="button button-gold" disabled={action.busy || !ready || !!mask} onClick={() => { send({ kind: 'combat.begin', data: {} }); }}>Começar rodada</TooltipButton></>}
          {!combat.preparing && <div className="encounter-combat-buttons">{button('chevron-left','Turno anterior',() => { send({kind:'combat.previous',data:{}}); })}<span>Rodada {combat.round}</span>{button('chevron-right','Próximo turno',() => { send({kind:'combat.next',data:{}}); })}</div>}
          <button type="button" className="button danger" disabled={action.busy} onClick={end}>{combat.preparing ? 'Cancelar preparação' : 'Encerrar combate'}</button>
          <CombatSettings combat={combat} busy={action.busy} send={send} />
        </>}
      </section>
      {gm&&combat&&placeholderSource?.blueprint&&<section className="combat-sidebar-section">
        <h4 className="font-label-medium bordered"><i className="fas fa-circle-dashed"/> Marcadores de criaturas</h4>
        <label>Variante dos marcadores<select value={linkedVariant?.name??''} disabled={action.busy||blocked} onChange={e=>{onVariant?.(e.target.value);}}>
          {placeholderSource.blueprint.variants.map(v=><option key={v.name}>{v.name}</option>)}
        </select></label>
        {linked.length>0&&<p className="hint">{linked.length} marcador(es) será(ão) substituído(s) quando colocar o modelo no mapa.</p>}
        {!availableSlots&&<p className="hint">Pré-role as quantidades variáveis no modelo antes de reservar marcadores.</p>}
        <TooltipButton title="Reservar iniciativa sem criar tokens; colocar o modelo substitui os marcadores." type="button" className="button" disabled={!mayReserve||!unreserved.length||combat.combatants.length+unreserved.length>MAX_COMBATANTS} onClick={()=>{reserve();}}>Adicionar todos como marcadores</TooltipButton>
        {!!unreserved.length&&<details><summary>Adicionar membro individual</summary>{unreserved.map(slot=><TooltipButton title="Reservar este membro sem colocar o token no mapa." type="button" className="button button-small" key={slot.key} disabled={!mayReserve||combat.combatants.length>=MAX_COMBATANTS} onClick={()=>{reserve([slot.key]);}}>Criar marcador de {plannedMembers[slot.row]?.name??slot.monsterId} {slot.slot+1}</TooltipButton>)}</details>}
      </section>}
      {gm && <section className="combat-sidebar-section">
        <h4 className="font-label-medium bordered"><i className="fas fa-circle-dashed" /> Eventos sem token</h4>
        <TooltipButton title="Adicionar evento permanente na iniciativa 20." type="button" className="button" disabled={full || action.busy} onClick={() => { addEvent({name:'Ação de covil', initiative:20, duration:0, hidden:false}); }}>Ação de covil</TooltipButton>
        <small>Adicionar na iniciativa</small>
        <div className="encounter-combat-buttons">{[20,15,10,0].map(initiative => <TooltipButton key={initiative} type="button" className="button" disabled={full || action.busy} aria-label={'Adicionar evento na iniciativa ' + String(initiative)} onClick={() => { addEvent({name:'Evento ' + String(initiative), initiative, duration:0, hidden:false}); }}>{initiative}</TooltipButton>)}</div>
        <details><summary>Evento personalizado</summary><EventForm campaign={state.campaign.id} busy={action.busy || full} send={intent => { if (intent.kind === 'combat.add_event') addEvent(intent.data); }} /></details>
      </section>}
      {(action.error || draftError) && <p role="alert" className="error">{action.error ?? draftError}</p>}
      {overLimit && !combat && <p role="alert">Limite de {MAX_COMBATANTS} combatentes atingido.</p>}
    </aside>
    <div className="tab-right-column"><div className="tab-content">
      <EncounterCombatTables documentId={documentId} sections={sections} live={!!combat} canConfigure={gm}
        toolbar={!combat&&!!choices.length&&gm?<div className="encounter-combat-buttons"><button type="button" className="button button-small" onClick={()=>{setExcluded(new Set());}}>Incluir todos</button><button type="button" className="button button-small" onClick={()=>{setExcluded(new Set(choices.map(t=>t.id)));}}>Excluir todos</button></div>:undefined}/>
    </div></div>
  </div>;
}
