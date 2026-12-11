import {useState} from 'react';
import {useTidySettingsStore} from '../settings/store';
import type {GlobalCustomSectionSetting} from '../settings/types';

const supportedTabs=[{id:'inventory',label:'Inventário'},{id:'spellbook',label:'Magias'},{id:'features',label:'Características'}] as const;
export function GlobalSectionsEditor(){
  const store=useTidySettingsStore();
  const read=()=>store.get('globalCustomSections');
  const [rows,setRows]=useState(()=>structuredClone(read()));
  const [baseline,setBaseline]=useState(()=>JSON.stringify(read()));
  const [name,setName]=useState('');
  const [message,setMessage]=useState('');
  const patch=(index:number,change:Partial<GlobalCustomSectionSetting>)=>{setRows(previous=>previous.map((row,i)=>i===index?{...row,...change}:row));setMessage('');};
  const reload=()=>{setRows(structuredClone(read()));setBaseline(JSON.stringify(read()));setMessage('');};
  const validName=name.trim();
  const canAdd=validName.length>0&&validName.length<=512&&!rows.some(row=>row.section.trim()===validName);
  const add=()=>{if(!canAdd)return;setRows(previous=>[...previous,{section:validName,showWhenEmpty:false,showWhenEmptyFilters:{character:supportedTabs.map(tab=>tab.id)}}]);setName('');setMessage('');};
  const save=()=>{
    if(JSON.stringify(read())!==baseline){setMessage('As seções mudaram. Desfaça para carregar a versão atual.');return;}
    const names=rows.map(row=>row.section.trim());
    if(names.some(name=>!name||name.length>512)||new Set(names).size!==names.length){setMessage('Use nomes de seção únicos e não vazios.');return;}
    store.set('globalCustomSections',rows.map(row=>({...row,section:row.section.trim()})));reload();setMessage('Seções salvas.');
  };
  return <div className="dialog-content-container flexcol">
    <h2>Seções personalizadas globais</h2>
    <p className="settings-description">Nomes disponíveis no seletor de seção deste jogador nesta campanha. As seções vazias são exibidas nas abas compatíveis; excluir uma definição não remove atribuições existentes.</p>
    <form className="flexrow" onSubmit={event=>{event.preventDefault();add();}}><input aria-label="Nome da nova seção" value={name} maxLength={512} onChange={event=>setName(event.target.value)} placeholder="Nova seção"/><button type="submit" className="button button-primary" disabled={!canAdd}>Adicionar</button></form>
    <section className="settings-form-section flexcol">
      {rows.map((row,index)=><fieldset key={index} className="flexcol">
        <legend>{row.section}</legend>
        <div className="flexrow"><input aria-label={'Nome da seção '+(index+1)} value={row.section} maxLength={512} onChange={event=>patch(index,{section:event.target.value})}/><button type="button" className="button button-borderless button-icon-only" aria-label={'Excluir definição '+row.section} onClick={()=>{setRows(previous=>previous.filter((_,i)=>i!==index));setMessage('');}}><i className="fas fa-trash" aria-hidden="true"/></button></div>
        <label className="checkbox"><input type="checkbox" checked={row.showWhenEmpty} onChange={event=>patch(index,{showWhenEmpty:event.target.checked})}/> Exibir quando vazia</label>
        {row.showWhenEmpty&&<div className="flexrow">{supportedTabs.map(tab=>{
          const filters=row.showWhenEmptyFilters,existing=filters.character;
          const all=!Object.keys(filters).length||existing?.length===0;
          const checked=all||!!existing?.includes(tab.id);
          return <label key={tab.id} className="checkbox"><input type="checkbox" checked={checked} onChange={event=>{
            const current=all?supportedTabs.map(tab=>tab.id):[...(existing??[])];
            const next=event.target.checked?[...new Set([...current,tab.id])]:current.filter(id=>id!==tab.id);
            const updated={...filters,character:next};
            // An empty character filter means all tabs upstream. Use a disabled
            // flag instead if no supported or retained tab remains.
            if(!next.length){delete (updated as Record<string,string[]>).character;if(!Object.keys(updated).length){patch(index,{showWhenEmpty:false,showWhenEmptyFilters:{character:supportedTabs.map(tab=>tab.id)}});return;}}
            patch(index,{showWhenEmptyFilters:updated});
          }}/> {tab.label}</label>;
        })}</div>}
      </fieldset>)}
    </section>
    <div className="controls-row flexrow"><button type="button" className="button button-secondary" onClick={reload}>Desfazer</button><button type="button" className="button button-primary" onClick={save}>Salvar seções</button></div>
    {message&&<p role="status">{message}</p>}
  </div>;
}
