import { CONSUMABLE_SUBTYPES, type ConsumableType } from 'rules-engine/schemas';
import { CONSUMABLE_TYPE_LABEL, CONSUMABLE_SUBTYPE_LABEL } from '../../../../shared/consumable-presentation';
import { useId, useState } from 'react';
import { SpellDefinitionDetails, SpellDefinitionActivities } from './SpellDefinitionTabs';
import { SpellDefinitionEffects } from './SpellDefinitionEffects';
import { DirectItemField, ItemCostFields, ItemRangeFields, ItemDamageFields, ItemProperties, changePhysicalItemField, itemFieldRelevant, DIRECT_ITEM_FIELDS } from './PhysicalItemFields';
import { SheetProse } from '../../tidy/quadrone/components/SheetProse';
import { SheetProseEditor } from '../../tidy/quadrone/components/SheetProseEditor';
import { CollapsibleSheetDescription } from '../../tidy/quadrone/components/CollapsibleSheetDescription';
import { TooltipButton } from '../../tidy/quadrone/tooltips/TooltipButton';
import type { ContentKind } from '../../../../shared/protocol';
import { fieldLabel, valueLabel } from './labels';
import { SchemaField } from './SchemaForm';
import { DeclarationSummary, DeclarationTable, NativeDeclarationEditor } from './NativeDeclarationEditor';
import { initialDeclaration, isDeclarationList } from './declaration-layout';
import { defaultFor, discriminatorOf, isObject, itemsOf, resolve, switchVariant, variantIndex, variantsOf, type JsonObject, type JsonSchema, type JsonValue } from './schema-form';

export type DefinitionTab = 'description' | 'details' | 'activities' | 'advancement' | 'effects';
interface Group { title: string; tab: DefinitionTab; fields: readonly string[] }
const group = (title: string, tab: DefinitionTab, ...fields: string[]): Group => ({ title, tab, fields });
const DESCRIPTIONS = group('Descrição', 'description', 'description', 'chatDescription');
const LEVELS = group('Concessões por nível', 'advancement', 'levels');
const GROUPS: Partial<Record<ContentKind, readonly Group[]>> = {
  species: [group('Características da espécie', 'details', 'creatureType', 'sizes', 'speed'), LEVELS],
  background: [group('Atributos do antecedente', 'details', 'abilityOptions'), LEVELS],
  feat: [group('Características do talento', 'details', 'category', 'repeatable'), group('Pré-requisitos', 'details', 'prerequisite'), group('Concessões do talento', 'advancement', 'grants')],
  class: [group('Dados da classe', 'details', 'hitDie', 'primaryAbilities', 'primaryAbilityMode'), group('Conjuração', 'details', 'spellcasting'), group('Primeira classe e multiclasse', 'advancement', 'startingGrants', 'multiclassGrants'), LEVELS],
  subclass: [group('Classe de origem', 'details', 'classId'), LEVELS],
  spell: [group('Detalhes da magia', 'details', 'level', 'school', 'classes'), group('Conjuração', 'details', 'castingTime', 'range', 'duration', 'components', 'concentration', 'ritual'), group('Suprimentos materiais', 'details', 'materialRequirements'), group('Resolução', 'activities', 'resolution', 'reaction', 'cantripUpgrade'), group('Alvos e área', 'details', 'area'), group('Apresentação no mapa', 'activities', 'animation'), group('Invocação e transformação', 'activities', 'summon', 'shape')],
  item: [group('Dados físicos', 'details', 'weight', 'cost', 'perPurchase', 'rarity'), group('Classificação', 'details', 'category', 'lootType', 'lootSubtype', 'trinket', 'consumable', 'consumableType', 'consumableSubtype'), group('Arma e combate', 'details', 'attackKind', 'damage', 'properties', 'mastery', 'range', 'reach', 'ammunition', 'versatileDice', 'strength'), group('Ferramenta e utilização', 'details', 'ability', 'checkBonus', 'utilize', 'craft', 'focus'), group('Conteúdo e base', 'details', 'contents', 'mount', 'vehicle', 'service', 'base', 'variants'), group('Usos e conjuração', 'activities', 'use', 'activities', 'charges', 'casting', 'summon'), group('Ativação e efeitos', 'effects', 'activation', 'attunement', 'effects')],
};

