import { useEffect, useRef, useState } from 'react';
import { DocumentSheetDialog } from './Dialogs';
import type { TidyTheme } from '../types';

export interface ChoiceOption<T> { id: string; label: string; value: T }
interface ChoiceProps<T> {
  title: string;
  message?: string;
  options: readonly ChoiceOption<T>[];
  initialTheme?: TidyTheme;
  onClose: () => void;
}

/** Selection is by unique option identity, not by the displayed label. */
export function uniqueChoiceOptions<T>(options: readonly ChoiceOption<T>[]): ChoiceOption<T>[] {
  const counts = new Map<string, number>();
  for (const option of options) counts.set(option.id,(counts.get(option.id) ?? 0)+1);
  return options.filter(option => option.id.trim() !== '' && counts.get(option.id) === 1);
}
export function filterChoiceOptions<T>(options: readonly ChoiceOption<T>[], search: string): ChoiceOption<T>[] {
  const query = search.trim().toLocaleLowerCase();
  return uniqueChoiceOptions(options).filter(option => option.label.toLocaleLowerCase().includes(query));
}
export function selectedChoiceValues<T>(options: readonly ChoiceOption<T>[], ids: ReadonlySet<string>): T[] {
  return uniqueChoiceOptions(options).filter(option => ids.has(option.id)).map(option => option.value);
}
function ChoiceSearch({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return <search className="clearable-input">
    <span className="icon-and-input"><i className="fa-fw fa-solid fa-magnifying-glass" aria-hidden="true" /><input type="text" aria-label="Buscar opções" placeholder="Buscar" value={value} onChange={event=>onChange(event.target.value)} /></span>
    {value && <button type="button" className="unbutton clear-input" aria-label="Limpar busca" onClick={()=>onChange('')}><i className="fas fa-xmark fa-fw" aria-hidden="true" /></button>}
  </search>;
}

/** ChooseOneDialog.svelte: an explicit option resolves; dismissal never resolves a choice. */
export function ChooseOneDialog<T>({ title, message, options, initialTheme, onChoose, onClose }: ChoiceProps<T> & { onChoose: (value: T) => void }) {
  const [search,setSearch] = useState('');
  const completed = useRef(false);
  return <DocumentSheetDialog title={title} initialTheme={initialTheme} hideFooter onClose={onClose}>
    <fieldset>
      {message && <p className="hint">{message}</p>}
      <ChoiceSearch value={search} onChange={setSearch} />
      {filterChoiceOptions(options,search).map(option=><button key={option.id} type="button" className="button" onClick={()=>{
        if (completed.current) return;
        completed.current = true; onChoose(option.value); onClose();
      }}>{option.label}</button>)}
    </fieldset>
  </DocumentSheetDialog>;
}

/** ChooseMultipleDialog.svelte: initially all selected; search never changes selection. */
export function ChooseMultipleDialog<T>({ title, message, options, initialTheme, onChoose, onClose }: ChoiceProps<T> & { onChoose: (values: T[]) => void }) {
  const [search,setSearch] = useState('');
  const [selected,setSelected] = useState<ReadonlySet<string>>(()=>new Set(uniqueChoiceOptions(options).map(option=>option.id)));
  const valid = uniqueChoiceOptions(options);
  const values = selectedChoiceValues(options,selected);
  const allSelected = valid.length > 0 && values.length === valid.length;
  const selectAll = useRef<HTMLInputElement>(null);
  const completed = useRef(false);
  useEffect(()=>{ if(selectAll.current) selectAll.current.indeterminate = values.length > 0 && !allSelected; },[values.length,allSelected]);
  return <DocumentSheetDialog title={title} initialTheme={initialTheme} contentClass="choose-multiple" onClose={onClose}
    footerContent={<div className="button-bar"><button autoFocus type="button" className="button button-primary" disabled={!values.length} onClick={()=>{
      if (completed.current || !values.length) return;
      completed.current = true; onChoose(values); onClose();
    }}><i className="fa-solid fa-check" aria-hidden="true" /> Confirmar</button></div>}>
    <fieldset>
      {message && <h3>{message}</h3>}
      <ChoiceSearch value={search} onChange={setSearch} />
      <div className="flexcol options">
        <label className="select-all-toggle checkbox"><input ref={selectAll} type="checkbox" checked={allSelected} disabled={!valid.length} onChange={event=>setSelected(event.target.checked ? new Set(valid.map(option=>option.id)) : new Set())} /> Selecionar todos</label>
        {filterChoiceOptions(options,search).map(option=><label key={option.id} className="checkbox option"><input type="checkbox" checked={selected.has(option.id)} onChange={event=>{
          const checked=event.target.checked;
          setSelected(previous=>{const next=new Set(previous);if(checked)next.add(option.id);else next.delete(option.id);return next;});
        }} /> {option.label}</label>)}
      </div>
    </fieldset>
  </DocumentSheetDialog>;
}
