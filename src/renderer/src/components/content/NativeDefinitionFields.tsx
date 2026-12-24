import { useState } from 'react';
import type { ContentKind } from '../../../../shared/protocol';
import { fieldLabel, valueLabel } from './labels';
import { SchemaField, itemSummary } from './SchemaForm';
import { defaultFor, discriminatorOf, isObject, itemsOf, resolve, switchVariant, variantIndex, variantsOf, type JsonObject, type JsonSchema, type JsonValue } from './schema-form';

export type DefinitionTab = 'description' | 'details' | 'activities' | 'advancement' | 'effects';
interface Group { title: string; tab: DefinitionTab; fields: readonly string[] }
const group = (title: string, tab: DefinitionTab, ...fields: string[]): Group => ({ title, tab, fields });
const DESCRIPTIONS = group('Descrição', 'description', 'description');
const LEVELS = group('Concessões por nível', 'advancement', 'levels');
const GROUPS: Partial<Record<ContentKind, readonly Group[]>> = {
  species: [group('Características da espécie', 'details', 'creatureType', 'sizes', 'speed'), LEVELS],
  background: [group('Atributos do antecedente', 'details', 'abilityOptions'), LEVELS],
  feat: [group('Características do talento', 'details', 'category', 'repeatable'), group('Pré-requisitos', 'details', 'prerequisite'), group('Concessões do talento', 'advancement', 'grants')],
  class: [group('Dados da classe', 'details', 'hitDie', 'primaryAbilities', 'primaryAbilityMode'), group('Conjuração', 'details', 'spellcasting'), group('Primeira classe e multiclasse', 'advancement', 'startingGrants', 'multiclassGrants'), LEVELS],
  subclass: [group('Classe de origem', 'details', 'classId'), LEVELS],
  spell: [group('Detalhes da magia', 'details', 'level', 'school', 'classes'), group('Conjuração', 'details', 'castingTime', 'range', 'duration', 'components', 'concentration', 'ritual'), group('Resolução', 'activities', 'resolution', 'reaction', 'cantripUpgrade'), group('Área e apresentação no mapa', 'activities', 'area', 'animation'), group('Invocação e transformação', 'activities', 'summon', 'shape')],
  item: [group('Dados físicos', 'details', 'weight', 'cost', 'perPurchase', 'rarity'), group('Propriedades e utilização', 'details', 'category', 'attackKind', 'properties', 'mastery', 'range', 'ammunition', 'damage', 'versatileDice', 'strength', 'ability', 'utilize', 'craft', 'focus', 'contents', 'mount', 'vehicle', 'service', 'trinket', 'base', 'variants'), group('Usos e conjuração', 'activities', 'consumable', 'use', 'charges', 'casting', 'summon'), group('Ativação e efeitos', 'effects', 'activation', 'attunement', 'effects')],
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
export function nextProgressionLevel(levels: readonly JsonValue[]): number | undefined {
  const used = new Set(levels.flatMap(row => isObject(row) && typeof row.level === 'number' ? [row.level] : []));
  return Array.from({length: 20}, (_, i) => i + 1).find(level => !used.has(level));
}
interface Props {
  kind: ContentKind; root: JsonSchema; draft: JsonValue; change: (value: JsonValue) => void;
  disabled: boolean; issues: ReadonlyMap<string, string[]>; idPrefix: string; tab: DefinitionTab;
}

const TABLE_FIELDS = new Set(['grants', 'startingGrants', 'multiclassGrants', 'resolution', 'effects', 'variants']);
function DeclarationTable({ node, root, value, change, disabled, issues, idPrefix, path, preview = false }: {
  node: JsonSchema; root: JsonSchema; value: JsonValue | undefined; change: (value: JsonValue) => void; disabled: boolean;
  issues: ReadonlyMap<string, string[]>; idPrefix: string; path: readonly (string | number)[]; preview?: boolean;
}) {
  const list = Array.isArray(value) ? value : [];
  const schema = resolve(node, root);
  const child = itemsOf(schema);
  const key = path.join('.');
  const title = fieldLabel(String(path[path.length-1]));
  const [expanded, setExpanded] = useState<number | null>(null);
  const move = (index: number, delta: number) => {
    const destination = index + delta;
    if (disabled || destination < 0 || destination >= list.length) return;
    const next = [...list];
    const [row] = next.splice(index,1);
    if (row === undefined) return;
    next.splice(destination,0,row); change(next); setExpanded(destination);
  };
  return <section className="tidy-table declaration-table" aria-label={title}>
    <header className="tidy-table-header-row theme-dark">
      <div className="tidy-table-header-cell header-label-cell primary"><h3>{title} <span className="table-header-count">{list.length}</span></h3></div>
      {!preview && <button type="button" className="button button-borderless button-icon-only" title={'Adicionar em '+title} aria-label={'Adicionar em '+title}
        disabled={disabled || !child || (schema.maxItems !== undefined && list.length >= schema.maxItems)} onClick={() => {if(child){change([...list,defaultFor(child,root)]);setExpanded(list.length);}}}><i className="fas fa-plus" aria-hidden="true"/></button>}
    </header>
    <div className="item-table-body">
      {!list.length && <p className="empty-state-container">Nenhum item.</p>}
      {list.map((row,index)=>{
        const invalid=[...issues.keys()].some(issue=>issue===key+'.'+String(index)||issue.startsWith(key+'.'+String(index)+'.'));
        const open=expanded===index||invalid;
        const label=itemSummary(row,index);
        return <div className="tidy-table-row-container" key={index}>
          <div className="tidy-table-row definition-level-row">
            <button type="button" className="unbutton primary item-label text-cell" aria-expanded={open} onClick={()=> { setExpanded(open?null:index); }}><i className={'fas fa-angle-'+(open?'down':'right')} aria-hidden="true"/>{label}{invalid&&<span className="color-text-warning"> · com erro</span>}</button>
            {!preview&&<>
              <button type="button" className="button button-borderless button-icon-only" aria-label={'Subir '+label} title="Subir" disabled={disabled||index===0} onClick={()=> { move(index,-1); }}><i className="fas fa-arrow-up" aria-hidden="true"/></button>
              <button type="button" className="button button-borderless button-icon-only" aria-label={'Descer '+label} title="Descer" disabled={disabled||index===list.length-1} onClick={()=> { move(index,1); }}><i className="fas fa-arrow-down" aria-hidden="true"/></button>
              <button type="button" className="button button-borderless button-icon-only" aria-label={'Remover '+label} title="Remover" disabled={disabled} onClick={()=>{change(list.filter((_,i)=>index!==i));setExpanded(null);}}><i className="fas fa-trash" aria-hidden="true"/></button>
            </>}
          </div>
          {open&&<div className="definition-level-fields">{preview ? <DeclarationSummary value={row}/> : child&&<SchemaField node={child} root={root} value={row} path={[...path,index]} label={label} bare issues={issues} idPrefix={idPrefix} onChange={next=> { change(list.map((old,i)=>i===index?next:old)); }}/>}</div>}
        </div>;
      })}
    </div>
    {issues.get(key)?.map((message,i)=><p className="error" key={i}>{message}</p>)}
  </section>;
}

function DeclarationSummary({value}: {value:JsonValue}) {
  if (Array.isArray(value)) return <ul>{value.map((entry,index)=><li key={index}><DeclarationSummary value={entry}/></li>)}</ul>;
  if (isObject(value)) return <dl className="definition-summary">{Object.entries(value).filter(([key])=>key!=='id').map(([key,entry])=><div key={key}><dt>{fieldLabel(key)}</dt><dd><DeclarationSummary value={entry}/></dd></div>)}</dl>;
  return <span>{typeof value==='boolean'?(value?'Sim':'Não'):value===null?'—':value}</span>;
}

function LevelProgression({ node, root, value, change, disabled, issues, idPrefix, preview = false }: {
  node: JsonSchema; root: JsonSchema; value: JsonValue | undefined; change: (value: JsonValue) => void; disabled: boolean;
  issues: ReadonlyMap<string, string[]>; idPrefix: string; preview?: boolean;
}) {
  const rows = Array.isArray(value) ? value : [];
  const entryNode = itemsOf(resolve(node, root));
  const entrySchema = entryNode && resolve(entryNode, root);
  const [expanded, setExpanded] = useState<number | null>(null);
  const nextLevel = nextProgressionLevel(rows);
  const sorted = rows.map((row, index) => ({row, index})).sort((a,b) =>
    (isObject(a.row) && typeof a.row.level === 'number' ? a.row.level : 0) - (isObject(b.row) && typeof b.row.level === 'number' ? b.row.level : 0));
  return <section className="tidy-table definition-progression" aria-label="Concessões por nível">
    <header className="tidy-table-header-row theme-dark">
      <div className="tidy-table-header-cell header-label-cell primary"><h3>Concessões por nível <span className="table-header-count">{rows.length}</span></h3></div>
      {!preview && <button type="button" className="button button-borderless button-icon-only" aria-label="Adicionar nível" title="Adicionar nível" disabled={disabled || nextLevel === undefined || !entrySchema} onClick={() => {
        if (!entrySchema || nextLevel === undefined) return;
        const initial = defaultFor(entrySchema, root);
        if (!isObject(initial)) return;
        change([...rows, {...initial, level: nextLevel}]); setExpanded(rows.length);
      }}><i className="fas fa-plus" aria-hidden="true"/></button>}
    </header>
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

/** Primary fields in semantic Quadrone tabs, schema controls only for the
 * native declaration itself (especially recursive grants and effect variants). */
export function NativeDefinitionFields({kind,root,draft,change,disabled,issues,idPrefix,tab}: Props) {
  const shape=definitionShape(root,draft);
  const source=isObject(draft)?draft:{};
  const groups=definitionGroups(kind,shape).filter(entry=>entry.tab===tab);
  const variants=variantsOf(root,root);
  const discriminator=discriminatorOf(variants);
  return <fieldset className="content-editor native-definition-fields stack" disabled={disabled}>
    {tab==='details'&&discriminator==='kind'&&<label className="definition-kind-row">Tipo
      <select value={variantIndex(variants,discriminator,draft)} onChange={event=>{
        const variant=variants[Number(event.target.value)];
        if(variant) change(switchVariant(source,variant,root));
      }}>{variants.map((variant,index)=><option key={index} value={index}>{valueLabel(variant.properties?.kind?.const)}</option>)}</select>
    </label>}
    {groups.map(entry=>{
      if(entry.fields.length===1&&entry.fields[0]==='levels'&&shape.properties?.levels) return <LevelProgression key={entry.title} node={shape.properties.levels} root={root} value={source.levels} change={next=> { change({...source,levels:next}); }} disabled={disabled} issues={issues} idPrefix={idPrefix}/>;
      return <section className="tidy-table definition-field-section" key={entry.title}>
        <header className="tidy-table-header-row theme-dark"><div className="tidy-table-header-cell header-label-cell primary"><h3>{entry.title}</h3></div></header>
        <div className="definition-fields-body">
          {entry.fields.map(key=>{
            const node=shape.properties?.[key];
            if(!node) return null;
            const label=fieldLabel(key);
            const present=Object.hasOwn(source,key);
            const required=shape.required?.includes(key)===true;
            const resolved=resolve(node,root);
            if(TABLE_FIELDS.has(key)) return <DeclarationTable key={key} node={node} root={root} value={source[key]} path={[key]} change={next=>{change({...source,[key]:next});}} disabled={disabled} issues={issues} idPrefix={idPrefix}/>;
            if(!present&&!required&&resolved.default===undefined) return <div className="definition-optional-field" key={key}>
              <span>{label}</span><button type="button" className="button button-secondary" aria-label={'Adicionar '+label} onClick={()=>{change({...source,[key]:defaultFor(node,root)});}}><i className="fas fa-plus" aria-hidden="true"/> Adicionar</button>
              {issues.get(key)?.map((message,i)=><p className="error" key={i}>{message}</p>)}
            </div>;
            return <div className="definition-field" key={key}>
              <SchemaField node={node} root={root} value={present?source[key]:defaultFor(node,root)} path={[key]} label={label}
                issues={issues} idPrefix={idPrefix} onChange={next=>{change({...source,[key]:next});}}/>
              {!required&&present&&resolved.default===undefined&&<button type="button" className="link danger schema-remove-optional" aria-label={'Remover '+label} onClick={()=>{change(replaceDefinitionGroup(source,[key],{}));}}>Remover</button>}
            </div>;
          })}
        </div>
      </section>;
    })}
    {!groups.length&&<p className="empty-state-container">Nenhuma configuração deste tipo.</p>}
  </fieldset>;
}

export function NativeDefinitionPreview({kind,root,draft,tab}: Pick<Props,'kind'|'root'|'draft'|'tab'>) {
  const shape=definitionShape(root,draft);
  const source=isObject(draft)?draft:{};
  return <div className="tidy-table-container">{definitionGroups(kind,shape).filter(entry=>entry.tab===tab).map(entry=>{
    if(entry.fields[0]==='levels'&&shape.properties?.levels) return <LevelProgression key={entry.title} node={shape.properties.levels} root={root} value={source.levels} change={()=>{}} disabled issues={new Map()} idPrefix="preview" preview/>;
    return <section className="tidy-table" key={entry.title}><header className="tidy-table-header-row theme-dark"><div className="tidy-table-header-cell header-label-cell primary"><h3>{entry.title}</h3></div></header>
      <div className="definition-fields-body">{entry.fields.map(key=>{
        const value=source[key];
        if(value===undefined) return null;
        const node=shape.properties?.[key];
        if(TABLE_FIELDS.has(key)&&node) return <DeclarationTable key={key} node={node} root={root} value={value} path={[key]} change={()=>{}} disabled issues={new Map()} idPrefix="preview" preview/>;
        return <div key={key} className="definition-preview-field"><strong>{fieldLabel(key)}</strong><DeclarationSummary value={value}/></div>;
      })}</div>
    </section>;
  })}</div>;
}
