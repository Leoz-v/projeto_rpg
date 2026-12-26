import { useState } from 'react';
import { SpellComponentGrid, SpellDetailSection, SpellDetailValue } from '../../tidy/quadrone/sheets/item/SpellDetailsLayout';
import { SchemaField } from './SchemaForm';
import { SpellTargetAreaFields } from './SpellTargetAreaFields';
import { SpellCastingField } from './SpellCastingFields';
import { changeDurationConcentration } from '../../spell-casting-fields';
import { DeclarationSummary, DeclarationTable, NativeDeclarationEditor } from './NativeDeclarationEditor';
import { initialDeclaration } from './declaration-layout';
import { fieldLabel } from './labels';
import { isObject, itemsOf, resolve, type JsonObject, type JsonSchema, type JsonValue } from './schema-form';

interface Props {
  shape: JsonSchema; root: JsonSchema; source: JsonObject; change: (value:JsonValue)=>void;
  disabled:boolean; issues:ReadonlyMap<string,string[]>; idPrefix:string; preview?:boolean;
}
const fieldsInOtherTabs=new Set(['id','name','kind','description','chatDescription','resolution','reaction','cantripUpgrade','animation','summon','shape']);
const handledDetails=new Set(['level','school','classes','components','materialRequirements','concentration','ritual','castingTime','range','duration','area']);

function SpellMaterialRows({shape,root,source,change,disabled,issues,idPrefix,preview=false}:Props) {
  const [epoch,setEpoch]=useState(0);
  const node=shape.properties?.materialRequirements;
  if(!node)return null;
  const schema=resolve(node,root);
  const child=itemsOf(schema);
  const rowSchema=child&&resolve(child,root);
  const list=Array.isArray(source.materialRequirements)?source.materialRequirements:[];
  if(!rowSchema||preview&&!list.length)return null;
  const update=(next:JsonValue[])=> { change({...source,materialRequirements:next}); };
  const add=()=>{
    const draft=initialDeclaration(rowSchema,root);
    if(isObject(draft)){update([...list,{...draft,itemId:'',quantity:1,costGp:0,consumed:false}]);setEpoch(v=>v+1);}
  };
  return <div className="spell-material-requirements" role="region" aria-label="Suprimentos materiais">
    <div className="spell-material-header"><span className="spell-detail-label">Suprimentos materiais{list.length>0&&' ('+String(list.length)+')'}</span>
      {!preview&&<button type="button" className="button button-borderless button-icon-only" aria-label="Vincular suprimento" title="Vincular item do estoque" disabled={disabled||list.length>=(schema.maxItems??8)} onClick={add}><i className="fas fa-plus" aria-hidden="true"/></button>}
    </div>
    {list.map((value,index)=>{
      const row=isObject(value)?value:{};
      const field=(key:string,label:string)=>{const property=rowSchema.properties?.[key];return property?<SchemaField node={property} root={root} value={row[key]} path={['materialRequirements',index,key]} label={label} issues={issues} idPrefix={idPrefix} onChange={next=> { update(list.map((old,i)=>i===index?{...row,[key]:next}:old)); }}/>:null;};
      return <fieldset className="spell-material-row" disabled={disabled||preview} key={String(epoch)+':'+String(index)} aria-label={'Suprimento '+String(index+1)}>
        <div className="spell-material-item">{field('itemId','Item do estoque')}{!preview&&<button type="button" className="button button-borderless button-icon-only" aria-label={'Remover suprimento '+String(index+1)} title="Remover vínculo" onClick={()=>{update(list.filter((_,i)=>i!==index));setEpoch(v=>v+1);}}><i className="fas fa-trash" aria-hidden="true"/></button>}</div>
        <div className="spell-material-numbers">{field('quantity','Qtd.')}{field('costGp','Valor mín. (PO)')}{field('consumed','Consumido')}</div>
        {issues.get('materialRequirements.'+String(index))?.map((message,i)=><p className="error" key={i}>{message}</p>)}
      </fieldset>;
    })}
    {issues.get('materialRequirements')?.map((message,i)=><p className="error" key={i}>{message}</p>)}
  </div>;
}

