import { visibleItemColumns } from '../../tidy/quadrone/components/TidyItemTable';
import { useResizeWidth } from '../../tidy/quadrone/components/QuadronePrimitives';
import { ACTIVITY_COLUMNS, activityColumnStyle } from '../../tidy/quadrone/sheets/item/activity-columns';
import { spellCastingDisplay } from '../../spell-casting-fields';
import { spellActivityFormula } from '../../../../shared/spell-activity-formula';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { GameIcon } from '../../tidy/quadrone/components/GameIcon';
import { activityIcon } from '../../tidy/quadrone/sheets/item/activity-table-presentation';
import { useTabPanelActive } from '../../tidy/quadrone/components/TidyPersistentTab';
import { useTidyContextMenu, type ContextMenuItem } from '../../tidy/quadrone/context-menu/FloatingContextMenu';
import { TidyMenuButton } from '../../tidy/quadrone/context-menu/TidyMenuButton';
import { TooltipButton } from '../../tidy/quadrone/tooltips/TooltipButton';
import { useTidySettings } from '../../tidy/quadrone/settings/store';
import type { ItemSummary } from '../../../../shared/ipc';
import { referenceChoice } from './references';
import { spellActivityWithoutEffects, spellEffectFields } from './spell-effect-fields';
import { fieldLabel, valueLabel, variantLabel } from './labels';
import { SchemaField } from './SchemaForm';
import { canDuplicateDeclaration, declarationBadge, declarationGroups, declarationIcon, declarationSummaryEntries, declarationSummaryLabel, declarationTitle, declarationValueLabel, initialDeclaration, isDeclarationList, isTextDeclarationUnion, objectVariants, seedDeclarationIds, switchDeclaration } from './declaration-layout';
import { defaultFor, isNullable, isObject, itemsOf, pathKey, resolve, variantIndex, variantsOf, type JsonSchema, type JsonValue, type Path } from './schema-form';

interface DeclarationProps {
  node: JsonSchema; root: JsonSchema; value: JsonValue | undefined;
  change: (value: JsonValue) => void; disabled: boolean;
  issues: ReadonlyMap<string, string[]>; idPrefix: string; path: Path;
}
const EMPTY_DECLARATIONS: readonly JsonValue[] = [];
const allocateIdentity = () => 'decl_' + crypto.randomUUID().replaceAll('-','');
const seed = (value: JsonValue, path: Path) => seedDeclarationIds(value,String(path[path.length-1]),allocateIdentity);
const inputId = (prefix: string, path: Path) => prefix + '-' + path.join('-');
function FieldErrors({issues,path,idPrefix}: Pick<DeclarationProps,'issues'|'path'|'idPrefix'>) {
  const messages=issues.get(pathKey(path));
  return messages?.length?<p className="error schema-error" id={inputId(idPrefix,path)+'-error'}>{messages.join(' · ')}</p>:null;
}

/** Native configuration for actual rule declarations. The same schema supplies
 * the controls, required fields, defaults, references and variant discriminators. */