export function supportsNativeDefinition(kind: ContentKind): boolean { return GROUPS[kind] !== undefined; }

/** The rules schema remains the only field inventory. New fields stay editable
 * in Details without accidentally duplicating, dropping, or inventing data. */
export function definitionGroups(kind: ContentKind, shape: JsonSchema): Group[] {
  const fields = Object.keys(shape.properties ?? {}).filter(key => key !== 'id' && key !== 'name' && key !== 'kind');
  const groups: Group[] = [DESCRIPTIONS, ...(GROUPS[kind] ?? [])].map(entry => ({ ...entry, fields: entry.fields.filter(key => fields.includes(key)) })).filter(entry => entry.fields.length);
  const other = fields.filter(key => !groups.some(entry => entry.fields.includes(key)));
  if (other.length) groups.push(group('Outros detalhes', 'details', ...other));
  return groups;
}
export function definitionShape(root: JsonSchema, draft: JsonValue): JsonSchema {
  const variants = variantsOf(root, root);
  return variants[variantIndex(variants, discriminatorOf(variants), draft)] ?? resolve(root, root);
}
export function replaceDefinitionGroup(draft: JsonValue, fields: readonly string[], changed: JsonValue): JsonObject {
  const source = isObject(draft) ? draft : {};
  const next = Object.fromEntries(Object.entries(source).filter(([key]) => !fields.includes(key)));
  return { ...next, ...(isObject(changed) ? Object.fromEntries(Object.entries(changed).filter(([key]) => fields.includes(key))) : {}) };
}
export function availableProgressionLevels(levels: readonly JsonValue[]): number[] {
  const used = new Set(levels.flatMap(row => isObject(row) && typeof row.level === 'number' ? [row.level] : []));
  return Array.from({length: 20}, (_, i) => i + 1).filter(level => !used.has(level));
}
export function nextProgressionLevel(levels: readonly JsonValue[]): number | undefined { return availableProgressionLevels(levels)[0]; }
interface Props {
  kind: ContentKind; root: JsonSchema; draft: JsonValue; change: (value: JsonValue) => void;
  disabled: boolean; issues: ReadonlyMap<string, string[]>; idPrefix: string; tab: DefinitionTab;
}