function OptionalSpellField({field,shape,root,source,change,disabled,issues,idPrefix,preview}: Props & {field:string}) {
  const node=shape.properties?.[field];
  if(!node)return null;
  const label=fieldLabel(field);
  const value=source[field];
  const remove=()=> { change(Object.fromEntries(Object.entries(source).filter(([key])=>key!==field))); };
  if(preview) return value===undefined?null:<div className="spell-option-preview"><strong>{label}</strong><DeclarationSummary value={value} node={node} root={root} field={field}/></div>;
  return <div className="spell-optional-field" data-item-field={field}>
    {value===undefined?<div className="spell-optional-row"><span>{label}</span><button type="button" className="button button-secondary" disabled={disabled} aria-label={'Adicionar '+label} onClick={()=> { change({...source,[field]:initialDeclaration(node,root)}); }}><i className="fas fa-plus" aria-hidden="true"/> Adicionar</button></div>:
      <><NativeDeclarationEditor node={node} root={root} value={value} path={[field]} label={label} change={next=> { change({...source,[field]:next}); }} disabled={disabled} issues={issues} idPrefix={idPrefix}/>
        {!shape.required?.includes(field)&&<button type="button" className="link danger schema-remove-optional" disabled={disabled} aria-label={'Remover '+label} onClick={remove}>Remover</button>}</>}
    {issues.get(field)?.map((message,i)=><p className="error" key={i}>{message}</p>)}
  </div>;
}