export function NativeDeclarationEditor(props: DeclarationProps & { label: string; bare?: boolean; omitFields?: readonly string[] }) {
  const {node,root,value,change,disabled,issues,idPrefix,path,label,bare}=props;
  const shape=resolve(node,root);
  if(isDeclarationList(shape,root)) return <DeclarationTable {...props}/>;
  if(isTextDeclarationUnion(shape,root)) return <SchemaField node={{type:'string'}} root={root} value={value} path={path} label={label} issues={issues} idPrefix={idPrefix} onChange={change}/>;
  const structured=objectVariants(shape,root);
  const union=variantsOf(shape,root);
  const structure=structured!==undefined || union.some(variant=>!!variant.properties);
  if(structure&&union.length) {
    const index=variantIndex(union,structured?.discriminator,value);
    const choice=union[index];
    const id=inputId(idPrefix,path)+'-variant';
    const empty=(value===null||value===undefined)&&isNullable(shape);
    return <fieldset disabled={disabled} className="native-declaration-config" aria-label={bare?undefined:label}>
      {!bare&&<legend>{label}</legend>}
      <div className="schema-field definition-kind-row">
        <label htmlFor={id}>{bare?'Tipo':structured?.discriminator==='pick'?'Escolher':'Tipo'}</label>
        <select id={id} value={empty?'':String(index)} aria-invalid={issues.has(pathKey(path))||undefined}
          aria-describedby={issues.has(pathKey(path))?inputId(idPrefix,path)+'-error':undefined}
          onChange={e=>{if(e.target.value===''){change(null);return;}const variant=union[Number(e.target.value)];if(variant) change(seed(switchDeclaration(value,variant,root),path));}}>
          {isNullable(shape)&&<option value="">— nenhum —</option>}
          {union.map((variant,i)=><option key={i} value={i}>{variantLabel(variant,structured?.discriminator,i)}</option>)}
        </select>
      </div>
      <FieldErrors {...props}/>
      {!empty&&choice&&(choice.properties?<DeclarationObject {...props} node={choice} skip={structured?.discriminator} bare suppressRootErrors/>:
        choice.const===undefined?<SchemaField node={choice} root={root} value={value} path={path} label={label} issues={issues} idPrefix={idPrefix} onChange={change}/>:null)}
    </fieldset>;
  }
  if(shape.properties) return <DeclarationObject {...props} node={shape} bare={bare}/>;
  return <SchemaField node={node} root={root} value={value} path={path} label={label} issues={issues} idPrefix={idPrefix} onChange={change} bare={bare}/>;
}