const TABLE_FIELDS = new Set(['grants', 'startingGrants', 'multiclassGrants', 'resolution', 'effects', 'variants', 'activities']);
function LevelProgression({ node, root, value, change, disabled, issues, idPrefix, preview = false }: {
  node: JsonSchema; root: JsonSchema; value: JsonValue | undefined; change: (value: JsonValue) => void; disabled: boolean;
  issues: ReadonlyMap<string, string[]>; idPrefix: string; preview?: boolean;
}) {
  const rows = Array.isArray(value) ? value : [];
  const entryNode = itemsOf(resolve(node, root));
  const entrySchema = entryNode && resolve(entryNode, root);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [addingLevel,setAddingLevel]=useState(false);
  const available=availableProgressionLevels(rows);
  const addLevel = (level:number) => {
    if(disabled||preview||!entrySchema||!available.includes(level))return;
    const initial=defaultFor(entrySchema,root);
    if(!isObject(initial))return;
    change([...rows,{...initial,level,grants:[]}]);setExpanded(rows.length);setAddingLevel(false);
  };
  const sorted = rows.map((row, index) => ({row, index})).sort((a,b) =>
    (isObject(a.row) && typeof a.row.level === 'number' ? a.row.level : 0) - (isObject(b.row) && typeof b.row.level === 'number' ? b.row.level : 0));
  return <section className="tidy-table definition-progression" aria-label="Concessões por nível">
    <header className="tidy-table-header-row theme-dark">
      <div className="tidy-table-header-cell header-label-cell primary"><h3>Concessões por nível <span className="table-header-count">{rows.length}</span></h3></div>
      {!preview && <button type="button" className="button button-borderless button-icon-only" aria-label="Adicionar nível" title="Adicionar nível" disabled={disabled || !available.length || !entrySchema} onClick={() => {if(available.length===1){const level=available[0];if(level!==undefined)addLevel(level);}else setAddingLevel(v=>!v);}}><i className="fas fa-plus" aria-hidden="true"/></button>}
    </header>
    {addingLevel&&!preview&&!disabled&&available.length>0&&<div className="definition-create-row"><label>Nível a adicionar
      <select aria-label="Nível a adicionar" value="" onChange={e=>{if(e.target.value!=='')addLevel(Number(e.target.value));}}>
        <option value="">Escolha…</option>{available.map(level=><option key={level} value={level}>{level}</option>)}
      </select></label><button type="button" className="button button-borderless button-icon-only" aria-label="Cancelar inclusão de nível" title="Cancelar inclusão" onClick={()=>{setAddingLevel(false);}}><i className="fas fa-xmark" aria-hidden="true"/></button></div>}
    <div className="item-table-body">
      {!rows.length && <p className="empty-state-container">Nenhuma concessão por nível.</p>}
      {sorted.map(({row,index}) => {
        const grants = isObject(row) && Array.isArray(row.grants) ? row.grants : [];
        const level = isObject(row) && typeof row.level === 'number' ? row.level : undefined;
        const invalid = [...issues.keys()].some(key => key === 'levels.'+String(index) || key.startsWith('levels.'+String(index)+'.'));
        const open = expanded === index || invalid;
        return <div className="tidy-table-row-container" key={index}>
          <div className="tidy-table-row definition-level-row">
            <button className="unbutton primary item-label text-cell" type="button" aria-expanded={open} onClick={() => { setExpanded(open ? null : index); }}>
              <i className={'fas fa-angle-'+(open?'down':'right')} aria-hidden="true"/> Nível {String(level ?? '—')}
              {invalid && <span className="color-text-warning"> · com erro</span>}
            </button>
            <span className="font-data-medium">{grants.length} concessões</span>
            {!preview && <button className="button button-borderless button-icon-only" type="button" disabled={disabled} title="Remover nível" aria-label={'Remover nível '+String(level)} onClick={() => {change(rows.filter((_,i)=>i!==index));setExpanded(null);}}><i className="fas fa-trash" aria-hidden="true"/></button>}
          </div>
          {open && entrySchema && isObject(row) && <div className="definition-level-fields">
            {!preview && entrySchema.properties?.level && <SchemaField node={entrySchema.properties.level} root={root} value={row.level} path={['levels',index,'level']} label="Nível" issues={issues} idPrefix={idPrefix} onChange={next=> { change(rows.map((old,i)=>i===index?{...row,level:next}:old)); }}/>}
            {entrySchema.properties?.grants && <DeclarationTable node={entrySchema.properties.grants} root={root} value={grants} path={['levels',index,'grants']} change={next=> { change(rows.map((old,i)=>i===index?{...row,grants:next}:old)); }} disabled={disabled} issues={issues} idPrefix={idPrefix} preview={preview}/>}
          </div>}
        </div>;
      })}
    </div>
    {issues.get('levels')?.map((message,i)=><p className="error" key={i}>{message}</p>)}
  </section>;
}