/** Native spell details are real schema fields, not generic cards or Foundry document properties. */
export function SpellDefinitionDetails(props:Props) {
  const {shape,root,source,change,disabled,issues,idPrefix,preview=false}=props;
  const locked=disabled||preview;
  const components=isObject(source.components)?source.components:{};
  const componentNode=shape.properties?.components&&resolve(shape.properties.components,root);
  const material=Object.hasOwn(components,'material');
  const requirements=Array.isArray(source.materialRequirements)?source.materialRequirements:[];
  const field=(key:string,label=fieldLabel(key))=>{const node=shape.properties?.[key];return node?<div className="spell-schema-row" data-item-field={key}><SchemaField node={node} root={root} value={source[key]} path={[key]} label={label} issues={issues} idPrefix={idPrefix} onChange={next=> { change({...source,[key]:next}); }}/></div>:null;};
  const check=(key:'verbal'|'somatic',label:string)=><label><input type="checkbox" checked={components[key]===true} onChange={e=> { change({...source,components:{...components,[key]:e.target.checked}}); }}/>{label}</label>;
  const flag=(key:'concentration'|'ritual',label:string)=><label title={key==='concentration'&&source.duration==='Instantaneous'?'Escolha uma duração não instantânea para exigir concentração.':undefined}><input type="checkbox" disabled={key==='concentration'&&source.duration==='Instantaneous'&&source.concentration!==true} checked={source[key]===true} onChange={e=> { const checked=e.target.checked; change({...source,[key]:checked,...(key==='concentration'&&typeof source.duration==='string'?{duration:changeDurationConcentration(source.duration,checked)}:{})}); }}/>{label}</label>;
  const materialToggle=(on:boolean)=>{
    if(!on&&requirements.length)return;
    const next={...components};
    if(on)next.material='';else delete next.material;
    change({...source,components:next});
  };
  const extra=Object.keys(shape.properties??{}).filter(key=>!fieldsInOtherTabs.has(key)&&!handledDetails.has(key));
  return <div className="spell-details-layout">
    <SpellDetailSection title="Detalhes da magia">
      <fieldset disabled={locked} className="spell-field-controls">
        <div className="spell-schema-row"><div className="schema-field"><label htmlFor={idPrefix+'-level'}>Círculo da magia</label><select id={idPrefix+'-level'} value={typeof source.level==='number'?String(source.level):''} aria-invalid={issues.has('level')||undefined} aria-describedby={issues.has('level')?idPrefix+'-level-error':undefined} onChange={e=> { change({...source,level:Number(e.target.value)}); }}>
          {Array.from({length:10},(_,i)=><option key={i} value={i}>{i===0?'Truque':String(i)+'º círculo'}</option>)}
        </select>{issues.has('level')&&<p className="error" id={idPrefix+'-level-error'}>{issues.get('level')?.join(' · ')}</p>}</div></div>
        {field('school','Escola de magia')}
        <SpellComponentGrid>
          {check('verbal','Verbal')}{check('somatic','Somático')}
          <label title={requirements.length?'Remova os suprimentos vinculados antes de desmarcar':''}><input type="checkbox" checked={material} disabled={requirements.length>0} onChange={e=> { materialToggle(e.target.checked); }}/>Material</label>
          {flag('concentration','Concentração')}{flag('ritual','Ritual')}
        </SpellComponentGrid>
        {material&&componentNode?.properties?.material&&<div className="spell-material-input"><SchemaField node={componentNode.properties.material} root={root} value={components.material} path={['components','material']} label="Componente material" issues={issues} idPrefix={idPrefix} onChange={next=> { change({...source,components:{...components,material:next}}); }}/></div>}
        {['components','components.verbal','components.somatic','concentration','ritual'].flatMap(key=>(issues.get(key)??[]).map((message,i)=><p className="error" key={key+String(i)}>{message}</p>))}
        {!preview&&shape.properties?.classes&&<SchemaField node={shape.properties.classes} root={root} value={source.classes} path={['classes']} label="Classes" issues={issues} idPrefix={idPrefix} onChange={next=> { change({...source,classes:next}); }}/>}
      </fieldset>
      {(material||requirements.length>0||issues.has('materialRequirements'))&&<SpellMaterialRows {...props}/>}
      {preview&&Array.isArray(source.classes)&&source.classes.length>0&&shape.properties?.classes&&<SpellDetailValue label="Classes" value={<DeclarationSummary value={source.classes} node={shape.properties.classes} root={root} field="classes"/>}/>}
    </SpellDetailSection>
    <SpellDetailSection title="Conjuração">
      <fieldset disabled={locked} className="spell-field-controls">{(['castingTime','range','duration'] as const).map(key=><SpellCastingField key={key} field={key} label={key==='range'?'Alcance':fieldLabel(key)} id={idPrefix+'-'+key} value={typeof source[key]==='string'?source[key]:''} change={next=> { change({...source,[key]:next,...(key==='duration'&&next==='Instantaneous'?{concentration:false}:{})}); }} disabled={locked} preview={preview} concentration={source.concentration===true} issues={issues.get(key)}/>)}</fieldset>
    </SpellDetailSection>
    <SpellTargetAreaFields {...props}/>
    {extra.length>0&&<SpellDetailSection title="Outros detalhes">{extra.map(key=><OptionalSpellField key={key} {...props} field={key}/>)}</SpellDetailSection>}
  </div>;
}
export function SpellDefinitionActivities(props:Props) {
  const {shape,root,source,change,disabled,issues,idPrefix,preview=false}=props;
  const fields=['reaction','cantripUpgrade','animation','summon','shape'].filter(key=>shape.properties?.[key]&&(!preview||source[key]!==undefined));
  const configured=fields.some(key=>source[key]!==undefined||[...issues.keys()].some(issue=>issue===key||issue.startsWith(key+'.')));
  return <div className="spell-activities-layout">
    <p className="hint">Configure condições, bônus, efeitos por círculo e duração na aba Efeitos.</p>
    {shape.properties?.resolution&&<DeclarationTable node={shape.properties.resolution} root={root} value={source.resolution} path={['resolution']} change={next=> { change({...source,resolution:next}); }} disabled={disabled} issues={issues} idPrefix={idPrefix} preview={preview} spellActivities spellCastingTime={typeof source.castingTime==='string'?source.castingTime:undefined}/>}
    {!!fields.length&&<details className="spell-advanced-activities" open={configured||undefined}><summary>Configuração adicional da magia</summary><div className="spell-advanced-body">
      {fields.map(key=><OptionalSpellField key={key} {...props} field={key}/>)}
    </div></details>}
  </div>;
}
