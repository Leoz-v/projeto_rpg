import { useId, useState } from 'react';
import chroma from 'chroma-js';
import { getColorWithContrast } from '../theme/color-functions';
import { TidyThemeEngine } from '../theme/engine';
import type { ThemeSettings, WorldThemeSetting } from '../theme/types';
import { validateThemeSettings } from '../theme/validation';
import { GoldHeaderUnderline } from '../components/GoldHeaderUnderline';
import { SETTINGS_TARGETS, sheetTypeLabel } from './SettingsEditors';

const rarityLabels: Record<string,string> = { common:'Comum', uncommon:'Incomum', rare:'Raro', veryrare:'Muito raro', legendary:'Lendário', artifact:'Artefato' };
const spellLabels: Record<string,string> = { spell:'Magia', pact:'Pacto', atwill:'À vontade', innate:'Inata', ritual:'Ritual', always:'Sempre preparada' };
const portraitShapeLabels: Record<string,string> = { transparent:'Transparente', round:'Redondo', square:'Quadrado', token:'Token' };
const portraitShapeLabel = (shape: string) => portraitShapeLabels[shape] ?? shape;

function ColorField({ label, value, fallback, onChange }: { label: string; value?: string; fallback?: string; onChange: (value: string | undefined) => void }) {
  const id=useId();
  const color=value || fallback || '';
  const valid=color !== '' && chroma.valid(color);
  const contrast=valid?getColorWithContrast(color):undefined;
  return <div className="form-group">
    <label htmlFor={id}>{label}</label>
    <div className="form-fields">
      <input type="color" aria-label={label+' — seletor'} value={valid?chroma(color).hex().slice(0,7):'#3b3f4a'} style={valid?undefined:{opacity:0.4}} onChange={e=>onChange(e.target.value)} />
      <input id={id} type="text" value={value??''} placeholder={fallback??'Padrão'} aria-invalid={!!value&&!chroma.valid(value)} onChange={e=>onChange(e.target.value || undefined)} />
      {contrast&&<span className="pill pill-small" style={{background:contrast.backgroundColor,color:contrast.foregroundColor}}>Lc {Math.round(contrast.contrastLc)}</span>}
      {value!==undefined&&<button type="button" className="button button-borderless button-icon-only" title="Usar padrão" aria-label={label+' — usar padrão'} onClick={()=>onChange(undefined)}><i className="fas fa-rotate-left" aria-hidden="true" /></button>}
    </div>
  </div>;
}
function BooleanField({label,value,fallback,onChange}: {label:string;value?:boolean;fallback:boolean;onChange:(value:boolean|undefined)=>void}) {
  const id=useId();
  return <div className="form-group"><label htmlFor={id}>{label}</label><div className="form-fields">
    <select id={id} value={value===undefined?'default':String(value)} onChange={e=>onChange(e.target.value==='default'?undefined:e.target.value==='true')}>
      <option value="default">Padrão ({fallback?'Sim':'Não'})</option><option value="true">Sim</option><option value="false">Não</option>
    </select>
  </div></div>;
}
function ResourceField({label,value,fallback,onChange}: {label:string;value?:string;fallback?:string;onChange:(value:string|undefined)=>void}) {
  const id=useId();
  return <div className="form-group"><label htmlFor={id}>{label}</label><div className="form-fields">
    <input id={id} type="text" value={value??''} placeholder={fallback||'Imagem padrão da ficha'} onChange={e=>onChange(e.target.value)} />
    {value!==undefined&&<button type="button" className="button button-borderless button-icon-only" aria-label={label+' — usar padrão'} onClick={()=>onChange(undefined)}><i className="fas fa-rotate-left" /></button>}
  </div></div>;
}
/** No raw CSS or Foundry expressions are evaluated. Validate all overrides
 * before persisting; a blank color inherits the existing palette. */
