import { TooltipButton } from '../tooltips/TooltipButton';
import { useRef, useState } from 'react';
import type { TidyCharacterContext } from '../types';
import { bankedResources, bankedSource, canManageBanked, validBankedSourceChange } from '../settings/banked-inspiration';
import { GoldHeaderUnderline } from './GoldHeaderUnderline';

export function BankedInspirationBadge({ctx}: {ctx:TidyCharacterContext}) {
  const config=ctx.view.state.bankedInspiration;
  const source=bankedSource(config,ctx.character,ctx.sheet.resources);
  const canManage=canManageBanked(config,ctx.canEdit,ctx.isGm);
  const [busy,setBusy]=useState(false);
  const pending=useRef(false);
  const latest=useRef(ctx);latest.current=ctx;
  const scope=JSON.stringify([ctx.view.state.campaign.id,ctx.view.info.playerId,ctx.character.id]);
  if(!source)return null;
  const change=async(direction:'spend'|'restore')=>{
    const current=latest.current;
    if(scope!==JSON.stringify([current.view.state.campaign.id,current.view.info.playerId,current.character.id]))return;
    const live=bankedSource(current.view.state.bankedInspiration,current.character,current.sheet.resources);
    if(!canManageBanked(current.view.state.bankedInspiration,current.canEdit,current.isGm)||pending.current||!live||live.id!==source.id||live.available!==source.available||live.max!==source.max||(direction==='spend'?live.available===0:live.available>=live.max))return;
    pending.current=true;setBusy(true);
    try {
      const error=await current.adapter.dispatch({kind:'banked_inspiration.change',data:{characterId:current.character.id,resourceId:live.id,direction,expectedAvailable:live.available}});
      if(latest.current===current||JSON.stringify([latest.current.view.state.campaign.id,latest.current.view.info.playerId,latest.current.character.id])===scope)latest.current.setErrorBanner(error);
    } catch(cause){if(JSON.stringify([latest.current.view.state.campaign.id,latest.current.view.info.playerId,latest.current.character.id])===scope)latest.current.setErrorBanner(cause instanceof Error?cause.message:String(cause));} finally {pending.current=false;setBusy(false);}
  };
  return <div className="inspiration-badge theme-dark stacked" data-tidy-sheet-part="inspiration-tracker-container" title={source.name+' — '+source.available+'/'+source.max}>
    <TooltipButton type="button" className={'inspiration button button-borderless button-icon-only stacked'+(source.available>0?' inspired':'')} data-tidy-sheet-part="banked-inspiration-value"
      aria-label={`Inspiração acumulada: ${source.available} de ${source.max} — ${source.name}`} onClick={()=>ctx.setDetail({title:'Inspiração acumulada',text:`${source.name}: ${source.available}/${source.max} usos restantes. Este é o recurso da característica, não um novo estoque de Inspiração Heroica.`})}>
      <span className="inspiration-level theme-dark"><span className="level font-data-large color-text-inverse">{source.available}</span></span>
    </TooltipButton>
    {canManage&&<div className="inspiration-controls" data-tidy-sheet-part="banked-inspiration-controls-container">
      <TooltipButton type="button" className="button button-borderless button-icon-only inspiration-control" aria-label="Diminuir inspiração acumulada" data-tidy-sheet-part="banked-inspiration-decrementer" disabled={busy||source.available===0} onClick={()=>void change('spend')}><i className="fas fa-hexagon-minus" aria-hidden="true" /></TooltipButton>
      <TooltipButton type="button" className="button button-borderless button-icon-only inspiration-control" aria-label="Aumentar inspiração acumulada" data-tidy-sheet-part="banked-inspiration-incrementer" disabled={busy||source.available>=source.max} onClick={()=>void change('restore')}><i className="fas fa-hexagon-plus" aria-hidden="true" /></TooltipButton>
    </div>}
  </div>;
}

export function BankedInspirationSourceEditor({ctx}: {ctx:TidyCharacterContext}) {
  const config=ctx.view.state.bankedInspiration;
  const sourceId=config?.sources[ctx.character.id]??'';
  const resources=bankedResources(ctx.sheet.resources);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState<string|null>(null);
  const pending=useRef(false);
  const latest=useRef(ctx);latest.current=ctx;
  const scope=JSON.stringify([ctx.view.state.campaign.id,ctx.view.info.playerId,ctx.character.id]);
  if(!config?.enabled)return null;
  const canManage=canManageBanked(config,ctx.canEdit,ctx.isGm);
  const change=async(id:string)=>{
    const current=latest.current;
    const sameScope=()=>scope===JSON.stringify([latest.current.view.state.campaign.id,latest.current.view.info.playerId,latest.current.character.id]);
    const currentConfig=current.view.state.bankedInspiration;
    if(!sameScope()||pending.current||!canManageBanked(currentConfig,current.canEdit,current.isGm)||(currentConfig?.sources[current.character.id]??'')!==sourceId||!validBankedSourceChange(sourceId,id,current.sheet.resources))return;
    pending.current=true;setBusy(true);setError(null);
    try {const problem=await current.adapter.dispatch({kind:'banked_inspiration.source',data:{characterId:current.character.id,resourceId:id||null}});if(sameScope())setError(problem);}
    catch(cause){if(sameScope())setError(cause instanceof Error?cause.message:String(cause));}
    finally{pending.current=false;setBusy(false);}
  };
  return <fieldset>
    <legend>Inspiração acumulada<GoldHeaderUnderline /></legend>
    <label className="form-group"><span>Fonte de inspiração</span><select aria-label="Fonte de inspiração acumulada" value={sourceId} disabled={!canManage||busy} onChange={e=>void change(e.target.value)}>
      <option value="">Nenhuma</option>
      {sourceId&&!resources.some(r=>r.id===sourceId)&&<option value={sourceId}>Fonte indisponível ({sourceId})</option>}
      {resources.map(r=><option key={r.id} value={r.id}>{r.name} ({r.max})</option>)}
    </select></label>
    <p className="hint">A ficha acompanha os usos do recurso escolhido. Alterar ou remover a fonte não concede usos.</p>
    {!canManage&&<p className="hint">A configuração atual não permite que você gerencie a fonte.</p>}
    {error&&<p role="alert">{error}</p>}
  </fieldset>;
}