function DeclarationObject({node,root,value,change,disabled,issues,idPrefix,path,label,bare,skip,suppressRootErrors,omitFields}: DeclarationProps & {label:string;bare?:boolean;skip?:string|undefined;suppressRootErrors?:boolean;omitFields?:readonly string[]}) {
  const object=isObject(value)?value:{};
  const equipmentRow = node.properties?.itemId !== undefined && node.properties.quantity !== undefined && node.properties.variantId !== undefined && node.properties.baseItemId !== undefined;
  const itemId = equipmentRow && typeof object.itemId === 'string' ? object.itemId : undefined;
  const [item,setItem] = useState<ItemSummary | null>(null);
  useEffect(() => {
    if (!itemId) return;
    let active = true;
    void window.vtt.searchItems('id:' + itemId).then(result => { if(active) setItem(result.ok ? result.value.find(row => row.id === itemId) ?? null : null); }, () => { if(active) setItem(null); });
    return () => { active = false; };
  }, [itemId]);
  const selected = item?.id === itemId ? item : null;
  return <fieldset className="native-declaration-config" disabled={disabled}>
    {!bare&&<legend>{label}</legend>}
    {declarationGroups(node,root,skip).map(group=>({...group,keys:group.keys.filter(key=>!omitFields?.includes(key))})).filter(group=>group.keys.length>0).map(group=><section className="definition-config-section" key={group.title}>
      <h4 className="definition-config-heading">{group.title}</h4>
      <div className="definition-config-fields">{group.keys.map(key=>{
        const original=node.properties?.[key];
        if(!original) return null;
        const choices = selected ? key === 'variantId' ? selected.variants : key === 'baseItemId' ? selected.bases
          : key === 'spellId' ? selected.variants.find(variant => variant.id === object.variantId)?.spells : undefined : undefined;
        const property=choices?.length ? referenceChoice(choices) : original;
        const child=resolve(property,root);
        const present=Object.hasOwn(object,key);
        const required=node.required?.includes(key)===true;
        const childPath=[...path,key];
        const field=fieldLabel(key);
        const update=(next:JsonValue)=>{
          const nextObject={...object,[key]:next};
          if (equipmentRow && key === 'itemId' && next !== object.itemId) {
            delete nextObject.baseItemId; delete nextObject.variantId; delete nextObject.spellId;
          } else if (equipmentRow && key === 'variantId' && next !== object.variantId) delete nextObject.spellId;
          change(nextObject);
        };
        const remove=()=>{change(Object.fromEntries(Object.entries(object).filter(([name])=>name!==key)));};
        // Optional literal flags are genuine fields, despite having no free value.
        if(child.const!==undefined) {
          if(required) return null;
          if(child.const===true) return <div key={key} className="definition-literal-toggle">
            <label className="check"><input type="checkbox" checked={object[key]===true}
              aria-invalid={issues.has(pathKey(childPath))||undefined} aria-describedby={issues.has(pathKey(childPath))?inputId(idPrefix,childPath)+'-error':undefined}
              onChange={e=>{if(e.target.checked)update(true);else remove();}}/>{field}</label>
            <FieldErrors issues={issues} path={childPath} idPrefix={idPrefix}/>
          </div>;
          return <div className="definition-optional-field" key={key}><span>{field}: {valueLabel(child.const)}</span>
            <TooltipButton type="button" className="button button-secondary" title={(present?'Remover ':'Adicionar ')+field} aria-label={(present?'Remover ':'Adicionar ')+field} onClick={()=>{if(present)remove();else update(seed(initialDeclaration(property,root),childPath));}}>{present?'Remover':'Adicionar'}</TooltipButton></div>;
        }
        if(!present&&!required&&child.default===undefined&&!isDeclarationList(property,root)) return <div className="definition-optional-field" key={key}>
          <span>{field}</span><TooltipButton type="button" className="button button-secondary" title={'Adicionar '+field} aria-label={'Adicionar '+field} onClick={()=>{update(seed(initialDeclaration(property,root),childPath));}}><i className="fas fa-plus" aria-hidden="true"/> Adicionar</TooltipButton>
          <FieldErrors issues={issues} path={childPath} idPrefix={idPrefix}/>
        </div>;
        const complex=['description','note','reminder'].includes(key)||!!child.properties||isDeclarationList(property,root)||variantsOf(child,root).some(variant=>!!variant.properties);
        return <div className={'definition-config-field'+(complex?' definition-config-wide':'')} key={key}>
          <NativeDeclarationEditor node={property} root={root} value={present?object[key]:defaultFor(property,root)} change={update}
            disabled={disabled} path={childPath} label={field} issues={issues} idPrefix={idPrefix}/>
          {!required&&present&&child.default===undefined&&<button type="button" className="link danger schema-remove-optional" aria-label={'Remover '+field} onClick={remove}>Remover</button>}
        </div>;
      })}</div>
    </section>)}
    {!suppressRootErrors&&<FieldErrors issues={issues} path={path} idPrefix={idPrefix}/>}
  </fieldset>;
}

export function DeclarationSummary({value,node,root,field}: {value:JsonValue;node:JsonSchema|undefined;root:JsonSchema;field?:string}) {
  const shape=node&&resolve(node,root);
  if(Array.isArray(value)) {
    const child=shape&&itemsOf(shape);
    if(!value.length) return <span>—</span>;
    return <ul>{value.map((entry,index)=><li key={index}><DeclarationSummary value={entry} node={shape?.prefixItems?.[index]??child} root={root} {...(field?{field}:{})}/></li>)}</ul>;
  }
  if(isObject(value)) {
    const union=shape&&variantsOf(shape,root);
    const unionShape=union?.length?union[variantIndex(union,objectVariants(shape??{},root)?.discriminator,value)]:undefined;
    const props=unionShape?.properties??shape?.properties;
    return <dl className="definition-summary">{declarationSummaryEntries(value).map(([key,entry])=><div key={key}><dt>{declarationSummaryLabel(value,key)}</dt><dd><DeclarationSummary value={entry} node={props?.[key]} root={root} field={key}/></dd></div>)}</dl>;
  }
  return <span>{declarationValueLabel(value,node,root,field)}</span>;
}

