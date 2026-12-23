import { useId, useRef, useState } from 'react';
import type { SavedEncounter } from '../../../shared/protocol';
import type { TidyTheme } from '../tidy/quadrone/types';
import { DescriptionControls } from '../tidy/quadrone/components/DescriptionControls';
import { EnrichedNpcDescription, plainNpcDescription } from '../tidy/quadrone/components/NpcBiography';
import { GoldHeaderUnderline } from '../tidy/quadrone/components/GoldHeaderUnderline';
import { useTabPanelActive } from '../tidy/quadrone/components/TidyPersistentTab';
import type { useEncounterAction } from './EncounterManagement';

type Field = 'summary' | 'description';
export interface EncounterDescriptionDraft {
  encounterId: string;
  revision: number;
  field: Field;
  summary: string;
  description: string;
}
const fields = [
  { key: 'summary', label: 'Resumo', icon: 'fa-note-sticky', limit: 1000 },
  { key: 'description', label: 'Descrição', icon: 'fa-book-open', limit: 4000 },
] as const;

/** Tidy's paired summary and full description, using the same escaped text as
 * the NPC biography. The enclosing sheet owns the draft across tab switches. */
export function EncounterDescriptionTab({ encounter, summary, description, theme, draft, setDraft, action, blocked }: {
  encounter: SavedEncounter | undefined;
  summary: string;
  description: string;
  theme: TidyTheme;
  draft: EncounterDescriptionDraft | null;
  setDraft: (value: EncounterDescriptionDraft | null) => void;
  action: ReturnType<typeof useEncounterAction>;
  blocked: boolean;
}) {
  const active = useTabPanelActive();
  const id = useId();
  const input = useRef<HTMLTextAreaElement>(null);
  const [copyError,setCopyError] = useState<string|null>(null);
  const editing = draft?.encounterId === encounter?.id ? draft : null;
  const field = editing && fields.find(f => f.key === editing.field);
  const conflict = !!editing && editing.revision !== encounter?.revision;
  const editable = !!encounter && active && !action.busy && !blocked;
  const change = (key: Field, value: string) => {
    if (editing && editable && !conflict) setDraft({...editing,[key]:value});
  };
  const start = (key: Field) => {
    if (editable && !editing) setDraft({encounterId:encounter.id,revision:encounter.revision,field:key,summary,description});
  };
  const format = (marker: string) => {
    if (!editing || !field || !input.current || !editable || conflict) return;
    const {selectionStart:start,selectionEnd:end}=input.current;
    const value=editing[field.key];
    const next=value.slice(0,start)+marker+value.slice(start,end)+marker+value.slice(end);
    if (next.length > field.limit) return;
    change(field.key,next);
    input.current.focus();
    requestAnimationFrame(()=>input.current?.setSelectionRange(start+marker.length,end+marker.length));
  };
  return <div className="tab-right-column encounter-description-tab"><div className="tab-content">
    {copyError && <p role="alert">{copyError}</p>}
    {editing && field ? <article className="flexible-editor-container singleton encounter-description-editor">
      <h3 className="font-title-small">{field.label}</h3><GoldHeaderUnderline/>
      {conflict && <p role="alert">Encontro alterado. Descarte o rascunho e revise o texto atual.</p>}
      {conflict && <details><summary>Texto atual</summary><EnrichedNpcDescription value={field.key==='summary'?summary:description}/></details>}
      {action.error && <p role="alert">{action.error}</p>}
      <div className="flexrow" role="toolbar" aria-label="Formatação">
        <button type="button" className="button button-secondary" disabled={!editable||conflict} onClick={()=>{format('**');}} aria-label="Negrito"><b>B</b></button>
        <button type="button" className="button button-secondary" disabled={!editable||conflict} onClick={()=>{format('*');}} aria-label="Itálico"><i>I</i></button>
      </div>
      <label htmlFor={id}>{field.label}</label>
      <textarea id={id} ref={input} rows={field.key==='summary'?5:12} maxLength={field.limit} value={editing[field.key]}
        disabled={!editable||conflict} onChange={e=>{change(field.key,e.target.value);}}/>
      <p className="font-label-small color-text-lighter">{editing[field.key].length}/{field.limit} caracteres</p>
      <details><summary>Prévia</summary><EnrichedNpcDescription value={editing[field.key]}/></details>
      <div className="flexrow">
        <button type="button" className="button button-primary" disabled={!editable||conflict||editing.summary===summary&&editing.description===description}
          onClick={()=>{if(editable&&!conflict)void action.run({kind:'encounter.description',data:{encounterId:editing.encounterId,expectedRevision:editing.revision,summary:editing.summary,description:editing.description}}).then(ok=>{if(ok)setDraft(null);});}}>Salvar {field.label.toLocaleLowerCase('pt-BR')}</button>
        <button type="button" disabled={action.busy} onClick={()=>{setDraft(null);}}>Descartar</button>
      </div>
    </article> : fields.map(({key,label,icon})=>{
      const value=key==='summary'?summary:description;
      return <article key={key} className={key==='summary'?'summary-editor-container':'description-editor-container'} data-prop={key}>
        <div className={key+'-editor-title title-underlined'}><h3 className="font-title-small flexrow">
          <i className={'fa-solid '+icon+' flexshrink'} aria-hidden="true"/><span className="flex1">{label}</span>
          <DescriptionControls label={label} value={value} plainText={plainNpcDescription(value)} theme={theme} active={active}
            onError={setCopyError} onEdit={editable?()=>{start(key);}:undefined}/>
        </h3><GoldHeaderUnderline/></div>
        <div className="editor">{value.trim()?<EnrichedNpcDescription value={value}/>:<p className="color-text-lighter">Sem {label.toLocaleLowerCase('pt-BR')} do encontro.</p>}</div>
      </article>;
    })}
    {!encounter&&<p className="hint">Selecione um encontro salvo para editar o texto.</p>}
    {blocked&&!editing&&<p className="hint">Salve ou descarte o outro rascunho antes de editar.</p>}
  </div></div>;
}
