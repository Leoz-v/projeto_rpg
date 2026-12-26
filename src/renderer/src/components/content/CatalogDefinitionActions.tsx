import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { DocumentSheetDialog } from '../../tidy/quadrone/applications/Dialogs';
import { TidyContextMenuProvider, useTidyContextMenu } from '../../tidy/quadrone/context-menu/FloatingContextMenu';
import { TidyMenuButton } from '../../tidy/quadrone/context-menu/TidyMenuButton';
import type { TableView } from '../../../../shared/ipc';
import type { ContentKind, ContentPayload, ContentRecord } from '../../../../shared/protocol';
import { useTable, tableSnapshot } from '../../store/table';
import { confirmAction } from '../../store/confirm';
import { ContentSheet, useContentRefs } from './ContentWorkspace';
import { newContentId, contentEditorOf } from './content-kinds';

/** Edit the campaign's effective definition, or clone it as a new private draft. */
export function CatalogDefinitionActions({ kind, definitionId, sourceLabel, sourceImage }: {kind:ContentKind;definitionId:string;sourceLabel?:string|undefined;sourceImage?:string|null|undefined}) {
  const table=useTable();
  if(table.status!=='table'||table.view.info.role!=='gm')return null;
  const {view}=table;
  const access = <DefinitionAccess key={JSON.stringify([view.state.campaign.id,view.info.playerId,kind,definitionId])}
    view={view} kind={kind} definitionId={definitionId} sourceLabel={sourceLabel} sourceImage={sourceImage}/>;
  return kind === 'spell' ? <TidyContextMenuProvider explicitActions>{access}</TidyContextMenuProvider> : access;
}

export function SpellReferenceDefinitionActions({spellId,sourceImage,sourceLabel}:{spellId:string;sourceImage?:string|null|undefined;sourceLabel?:string|undefined}) {
  return <CatalogDefinitionActions kind="spell" definitionId={spellId} sourceImage={sourceImage} sourceLabel={sourceLabel}/>;
}

function DefinitionAccess({view,kind,definitionId,sourceLabel,sourceImage}:{view:TableView;kind:ContentKind;definitionId:string;sourceLabel?:string|undefined;sourceImage?:string|null|undefined}) {
  const [target,setTarget]=useState<{id:string;base?:ContentPayload;sourceImage?:string|undefined}>();
  const {openMenu}=useTidyContextMenu();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const pending=useRef(false);
  const records=Object.values(view.state.content??{});
  const source=records.find(row=>row.kind===kind&&row.definition.id===definitionId&&row.status==='published');
  const editor=contentEditorOf(kind);
  // Hold the original view while editing. A concurrent first revision must
  // trigger the Host conflict check rather than remounting/discarding the draft.
  const base=target?.base;
  const selected:ContentRecord|undefined=base?{...base,id:'catalog:'+kind+':'+base.definition.id,status:'published',revision:0}:
    target?records.find(row=>row.kind===kind&&row.definition.id===target.id):undefined;
  const refs=useContentRefs(view.state.content,selected!==undefined,(view.state.compendiumPackages??[]).map(pkg=>pkg.revision).join(','));
  const stillGm=()=>{
    const table=tableSnapshot();
    return table.status==='table'&&table.view.info.role==='gm'&&table.view.state.campaign.id===view.state.campaign.id&&table.view.info.playerId===view.info.playerId;
  };
  if(!editor)return null;

  async function openEdit(){
    if(pending.current||!stillGm())return;
    if(source){setTarget({id:source.definition.id,...(!source.artwork&&sourceImage?{sourceImage}:{})});return;}
    pending.current=true;setBusy(true);setError('');
    try {
      const result=await window.vtt.contentTemplate({kind,id:definitionId});
      if(!result.ok){setError(result.error.message);return;}
      if(result.value?.kind!==kind){setError('Definição indisponível para edição.');return;}
      if(stillGm())setTarget({id:definitionId,base:result.value,...(sourceImage?{sourceImage}:{})});
    } catch(cause){setError(cause instanceof Error?cause.message:'Falha ao abrir definição.');}
    finally{pending.current=false;setBusy(false);}
  }

  async function clone(){
    if(pending.current||!stillGm())return;
    pending.current=true;setBusy(true);setError('');
    try{
      if(!await confirmAction({title:'Clonar a entrada para homebrew?',detail:'Cria um rascunho separado com novo identificador. A entrada de origem e todas as referências existentes permanecem intactas.',action:'Clonar'})||!stillGm())return;
      const id=newContentId();
      const result=await window.vtt.sendIntent({kind:'content.clone',data:{kind,sourceId:definitionId,id}});
      if(!result.ok){setError(result.error.message);return;}
      if(result.value.status!=='applied'){setError(result.value.status==='rejected'?result.value.message:'Aguardando confirmação do Host.');return;}
      if(stillGm())setTarget({id});
    }catch(cause){setError(cause instanceof Error?cause.message:'Falha ao clonar entrada.');}
    finally{pending.current=false;setBusy(false);}
  }
  const definitionEditor = selected && createPortal(<ContentSheet key={selected.id} view={view} record={selected} editor={editor} refs={refs} sourceImage={target?.sourceImage}
    {...(base?{catalogBase:base,onCatalogSaved:()=>{setTarget({id:definitionId,sourceImage:target.sourceImage});},sourceLabel:sourceLabel??'Catálogo · Edição local'}:{})}
    onClose={()=>{setTarget(undefined);}}/>,document.body);
  // The spell sidebar is for preparation and rules. Put definition commands
  // in the window's existing header actions, with the same menu/keyboard
  // behavior as Quadrone, without hiding essential commands behind a setting.
  if (kind === 'spell') return <>
    <TidyMenuButton tooltip className="header-control" aria-label="Ações da definição da magia" title="Ações da definição da magia"
      disabled={busy||!!target} aria-busy={busy} onClick={event=>{openMenu(event,[
        {id:'edit',label:'Editar entrada',icon:'fas fa-pen',onSelect:()=>{void openEdit();}},
        {id:'clone',label:'Clonar para homebrew',icon:'fas fa-copy',onSelect:()=>{void clone();}},
      ]);}}><i className="fas fa-ellipsis-vertical" aria-hidden="true"/></TidyMenuButton>
    {(error || target&&!selected) && createPortal(<DocumentSheetDialog title="Definição da magia" onClose={()=>{setError('');setTarget(undefined);}}>
      {error && <p role="alert" className="error">{error}</p>}
      {target&&!selected && <p role="status">Aguardando a definição do Host.</p>}
    </DocumentSheetDialog>,document.body)}
    {definitionEditor}
  </>;
  return <section className="tidy-item-reference-editor" aria-label="Definição do compêndio">
    <button type="button" className="button button-secondary" disabled={busy||!!target} onClick={()=>{void openEdit();}}>Editar entrada</button>
    <button type="button" className="button button-secondary" disabled={busy||!!target} onClick={()=>{void clone();}}>Clonar para homebrew</button>
    <p className="hint">Editar mantém a identidade e vale nesta campanha. Clonar cria uma nova entrada.</p>
    {error&&<p role="alert" className="error">{error}</p>}
    {target&&!selected&&<><p role="status">Aguardando a definição do Host.</p><button type="button" className="button button-secondary" onClick={()=>{setTarget(undefined);}}>Fechar</button></>}
    {definitionEditor}
  </section>;
}