function NativeDescription({field='description',value,change,remove,disabled,issues,idPrefix,maxLength,lineParagraphs=false}:{
  field?: 'description' | 'chatDescription'; value:string;change:(value:string)=>void;remove?:()=>void;disabled:boolean;issues:ReadonlyMap<string,string[]>;idPrefix:string;maxLength?:number|undefined;lineParagraphs?:boolean;
}) {
  const [preview,setPreview]=useState(false);
  const id=idPrefix+'-'+field;
  const label=fieldLabel(field);
  const error=issues.get(field)?.join(' · ');
  return <CollapsibleSheetDescription label={label} controls={<TooltipButton type="button" className="button button-secondary" title={preview?'Voltar à edição':'Prévia da descrição'} onClick={()=>{setPreview(value=>!value);}}>{preview?'Editar texto':'Prévia'}</TooltipButton>}>
    <p className="font-default-small color-text-lighter">{field==='description'?'Texto da descrição':'Texto alternativo para compartilhar no chat'}</p>
    {preview ? <div className="editor"><SheetProse value={value} lineParagraphs={lineParagraphs}/></div> : <SheetProseEditor id={id} className="item-description-editor" aria-label={label} rows={field==='description'?9:4}
      value={value} maxLength={maxLength} showPreviewToggle={false} disabled={disabled} aria-invalid={!!error||undefined} aria-describedby={error?id+'-error':undefined}
      onValueChange={change}/>}
    {error&&<p className="error schema-error" id={id+'-error'}>{error}</p>}
    {remove&&<button type="button" className="link danger schema-remove-optional" disabled={disabled} aria-label={'Remover '+label} onClick={remove}>Remover</button>}
  </CollapsibleSheetDescription>;
}

/** Primary fields in semantic Quadrone tabs, schema controls only for the
 * native declaration itself (especially recursive grants and effect variants). */
