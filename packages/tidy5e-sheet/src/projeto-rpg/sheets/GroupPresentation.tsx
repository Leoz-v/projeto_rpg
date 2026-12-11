import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { TidyGroupSheetData } from '../host-api';
import type { PortraitShape, TidyTheme } from '../types';
import { TidyActorPortrait } from '../components/TidyActorPortrait';
import { DescriptionControls } from '../components/DescriptionControls';
import { GoldHeaderUnderline } from '../components/GoldHeaderUnderline';
import { EnrichedNpcDescription } from '../components/NpcBiography';
import { GameIcon } from '../components/GameIcon';
import { groupMemberKind } from './group-member-layout';
import { knownNumber } from './group-statistics';
import { adjacentGroupPace, groupFieldText, groupPresentationUpdate, type GroupPresentationEdit, type GroupPresentationField, type GroupPresentationUpdate } from './group-presentation';

export interface GroupPresentationActions {
  editableFields?: readonly GroupPresentationField[];
  onUpdateField?: (request: GroupPresentationUpdate) => Promise<string | null>;
  onChangePace?: (request: { groupId: string; expectedRevision: number; paceKey: string }) => Promise<string | null>;
  onPlaceMembers?: (groupId: string) => Promise<string | null>;
  onAward?: (groupId: string) => Promise<string | null>;
  onConfigureMovement?: (groupId: string) => void;
}

function canEditField(group: TidyGroupSheetData, isGm: boolean, actions: GroupPresentationActions | undefined, field: GroupPresentationField) {
  return isGm && Number.isSafeInteger(group.revision) && !!actions?.onUpdateField && !!actions.editableFields?.includes(field);
}
function useGroupRequest(onError: (error: string|null)=>void) {
  const pending=useRef(false);
  const [busy,setBusy]=useState(false);
  const run=async (operation:()=>Promise<string|null>) => {
    if(pending.current)return false;
    pending.current=true;setBusy(true);onError(null);
    try { const error=await operation();onError(error);return error===null; }
    catch(error){onError(error instanceof Error?error.message:String(error));return false;}
    finally{pending.current=false;setBusy(false);}
  };
  return {busy,run};
}

function SubtitleLink({className, label, value, onClick}: {className:string;label:ReactNode;value:ReactNode;onClick?:()=>void}) {
  const contents=<><span className="color-text-gold font-label-medium">{label}</span><span className="color-text-default font-data-medium">{value}</span></>;
  return onClick?<button type="button" className={'unbutton '+className} onClick={onClick}>{contents}</button>:<span className={className}>{contents}</span>;
}

function HeaderField({group,field,actions,onError}: {group:TidyGroupSheetData;field:'name'|'xpPool';actions:GroupPresentationActions;onError:(error:string|null)=>void}) {
  const [draft,setDraft]=useState<GroupPresentationEdit|null>(null);
  const {busy,run}=useGroupRequest(onError);
  const current=groupFieldText(group,field);
  const conflict=draft!==null && draft.expectedRevision!==group.revision;
  const update=draft && groupPresentationUpdate(group,draft);
  return <form className={field==='name'?'flex1':'xp-pool flexrow'} onSubmit={e=>{
    e.preventDefault();if(!update||!actions.onUpdateField||busy||conflict)return;
    void run(()=>actions.onUpdateField!(update)).then(ok=>{if(ok)setDraft(null);});
  }}>
    <input type="text" aria-label={field==='name'?'Nome do grupo':'Reserva de XP'} inputMode={field==='xpPool'?'numeric':undefined}
      className={field==='name'?'actor-name flex1 h1':'uninput xp-value'} data-tidy-sheet-part={field==='name'?'actor-name':undefined}
      value={draft?.text??current} disabled={busy} onChange={e=>setDraft(previous=>({field,text:e.target.value,expectedRevision:previous?.expectedRevision??group.revision!}))} />
    {draft && <><button type="submit" className="button button-borderless button-icon-only" aria-label="Salvar" disabled={!update||busy||conflict}><i className="fas fa-check" /></button><button type="button" className="button button-borderless button-icon-only" aria-label="Descartar" disabled={busy} onClick={()=>setDraft(null)}><i className="fas fa-xmark" /></button></>}
    {conflict&&<span role="alert" className="color-text-warning">O grupo foi alterado. Descarte o rascunho.</span>}
  </form>;
}