export function validThemeDraft(draft: Partial<ThemeSettings>): boolean {
  const cleaned=validateThemeSettings(draft);
  return Object.entries(draft).every(([key,value])=>{
    if(value===undefined)return true;
    if(key==='rarityColors'||key==='spellPreparationMethodColors') {
      return Object.keys(value).length===Object.keys(cleaned[key]??{}).length;
    }
    return Object.hasOwn(cleaned,key);
  });
}
export function ThemeSettingsEditor({ draft, defaults, onChange, showActor=true, showItem=true }: {
  draft: Partial<ThemeSettings>; defaults: ThemeSettings; onChange:(next:Partial<ThemeSettings>)=>void; showActor?:boolean; showItem?:boolean;
}) {
  const id=useId();
  const set=<K extends keyof ThemeSettings>(key:K,value:ThemeSettings[K]|undefined)=>{
    const next={...draft}; if(value===undefined)delete next[key];else next[key]=value; onChange(next);
  };
  const setMap=(key:'rarityColors'|'spellPreparationMethodColors',name:string,value:string|undefined)=>{
    const next={...draft[key]};if(value===undefined)delete next[name];else next[name]=value;set(key,next);
  };
  const basic=draft.useBasicTheme??defaults.useBasicTheme;
  const useHeader=draft.useHeaderBackground??defaults.useHeaderBackground;
  return <div className="flexcol">
    <fieldset className="theme-settings">
      <legend>Tema da ficha<GoldHeaderUnderline /></legend>
      <ColorField label="Cor de destaque" value={draft.accentColor} fallback={defaults.accentColor} onChange={v=>set('accentColor',v)} />
      {!basic&&showActor&&<>
        <div className="form-group"><label htmlFor={id}>Formato do retrato</label><div className="form-fields"><select id={id} value={draft.portraitShape??''} onChange={e=>set('portraitShape',TidyThemeEngine.getActorPortraitShapes().find(s=>s===e.target.value))}>
          <option value="">Padrão ({portraitShapeLabel(defaults.portraitShape??'transparent')})</option>{TidyThemeEngine.getActorPortraitShapes().map(shape=><option key={shape} value={shape}>{portraitShapeLabel(shape)}</option>)}
        </select></div></div>
        <BooleanField label="Usar imagem de fundo no cabeçalho" value={draft.useHeaderBackground} fallback={defaults.useHeaderBackground} onChange={v=>set('useHeaderBackground',v)} />
        {useHeader&&<>
          <ResourceField label="Imagem do cabeçalho" value={draft.actorHeaderBackground} fallback={defaults.actorHeaderBackground} onChange={v=>set('actorHeaderBackground',v)} />
          <ColorField label="Cor de fundo do cabeçalho" value={draft.headerBackgroundColor} fallback={defaults.headerBackgroundColor} onChange={v=>set('headerBackgroundColor',v)} />
        </>}
        <ColorField label="Cor do cabeçalho" value={draft.headerColor} fallback={defaults.headerColor} onChange={v=>set('headerColor',v)} />
      </>}
      <BooleanField label="Usar tema básico" value={draft.useBasicTheme} fallback={defaults.useBasicTheme} onChange={v=>{
        const next={...draft}; if(v===undefined){delete next.useBasicTheme;delete next.useHeaderBackground;}else{next.useBasicTheme=v;next.useHeaderBackground=!v;}onChange(next);
      }} />
      {showItem&&<ResourceField label="Imagem da barra lateral do item" value={draft.itemSidebarBackground} fallback={defaults.itemSidebarBackground} onChange={v=>set('itemSidebarBackground',v)} />}
    </fieldset>
    <fieldset><legend>Cores de raridade<GoldHeaderUnderline /></legend>
      {Object.keys({...rarityLabels,...draft.rarityColors}).map(key=><ColorField key={key} label={rarityLabels[key]??key} value={draft.rarityColors?.[key]} fallback={defaults.rarityColors[key]} onChange={v=>setMap('rarityColors',key,v)} />)}
    </fieldset>
    <fieldset><legend>Cores dos métodos de conjuração<GoldHeaderUnderline /></legend>
      {Object.keys({...spellLabels,...draft.spellPreparationMethodColors}).map(key=><ColorField key={key} label={spellLabels[key]??key} value={draft.spellPreparationMethodColors?.[key]} fallback={defaults.spellPreparationMethodColors[key]} onChange={v=>setMap('spellPreparationMethodColors',key,v)} />)}
    </fieldset>
  </div>;
}
export function WorldThemeEditor({ theme, defaults, onSave, onCancel }: {
  theme:WorldThemeSetting; defaults:ThemeSettings; onSave:(theme:WorldThemeSetting)=>void; onCancel:()=>void;
}) {
  const [draft,setDraft]=useState<WorldThemeSetting>(()=>structuredClone(theme));
  const [tab,setTab]=useState<'theme'|'filter'>('theme');
  const [error,setError]=useState('');
  const selected=(category:string,type:string)=>(!draft.documentNames?.length||draft.documentNames.includes(category))&&(!draft.types?.length||draft.types.includes(type));
  const toggle=(category:string,type:string)=>{
    const next=SETTINGS_TARGETS.filter(t=>selected(t.documentName,t.type));
    const filtered=next.some(t=>t.type===type&&t.documentName===category)?next.filter(t=>t.type!==type||t.documentName!==category):[...next,{documentName:category,type}];
    if(!filtered.length){setError('Selecione pelo menos um tipo de ficha.');return;}
    setDraft(prev=>({...prev,documentNames:[...new Set(filtered.map(t=>t.documentName))],types:filtered.map(t=>t.type),filterMode:'basic',filter:undefined}));
    setError('');
  };
  return <section className="world-theme-settings dialog-content-container flexcol">
    <h2 className="world-theme-detail-name">{theme.name||'Tema'}</h2>
    <div className="theme-identity-fields"><label className="form-group"><span>Nome</span><input value={draft.name} onChange={e=>setDraft(prev=>({...prev,name:e.target.value}))} /></label></div>
    {!draft.isWorldDefault&&<div className="tabs-row tab-configuration-tabs"><div className="tidy-tabs item-tabs" role="tablist" aria-label="Tema">
      <button type="button" role="tab" aria-selected={tab==='theme'} className={`tab-option item${tab==='theme'?' active':''}`} onClick={()=>setTab('theme')}>Tema</button>
      <button type="button" role="tab" aria-selected={tab==='filter'} className={`tab-option item${tab==='filter'?' active':''}`} onClick={()=>setTab('filter')}>Filtro</button>
    </div><hr className="golden-fade" /></div>}
    {tab==='theme'?<ThemeSettingsEditor draft={draft.settings} defaults={defaults} onChange={settings=>setDraft(prev=>({...prev,settings}))} />:
      <div className="theme-filter-settings"><div className="form-group stacked"><label>Tipos de ficha</label>
        <div className="form-fields theme-sheet-type-tree">{['Actor','Item'].map(category=><fieldset className="theme-sheet-type-tree-group" key={category}><legend>{category==='Actor'?'Atores':'Itens'}</legend>
          <div className="theme-sheet-type-tree-children">{SETTINGS_TARGETS.filter(t=>t.documentName===category).map(t=><label className="checkbox" key={t.type}><input type="checkbox" checked={selected(category,t.type)} onChange={()=>toggle(category,t.type)} /> {sheetTypeLabel(t.type)}</label>)}</div>
        </fieldset>)}</div>
      </div><p className="hint">Filtros por pasta, compêndio e expressões Foundry não estão disponíveis neste host.</p>
      {(draft.filterMode==='advanced'||!!draft.filter)&&<p role="alert">Este tema contém um filtro Foundry não suportado. Escolha os tipos de ficha para substituí-lo por um filtro básico antes de salvar.</p>}</div>}
    <div className="controls-row flexrow">
      <button type="button" className="button button-secondary" onClick={onCancel}>Cancelar</button>
      <button type="button" className="button button-primary" onClick={()=>{
        if(!draft.name.trim()){setError('Informe um nome.');return;}
        if(!validThemeDraft(draft.settings)){setError('Revise as cores e os caminhos de imagens.');return;}
        if(!draft.isWorldDefault&&(draft.filterMode==='advanced'||draft.filter)){setError('Substitua o filtro Foundry por tipos de ficha.');setTab('filter');return;}
        onSave({...draft,name:draft.name.trim(),settings:validateThemeSettings(draft.settings)});
      }}>Salvar tema</button>
    </div>{error&&<p role="alert">{error}</p>}
  </section>;
}
