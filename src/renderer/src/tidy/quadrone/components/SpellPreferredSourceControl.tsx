import { useState, useRef } from 'react';
import type { TidyCharacterContext } from '../types';
import { editableSpellSourceChoices, spellSourceDraftIntent, spellSourceRows, type SpellSourceDraft } from '../settings/spell-sources';

/** Same revisioned preference as Actor settings. It changes the default for
 * source-neutral casts, never the source of this embedded reference. */
export function SpellPreferredSourceControl({ctx,spellId}: {ctx:TidyCharacterContext;spellId:string}) {
  const [draft,setDraft]=useState<SpellSourceDraft|null>(null);
  const [pending,setPending]=useState(false);
  const [awaiting,setAwaiting]=useState<SpellSourceDraft|null>(null);
  const [error,setError]=useState<string|null>(null);
  const inFlight=useRef(false);
  const current=ctx.character.spellClassSources?.[spellId]??null;
  const rows=spellSourceRows(ctx.sheet.spellcasting,ctx.sheetView.names);
  const row=rows.find(r=>r.id===spellId);
  const options=row?editableSpellSourceChoices(row,ctx.sheetView.spellClassChoices,current??undefined):[];
  const awaitingRefresh=awaiting!==null&&current===awaiting.expectedClassId;
  const value=draft?.classId ?? (draft ? '' : awaitingRefresh ? awaiting?.classId??'' : current??'');
  const intent=draft?spellSourceDraftIntent(ctx.character.id,draft,rows,ctx.sheetView.spellClassChoices,ctx.character.spellClassSources,ctx.canEdit):undefined;
  if(!ctx.canEdit||!row||(!current&&options.length<2))return null;
  const save=async()=>{
    if(!intent||inFlight.current||awaitingRefresh)return;
    inFlight.current=true;setPending(true);setError(null);
    try {
      const problem=await ctx.adapter.dispatch(intent);
      if(problem)setError(problem);
      else {setAwaiting(draft);setDraft(null);}
    } catch {setError('Não foi possível salvar a preferência.');}
    finally {inFlight.current=false;setPending(false);}
  };
  return <div className="flexcol" aria-label="Preferência de conjuração">
    <label>Classe preferida
      <select aria-label="Classe preferida para a magia" value={value} disabled={pending||awaitingRefresh} onChange={e=>{
        setDraft({spellId,expectedClassId:current,classId:e.currentTarget.value||null});setError(null);
      }}>
        <option value="">Automática</option>
        {options.map(option=><option key={option.id} value={option.id} disabled={option.stale}>{option.name}{option.stale?' (indisponível)':''}</option>)}
      </select>
    </label>
    <p className="hint">Usada na conjuração sem origem selecionada; não altera esta origem, a preparação ou o atributo fixo.</p>
    {draft && <div className="flexrow"><button type="button" className="button button-secondary" disabled={!intent||pending} onClick={()=>{void save();}}>Salvar preferência</button>
      <button type="button" className="button button-borderless" disabled={pending} onClick={()=>{setDraft(null);setError(null);}}>Descartar</button></div>}
    {draft&&!intent&&<p role="alert">A origem ou a preferência mudou. Selecione novamente.</p>}
    {awaitingRefresh&&<p role="status">Aguardando atualização da ficha…</p>}
    {error&&<p role="alert">{error}</p>}
  </div>;
}