/** GroupSheet and GroupSubtitle at upstream f4e01c7. Host-defined values only. */
export function GroupHeader({group,isGm,unlocked,portraitShape,actions,onError,onSelectMembers,onSelectInventory,onRest,restDisabled}: {
  group:TidyGroupSheetData;isGm:boolean;unlocked:boolean;portraitShape:PortraitShape;actions?:GroupPresentationActions;onError:(error:string|null)=>void;
  onSelectMembers?:()=>void;onSelectInventory?:()=>void;onRest?:(kind:'short'|'long')=>void;restDisabled:boolean;
}) {
  const {busy,run}=useGroupRequest(onError);
  const characters=group.members.filter(m=>groupMemberKind(m)==='character').length;
  const pace=group.travel?.options.find(o=>o.key===group.travel?.currentKey);
  const previous=adjacentGroupPace(group.travel,-1), next=adjacentGroupPace(group.travel,1);
  const paceIndex=group.travel?.options.findIndex(o=>o.key===group.travel?.currentKey)??-1;
  const canPace=isGm && Number.isSafeInteger(group.revision) && !!actions?.onChangePace;
  const changePace=(key:string)=>{if(canPace)void run(()=>actions!.onChangePace!({groupId:group.id,expectedRevision:group.revision!,paceKey:key}));};
  const copyName=()=>{void Promise.resolve().then(()=>navigator.clipboard.writeText(group.name)).catch(()=>onError('Não foi possível copiar o nome.'));};
  const paceLabel=pace?.label??group.travelPace;
  const speeds=(['land','air','water'] as const).flatMap(key=>{
    const speed=group.travel?.speeds?.[key];
    return speed && knownNumber(speed.value)!==undefined && speed.value>0?[{key,...speed}]:[];
  });
  const labels={land:'Terra',air:'Ar',water:'Água'};
  const hasXp=knownNumber(group.xpPool)!==undefined;
  const showXp=hasXp && ((group.xpPool??0)>0 || unlocked);
  return <div className="sheet-header-content flexrow">
    <div className={'actor-details-container flexcol'+(hasXp?' show-xp':'')}>
      <div className="actor-details-name-row" data-tidy-sheet-part="name-header-row">
        {unlocked && actions && canEditField(group,isGm,actions,'name')?<HeaderField group={group} field="name" actions={actions} onError={onError}/>:<h1 className="actor-name flex1" data-tidy-sheet-part="actor-name" title={group.name}><button type="button" className="unbutton cursor highlight-on-hover" aria-label="Copiar nome do grupo" onClick={copyName}>{group.name}</button></h1>}
      </div>
      <div className="actor-subtitle separated-list" data-tidy-sheet-part="subtitle-row">
        {characters>0&&characters!==group.members.length&&<><SubtitleLink className="members" label={characters===1?'Personagem':'Personagens'} value={characters} onClick={onSelectMembers}/><div className="divider-dot"/></>}
        <SubtitleLink className="members" label={group.members.length===1?'Membro':'Membros'} value={group.members.length} onClick={onSelectMembers}/>
        {knownNumber(group.averageLevel)!==undefined&&<><div className="divider-dot"/><SubtitleLink className="average-level" label="Nível médio" value={group.averageLevel} onClick={onSelectMembers}/></>}
        {group.wealth&&knownNumber(group.wealth.value)!==undefined&&<><div className="divider-dot"/><SubtitleLink className="money" label={<><GameIcon name="coin" className="currency"/>{group.wealth.denomination}</>} value={group.wealth.value.toLocaleString('pt-BR',{maximumFractionDigits:2})} onClick={onSelectInventory}/></>}
        {showXp&&<><div className="divider-dot"/><span className="xp-pool flexrow"><span className="label font-label-medium color-text-gold flexshrink">Reserva de XP</span>
          {unlocked&&actions&&canEditField(group,isGm,actions,'xpPool')?<HeaderField group={group} field="xpPool" actions={actions} onError={onError}/>:<span className="label font-label-medium color-text-default flexshrink">{group.xpPool?.toLocaleString('pt-BR')}</span>}</span></>}
      </div>
      {(paceLabel||speeds.length>0||(unlocked&&isGm&&actions?.onConfigureMovement))&&<div className="actor-subtitle separated-list group-speeds" data-tidy-sheet-part="subtitle-row">
        {paceLabel&&<div className="span separated-list travel-pace">
          {canPace&&<button type="button" className="button button-borderless button-icon-only" aria-label="Reduzir ritmo" disabled={!previous||busy} onClick={()=>previous&&changePace(previous.key)}><i className="fas fa-backward" aria-hidden="true"/></button>}
          <i className={'fa-solid color-text-gold '+(paceIndex===0?'fa-gauge-simple-min':paceIndex>0&&paceIndex===((group.travel?.options.length??0)-1)?'fa-gauge-simple-max':'fa-gauge-simple')} aria-hidden="true"/>
          {canPace&&<button type="button" className="button button-borderless button-icon-only" aria-label="Aumentar ritmo" disabled={!next||busy} onClick={()=>next&&changePace(next.key)}><i className="fas fa-forward" aria-hidden="true"/></button>}
          <div><span className="font-label-medium color-text-gold">Ritmo </span><span className="label font-label-medium color-text-default">{paceLabel}</span></div>
        </div>}
        {speeds.map(speed=><span key={speed.key} className="speed"><span className="color-text-gold font-label-medium">{labels[speed.key]}</span> <span className="color-text-default font-data-medium">{speed.value}</span> <span className="color-text-lighter font-label-medium">{speed.units}</span></span>)}
        {unlocked&&isGm&&actions?.onConfigureMovement&&<span className="config-speeds"><button type="button" className="button button-borderless button-icon-only button-config flexshrink" aria-label="Configurar deslocamento" onClick={()=>actions.onConfigureMovement?.(group.id)}><i className="fas fa-cog"/></button></span>}
      </div>}
      {isGm&&(onRest||actions?.onPlaceMembers||actions?.onAward)&&<div className="sheet-header-actions flexrow" data-tidy-sheet-part="sheet-header-actions-container">
        {actions?.onPlaceMembers&&<button type="button" className="button long-rest button-gold flexshrink" disabled={busy} onClick={()=>void run(()=>actions.onPlaceMembers!(group.id))}><i className="fas fa-street-view" aria-hidden="true"/> Posicionar membros</button>}
        {actions?.onAward&&<button type="button" className="button long-rest button-gold flexshrink" disabled={busy} onClick={()=>void run(()=>actions.onAward!(group.id))}><i className="fas fa-trophy" aria-hidden="true"/> Recompensar</button>}
        {onRest&&<><button type="button" className="button button-gold flexshrink" disabled={restDisabled||busy} onClick={()=>onRest('short')}><i className="fas fa-utensils" aria-hidden="true"/> Descanso curto</button><button type="button" className="button button-gold flexshrink" disabled={restDisabled||busy} onClick={()=>onRest('long')}><i className="fas fa-campground" aria-hidden="true"/> Descanso longo</button></>}
      </div>}
    </div>
    <div className="actor-vitals-container secondary-actor-portrait"><TidyActorPortrait src={group.image??null} name={group.name} shape={portraitShape} isVideo={group.imageIsVideo} placeholderIcon="fas fa-users"/></div>
  </div>;
}