export function NativeDefinitionFields({kind,root,draft,change,disabled,issues,idPrefix,tab}: Props) {
  const shape=definitionShape(root,draft);
  const source=isObject(draft)?draft:{};
  if(kind==='spell'&&tab==='details')return <SpellDefinitionDetails {...{shape,root,source,change,disabled,issues,idPrefix}}/>;
  if(kind==='spell'&&tab==='activities')return <SpellDefinitionActivities {...{shape,root,source,change,disabled,issues,idPrefix}}/>;
  if(kind==='spell'&&tab==='effects')return <SpellDefinitionEffects {...{shape,root,source,change,disabled,issues,idPrefix}}/>;
  const physical=kind==='item';
  const groups=definitionGroups(kind,shape).filter(entry=>entry.tab===tab).map(entry=>physical&&tab==='details'?{...entry,fields:entry.fields.filter(key=>itemFieldRelevant(source,key)||issues.has(key))}:entry).filter(entry=>entry.fields.length);
  const variants=variantsOf(root,root);
  const discriminator=discriminatorOf(variants);
  return <fieldset className={'content-editor native-definition-fields stack'+(physical?' native-physical-editor':'')} disabled={disabled}>
    {tab==='details'&&discriminator==='kind'&&<label className="definition-kind-row">Tipo
      <select value={variantIndex(variants,discriminator,draft)} onChange={event=>{
        const variant=variants[Number(event.target.value)];
        if(variant) change(switchVariant(source,variant,root));
      }}>{variants.map((variant,index)=><option key={index} value={index}>{valueLabel(variant.properties?.kind?.const)}</option>)}</select>
    </label>}
    {groups.map(entry=>{
      if(entry.fields.length===1&&entry.fields[0]==='levels'&&shape.properties?.levels) return <LevelProgression key={entry.title} node={shape.properties.levels} root={root} value={source.levels} change={next=> { change({...source,levels:next}); }} disabled={disabled} issues={issues} idPrefix={idPrefix}/>;
      const body=<div className={'definition-fields-body'+(physical&&tab==='details'?' native-item-field-grid':'')}>
          {entry.fields.map(key=>{
            const node=shape.properties?.[key];
            if(!node) return null;
            const label=fieldLabel(key);
            const present=Object.hasOwn(source,key);
            const required=shape.required?.includes(key)===true;
            const resolved=resolve(node,root);
            if(physical&&tab==='details') {
              if(!itemFieldRelevant(source,key)&&!issues.has(key))return null;
              if(key==='cost')return <ItemCostFields key={key} source={source} change={change} issues={issues} idPrefix={idPrefix}/>;
              if(key==='range'&&source.kind==='weapon')return <ItemRangeFields key={key} source={source} change={change} issues={issues} idPrefix={idPrefix}/>;
              if(key==='damage'&&source.kind==='weapon')return <ItemDamageFields key={key} node={node} root={root} source={source} change={change} issues={issues} idPrefix={idPrefix}/>;
              if(key==='properties')return <ItemProperties key={key} node={node} root={root} source={source} change={change} issues={issues}/>;
              if(DIRECT_ITEM_FIELDS.has(key)&&(!required||present))return <div key={key} data-item-field={key}><DirectItemField field={key} node={node} root={root} source={source} change={change} issues={issues} idPrefix={idPrefix}/></div>;
            }
            if(key==='consumableType'||key==='consumableSubtype') {
              if(source.consumable!==true) return null;
              const choices=key==='consumableType'?Object.entries(CONSUMABLE_TYPE_LABEL):
                (CONSUMABLE_SUBTYPES[source.consumableType as ConsumableType]??[]).map(value=>[value,CONSUMABLE_SUBTYPE_LABEL[value]]);
              if(!choices.length) return null;
              return <div className="definition-field" key={key} data-item-field={key}><label>{label}
                <select aria-label={label} value={typeof source[key]==='string'?source[key]:''} onChange={event=>{
                  const value=event.target.value;
                  const fields=key==='consumableType'?['consumableType','consumableSubtype']:[key];
                  change({...replaceDefinitionGroup(source,fields,{}),...(value?{[key]:value}:{})});
                }}><option value="">Não declarado</option>{choices.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select>
              </label>{issues.get(key)?.map((message,i)=><p className="error" key={i}>{message}</p>)}</div>;
            }
            if((key==='description'||key==='chatDescription')&&resolved.type==='string'&&(present||required||physical)) return <NativeDescription key={key} lineParagraphs={kind==='spell'} field={key} value={typeof source[key]==='string'?source[key]:''}
              change={next=>{change(physical&&next===''&&!required?replaceDefinitionGroup(source,[key],{}):{...source,[key]:next});}} {...(!required&&present?{remove:()=>{change(replaceDefinitionGroup(source,[key],{}));}}:{})}
              disabled={disabled} issues={issues} idPrefix={idPrefix} maxLength={resolved.maxLength}/>;
            if(TABLE_FIELDS.has(key)||isDeclarationList(node,root)) return <DeclarationTable key={key} node={node} root={root} value={source[key]} path={[key]} change={next=>{change({...source,[key]:next});}} disabled={disabled} issues={issues} idPrefix={idPrefix}/>;
            if(!present&&!required&&resolved.default===undefined) return <div className={'definition-optional-field'+(physical&&tab==='details'?' native-item-field-wide':'')} key={key} data-item-field={key==='cost'?'price':key}>
              <span>{label}</span><button type="button" className="button button-secondary" aria-label={'Adicionar '+label} onClick={()=>{change({...source,[key]:initialDeclaration(node,root)});}}><i className="fas fa-plus" aria-hidden="true"/> Adicionar</button>
              {issues.get(key)?.map((message,i)=><p className="error" key={i}>{message}</p>)}
            </div>;
            return <div className={'definition-field'+(physical&&tab==='details'&&(!!resolved.properties||isDeclarationList(node,root)||['utilize','craft'].includes(key))?' native-item-field-wide':'')} key={key} data-item-field={key==='cost'?'price':key}>
              <NativeDeclarationEditor node={node} root={root} value={present?source[key]:defaultFor(node,root)} path={[key]} label={label}
                disabled={disabled} issues={issues} idPrefix={idPrefix} change={next=>{change(physical?changePhysicalItemField(source,key,next):{...source,[key]:next});}}/>
              {!required&&present&&resolved.default===undefined&&<button type="button" className="link danger schema-remove-optional" aria-label={'Remover '+label} onClick={()=>{change(replaceDefinitionGroup(source,[key],{}));}}>Remover</button>}
            </div>;
          })}
        </div>;
      const advanced=physical&&tab==='details'&&entry.title==='Conteúdo e base';
      const configured=entry.fields.some(key=>{const value=source[key];return Array.isArray(value)?value.length>0:value!==undefined;});
      const invalid=entry.fields.some(key=>[...issues.keys()].some(issue=>issue===key||issue.startsWith(key+'.')));
      return advanced?<details className="tidy-table definition-field-section native-item-advanced" key={entry.title} open={configured||invalid||undefined}>
        <summary className="tidy-table-header-row theme-dark"><h3>Conteúdo, base e opções avançadas</h3></summary>{body}
      </details>:<section className="tidy-table definition-field-section" key={entry.title}>
        <header className="tidy-table-header-row theme-dark"><div className="tidy-table-header-cell header-label-cell primary"><h3>{entry.title}</h3></div></header>{body}
      </section>;
    })}
    {!groups.length&&<p className="empty-state-container">Nenhuma configuração deste tipo.</p>}
  </fieldset>;
}

/** Details already shown in the item header/sidebar need not be repeated. */
export function supplementalDefinitionFields(kind: ContentKind): readonly string[] {
  if(kind === 'item') return ['perPurchase','ammunition','utilize','craft','focus','contents','mount','vehicle','service','trinket','base','variants'];
  if(kind === 'spell') return ['level','school','classes','components','materialRequirements','concentration','ritual','castingTime','range','duration','area'];
  if(kind === 'class') return ['spellcasting'];
  if(kind === 'feat') return ['prerequisite'];
  return [];
}

export function NativeDefinitionPreview({kind,root,draft,tab,include}: Pick<Props,'kind'|'root'|'draft'|'tab'> & {include?: readonly string[]}) {
  const previewId=useId();
  const shape=definitionShape(root,draft);
  const source=isObject(draft)?draft:{};
  if(kind==='spell'&&tab==='details')return <SpellDefinitionDetails {...{shape,root,source}} change={()=>{}} disabled issues={new Map()} idPrefix={previewId} preview/>;
  if(kind==='spell'&&tab==='activities')return <SpellDefinitionActivities {...{shape,root,source}} change={()=>{}} disabled issues={new Map()} idPrefix={previewId} preview/>;
  return <div className="tidy-table-container">{definitionGroups(kind,shape).filter(entry=>entry.tab===tab).map(entry=>({ ...entry, fields:entry.fields.filter(key=>(!include||include.includes(key))&&source[key]!==undefined&&(!include||!Array.isArray(source[key])||source[key].length>0)) })).filter(entry=>entry.fields.length>0).map(entry=>{
    if(entry.fields[0]==='levels'&&shape.properties?.levels) return <LevelProgression key={entry.title} node={shape.properties.levels} root={root} value={source.levels} change={()=>{}} disabled issues={new Map()} idPrefix="preview" preview/>;
    return <section className="tidy-table" key={entry.title}><header className="tidy-table-header-row theme-dark"><div className="tidy-table-header-cell header-label-cell primary"><h3>{entry.title}</h3></div></header>
      <div className="definition-fields-body">{entry.fields.map(key=>{
        const value=source[key];
        if(value===undefined) return null;
        const node=shape.properties?.[key];
        if(node&&(TABLE_FIELDS.has(key)||isDeclarationList(node,root))) return <DeclarationTable key={key} node={node} root={root} value={value} path={[key]} change={()=>{}} disabled issues={new Map()} idPrefix="preview" preview/>;
        return <div key={key} className="definition-preview-field"><strong>{fieldLabel(key)}</strong><DeclarationSummary value={value} node={node} root={root} field={key}/></div>;
      })}</div>
    </section>;
  })}</div>;
}