/** Expandable Quadrone rows for nested grants, effects, spell parts, options,
 * and item declarations; no Foundry advancement or activity is fabricated. */
export function DeclarationTable({node,root,value,change,disabled,issues,idPrefix,path,preview=false,spellActivities=false,spellCastingTime}: DeclarationProps & {preview?:boolean;spellActivities?:boolean;spellCastingTime?:string | undefined}) {
  const list=Array.isArray(value)?value:EMPTY_DECLARATIONS;
  const schema=resolve(node,root);
  const child=itemsOf(schema);
  const choices=child&&objectVariants(child,root);
  const key=pathKey(path);
  const title=fieldLabel(String(path[path.length-1]));
  const [expanded,setExpanded]=useState<number|null>(null);
  const [adding,setAdding]=useState(false);
  const [epoch,setEpoch]=useState(0);
  const [tableOpen,setTableOpen]=useState(true);
  const tableRef=useRef<HTMLElement>(null);
  const width=useResizeWidth(tableRef);
  const active=useTabPanelActive();
  const {openMenu}=useTidyContextMenu();
  const {useContextMenu}=useTidySettings();
  const editable=!disabled&&!preview&&active;
  const rootFont=typeof document==='undefined'?16:parseFloat(getComputedStyle(document.documentElement).fontSize)||16;
  const actionsWidth=preview?(useContextMenu?2:0):useContextMenu?2:8;
  const columns=spellActivities?visibleItemColumns(ACTIVITY_COLUMNS,width,rootFont,actionsWidth,10):[];
  const wrapActions=(children:ReactNode,header=false)=>spellActivities
    ? <div className={(header?'tidy-table-header-cell header-cell-actions':'tidy-table-cell tidy-table-actions')+' declaration-spell-actions'} style={activityColumnStyle(actionsWidth)}>{children}</div>
    : children;
  const current=useRef({list,change,editable});
  useLayoutEffect(()=>{
    current.current={list,change,editable};
    return ()=>{current.current={list,change,editable:false};};
  },[list,change,editable]);
  const full=schema.maxItems!==undefined&&list.length>=schema.maxItems;
  const mutate=(operation:'move'|'remove'|'duplicate',index:number,row:JsonValue,delta=0)=>{
    const latest=current.current;
    if(!latest.editable||latest.list!==list||latest.list[index]!==row) return;
    const next=[...latest.list];
    if(operation==='move'){
      const destination=index+delta;
      if(destination<0||destination>=next.length)return;
      next.splice(index,1);next.splice(destination,0,row);setExpanded(destination);
    }else if(operation==='remove'){next.splice(index,1);setExpanded(null);}
    else {
      if(full||!canDuplicateDeclaration(row))return;
      next.splice(index+1,0,structuredClone(row));setExpanded(index+1);
    }
    latest.change(next);setEpoch(v=>v+1);
  };
  const add=(variant:JsonSchema)=>{
    if(!editable||full) return;
    change([...list,seed(initialDeclaration(variant,root),path)]);setExpanded(list.length);setAdding(false);
  };
  return <section ref={spellActivities?tableRef:undefined} className={`tidy-table declaration-table${spellActivities?' spell-native-activities':''}`} aria-label={title}>
    <header className="tidy-table-header-row theme-dark">
      <div className="tidy-table-header-cell header-label-cell primary"><h3>{spellActivities?<button type="button" className="unbutton spell-activity-heading" aria-expanded={tableOpen} onClick={()=> { setTableOpen(v=>!v); }}><i className={'fas fa-chevron-'+(tableOpen?'down':'right')} aria-hidden="true"/> Atividades <span className="table-header-count">{list.length}</span></button>:<>{title} <span className="table-header-count">{list.length}</span></>}</h3></div>
      {columns.map(column=><div key={column.key} className="tidy-table-header-cell" data-tidy-column-key={column.key} style={activityColumnStyle(column.widthRems)}>{column.label}</div>)}
      {wrapActions(!preview&&<TooltipButton type="button" className="button button-borderless button-icon-only" title={'Adicionar em '+title} aria-label={'Adicionar em '+title}
        disabled={!editable||!child||full} onClick={()=>{if(!child)return;setTableOpen(true);if(choices)setAdding(v=>!v);else add(child);}}><i className="fas fa-plus" aria-hidden="true"/></TooltipButton>,true)}
    </header>
    {tableOpen&&adding&&editable&&choices&&!full&&<div className="definition-create-row">
      <label>Tipo a adicionar<select aria-label="Tipo a adicionar" value="" onChange={e=>{const variant=choices.variants[Number(e.target.value)];if(e.target.value!==''&&variant)add(variant);}}>
        <option value="">Escolha…</option>{choices.variants.map((variant,i)=><option key={i} value={i}>{variantLabel(variant,choices.discriminator,i)}</option>)}
      </select></label>
      <TooltipButton type="button" className="button button-borderless button-icon-only" title="Cancelar inclusão" aria-label="Cancelar inclusão" onClick={()=>{setAdding(false);}}><i className="fas fa-xmark" aria-hidden="true"/></TooltipButton>
    </div>}
    {tableOpen&&<div className="item-table-body">
      {!list.length&&<p className="empty-state-container">Nenhum item.</p>}
      {list.map((row,index)=>{
        const invalid=[...issues.keys()].some(issue=>issue===key+'.'+String(index)||issue.startsWith(key+'.'+String(index)+'.'));
        const open=expanded===index||invalid;
        const label=declarationTitle(row,child,root,index);
        const badges=declarationBadge(row).filter(badge=>badge!==label);
        const duplicable=!full&&canDuplicateDeclaration(row);
        const values:Record<string,string|undefined>={uses:undefined,time:spellCastingDisplay('castingTime',spellCastingTime),formulas:spellActivityFormula(row)};
        const actions:ContextMenuItem[]=[
          {id:'edit',label:'Editar configuração',icon:'fas fa-pen-to-square',onSelect:()=>{if(current.current.editable&&current.current.list===list)setExpanded(index);}},
          {id:'duplicate',label:duplicable?'Duplicar':full?'Duplicar (limite atingido)':'Duplicar (identificador vinculado)',icon:'fas fa-copy',disabled:!duplicable,onSelect:()=>{mutate('duplicate',index,row);}},
          {id:'up',label:'Subir',icon:'fas fa-arrow-up',disabled:index===0,onSelect:()=>{mutate('move',index,row,-1);}},
          {id:'down',label:'Descer',icon:'fas fa-arrow-down',disabled:index===list.length-1,onSelect:()=>{mutate('move',index,row,1);}},
          {id:'remove',label:'Remover',icon:'fas fa-trash',group:'danger',danger:true,onSelect:()=>{mutate('remove',index,row);}},
        ];
        const menu=(event:Parameters<typeof openMenu>[0])=>{if(current.current.list!==list)return;if(current.current.editable)openMenu(event,actions);else if(preview&&spellActivities)openMenu(event,[{id:'inspect',label:'Ver configuração',icon:'fas fa-eye',onSelect:()=> { setExpanded(index); }}]);};
        return <div className="tidy-table-row-container" key={String(epoch)+':'+String(index)}>
          <div className="tidy-table-row definition-level-row native-declaration-row" onContextMenu={(editable||preview&&spellActivities)&&useContextMenu?menu:undefined}>
            <button type="button" className="unbutton primary item-label text-cell definition-declaration-name" aria-label={label} aria-invalid={invalid||undefined} aria-expanded={open} onClick={()=>{setExpanded(open?null:index);}}>
              {spellActivities?<span className="spell-activity-icon">{isObject(row)&&row.kind==='heal'?<i className="fas fa-heart" aria-hidden="true"/>:<GameIcon name={activityIcon(isObject(row)&&typeof row.kind==='string'?row.kind:'')}/>}</span>:<i className={declarationIcon(row)+' definition-declaration-icon'} aria-hidden="true"/>}
              <span className="definition-declaration-text"><span>{label}</span>{invalid&&<span className="color-text-warning"> · com erro</span>}{badges.length>0&&!spellActivities&&<span className="font-default-small color-text-lighter definition-declaration-meta">{badges.join(' · ')}</span>}</span>{!spellActivities&&<i className={'fas fa-angle-'+(open?'down':'right')} aria-hidden="true"/>}
            </button>
            {columns.map(column=><div key={column.key} className="tidy-table-cell" data-tidy-column-key={column.key} style={activityColumnStyle(column.widthRems)}><span className="truncate" title={column.key==='time'?spellCastingTime:values[column.key]}>{values[column.key]??'—'}</span></div>)}
            {wrapActions(<>{!preview&&<>
              {(!spellActivities||!useContextMenu)&&<><TooltipButton type="button" className="button button-borderless button-icon-only" aria-label={'Subir '+label} title="Subir" disabled={!editable||index===0} onClick={()=>{mutate('move',index,row,-1);}}><i className="fas fa-arrow-up" aria-hidden="true"/></TooltipButton>
              <TooltipButton type="button" className="button button-borderless button-icon-only" aria-label={'Descer '+label} title="Descer" disabled={!editable||index===list.length-1} onClick={()=>{mutate('move',index,row,1);}}><i className="fas fa-arrow-down" aria-hidden="true"/></TooltipButton>
              <TooltipButton type="button" className="button button-borderless button-icon-only" aria-label={'Remover '+label} title="Remover" disabled={!editable} onClick={()=>{mutate('remove',index,row);}}><i className="fas fa-trash" aria-hidden="true"/></TooltipButton></>}
              {useContextMenu?<TidyMenuButton tooltip className="button button-borderless button-icon-only" aria-label={'Opções de '+label} title="Opções" disabled={!editable} onClick={menu}><i className="fas fa-ellipsis-vertical" aria-hidden="true"/></TidyMenuButton>:duplicable&&<TooltipButton type="button" className="button button-borderless button-icon-only" aria-label={'Duplicar '+label} title="Duplicar" disabled={!editable} onClick={()=>{mutate('duplicate',index,row);}}><i className="fas fa-copy" aria-hidden="true"/></TooltipButton>}
            </>}
            {preview&&spellActivities&&useContextMenu&&<TidyMenuButton tooltip className="button button-borderless button-icon-only" aria-label={'Opções de '+label} title="Opções" onClick={menu}><i className="fas fa-ellipsis-vertical" aria-hidden="true"/></TidyMenuButton>}</>)}
          </div>
          {open&&<div className="definition-level-fields">{spellActivities&&<div className="flexrow">{ACTIVITY_COLUMNS.filter(col=>!columns.some(visible=>visible.key===col.key)&&values[col.key]).map(col=><span className="tag" key={col.key}>{col.label}: {values[col.key]}</span>)}</div>}{preview?<DeclarationSummary value={spellActivities?spellActivityWithoutEffects(row):row} node={child} root={root}/>:child&&<NativeDeclarationEditor {...(spellActivities?{omitFields:spellEffectFields(row)}:{})} node={child} root={root} value={row} path={[...path,index]} label={label} bare disabled={disabled} issues={issues} idPrefix={idPrefix}
            change={next=>{if(editable)change(list.map((old,i)=>i===index?next:old));}}/>}</div>}
        </div>;
      })}
    </div>}
    <FieldErrors issues={issues} path={path} idPrefix={idPrefix}/>
  </section>;
}