const descriptionFields=[{field:'summary',label:'Resumo',icon:'fa-note-sticky',prop:'system.description.summary',cls:'summary'},{field:'description',label:'Descrição',icon:'fa-notebook',prop:'system.description.full',cls:'description'}] as const;
export function GroupDescriptionTab({group,theme,isGm,actions,active,onError}: {group:TidyGroupSheetData;theme:TidyTheme;isGm:boolean;actions?:GroupPresentationActions;active:boolean;onError:(error:string|null)=>void}) {
  const [draft,setDraft]=useState<GroupPresentationEdit|null>(null);
  const {busy,run}=useGroupRequest(onError);
  useEffect(()=>{if(!isGm||!actions?.onUpdateField)setDraft(null);},[isGm,actions?.onUpdateField]);
  const editing=draft&&canEditField(group,isGm,actions,draft.field)?draft:null;
  const conflict=editing!==null&&editing.expectedRevision!==group.revision;
  const request=editing&&groupPresentationUpdate(group,editing);
  return <div className="tab-right-column"><div className="tab-content">
    {editing?<article className="flexible-editor-container singleton"><form className="flexcol" onSubmit={e=>{
      e.preventDefault();if(!active||!request||!actions?.onUpdateField||busy||conflict)return;
      void run(()=>actions.onUpdateField!(request)).then(ok=>{if(ok)setDraft(null);});
    }}>
      <label>{descriptionFields.find(field=>field.field===editing.field)?.label}<textarea rows={12} value={editing.text} disabled={busy} onChange={e=>setDraft({...editing,text:e.target.value})}/></label>
      {conflict&&<p role="alert">O grupo foi alterado. Descarte o rascunho e revise a versão atual.</p>}
      <div className="flexrow"><button type="submit" className="button button-primary" disabled={!active||busy||!request||conflict}>Salvar</button><button type="button" className="button" disabled={busy} onClick={()=>setDraft(null)}>Descartar</button></div>
    </form></article>:descriptionFields.map(({field,label,icon,prop,cls})=>{
      const value=groupFieldText(group,field);
      const editable=canEditField(group,isGm,actions,field);
      return <article key={field} className={cls+'-editor-container'} data-prop={prop} data-context-menu="descriptions">
        <div className={cls+'-editor-title'}><h3 className="font-title-small flexrow"><i className={'fa-solid '+icon+' flexshrink'} aria-hidden="true"/><span className="flex1">{label}</span>
          <DescriptionControls label={label} value={value} theme={theme} active={active} onError={onError} onEdit={editable?()=>setDraft({field,text:value,expectedRevision:group.revision!}):undefined}/>
        </h3><GoldHeaderUnderline/></div>
        <div className="editor" data-target={prop}>{value.trim()?<EnrichedNpcDescription value={value}/>:<p className="font-default-small color-text-lighter">{field==='summary'&&group.summary===undefined?'Resumo não informado pelo Host.':'Sem '+label.toLocaleLowerCase('pt-BR')+'.'}</p>}</div>
      </article>;
    })}
  </div></div>;
}
