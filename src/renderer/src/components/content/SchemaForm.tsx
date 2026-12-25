import { useState, type ReactNode } from 'react';
import { fieldLabel, fieldValueLabel, valueLabel, variantLabel } from './labels';
import {
  defaultFor, discriminatorOf, finiteTargetOptions, isColor, isNullable, isObject, isRecord, itemsOf, type JsonObject, type JsonSchema, type JsonValue, type Path,
  pathKey, resolve, switchVariant, variantIndex, variantsOf,
} from './schema-form';

/**
 * Formulário gerado do JSON Schema de um schema do motor (nota 0234): objetos,
 * listas, uniões com seletor de tipo, opções, números, textos e caixas. Cada
 * erro aparece junto do campo, ligado por `aria-describedby`.
 */

interface FieldProps {
  node: JsonSchema;
  root: JsonSchema;
  value: JsonValue | undefined;
  onChange: (next: JsonValue) => void;
  path: Path;
  label: string;
  issues: ReadonlyMap<string, string[]>;
  idPrefix: string;
  /** Dentro de um item de lista: o resumo do item já faz o papel do título. */
  bare?: boolean;
}

const fieldId = (prefix: string, path: Path): string => `${prefix}-${path.join('-') || 'root'}`;
const LONG_TEXT = new Set(['description', 'note', 'text', 'reminder']);

function Errors({ id, messages }: { id: string; messages: readonly string[] | undefined }) {
  if (!messages || messages.length === 0) return null;
  return <p id={id} className="error schema-error">{messages.join(' · ')}</p>;
}

/** Um resumo curto de um item de lista: o nome, a característica ou o tipo. */
export function itemSummary(value: JsonValue | undefined, index: number): string {
  if (!isObject(value)) return value === undefined || value === null ? `Item ${index + 1}` : valueLabel(value);
  const named = typeof value.name === 'string' && value.name ? value.name : undefined;
  const feature = isObject(value.feature) && typeof value.feature.name === 'string' ? value.feature.name : undefined;
  const effect = isObject(value.effect) && typeof value.effect.type === 'string' ? valueLabel(value.effect.type) : undefined;
  const kind = typeof value.kind === 'string' ? valueLabel(value.kind) : typeof value.type === 'string' ? valueLabel(value.type) : undefined;
  const pick = value.kind === 'choice' && isObject(value.options) && typeof value.options.pick === 'string' ? valueLabel(value.options.pick) : undefined;
  const level = typeof value.level === 'number' ? `Nível ${value.level}` : undefined;
  const detail = named ?? feature ?? effect ?? pick;
  return [level ?? kind, detail].filter(Boolean).join(': ') || `Item ${index + 1}`;
}

export function SchemaField(props: FieldProps): ReactNode {
  const node = resolve(props.node, props.root);
  if (node.const !== undefined) return null;
  const targets = props.path.at(-1) === 'target' ? finiteTargetOptions(node, props.root) : undefined;
  if (targets) return <EnumField {...props} node={{ ...node, enum: targets }} />;
  if (variantsOf(node, props.root).length > 0) return <UnionField {...props} node={node} />;
  if (node.enum) return <EnumField {...props} node={node} />;
  const type = Array.isArray(node.type) ? node.type[0] : node.type;
  switch (type) {
    case 'object': return isRecord(node) ? <RecordField {...props} node={node} /> : <ObjectField {...props} node={node} hideLegend={props.bare} />;
    case 'array': return node.prefixItems ? <TupleField {...props} node={node} /> : <ArrayField {...props} node={node} />;
    case 'string': return <TextField {...props} node={node} />;
    case 'integer':
    case 'number': return <NumberField {...props} node={node} />;
    case 'boolean': return <BooleanField {...props} node={node} />;
    default: return <JsonField {...props} node={node} />;
  }
}

function UnionField({ node, root, value, onChange, path, label: given, issues, idPrefix, bare }: FieldProps) {
  const label = bare ? 'Tipo' : given;
  const variants = variantsOf(node, root);
  const discriminator = discriminatorOf(variants);
  const nullable = isNullable(node);
  const empty = value === null || value === undefined;
  // Uma referência a algo que não existe mais aparece como tal, não como a primeira opção.
  const missing = !empty && variants.every(v => v.const !== undefined) && !variants.some(v => v.const === value);
  const index = variantIndex(variants, discriminator, value);
  const variant = variants[index];
  const id = fieldId(idPrefix, path);
  const messages = issues.get(pathKey(path));
  const errorId = `${id}-error`;
  const choose = (next: string) => {
    if (next === '') { onChange(null); return; }
    const chosen = variants[Number(next)];
    if (chosen) onChange(switchVariant(value, chosen, root));
  };
  const nested = variant && !empty && (variant.type === 'object' || variant.properties)
    ? <ObjectField node={variant} root={root} value={value} onChange={onChange} path={path} label={label} issues={issues} idPrefix={idPrefix} hideLegend skip={discriminator} />
    : variant && !empty && variant.type !== undefined && variant.const === undefined
      ? <SchemaField node={variant} root={root} value={value} onChange={onChange} path={path} label={label} issues={issues} idPrefix={idPrefix} />
      : null;
  return <div className="schema-field schema-union">
    <label htmlFor={id}>{label}</label>
    <select id={id} value={missing ? 'missing' : empty && nullable ? '' : String(index)} onChange={e => { choose(e.target.value); }}
      aria-invalid={messages ? true : undefined} aria-describedby={messages ? errorId : undefined}>
      {nullable && <option value="">— nenhum —</option>}
      {missing && <option value="missing" disabled>{valueLabel(value)} (não encontrado)</option>}
      {variants.map((v, i) => <option key={i} value={i}>{variantLabel(v, discriminator, i)}</option>)}
    </select>
    <Errors id={errorId} messages={messages} />
    {nested && <div className="schema-nested">{nested}</div>}
  </div>;
}

function EnumField({ node, value, onChange, path, label, issues, idPrefix }: FieldProps) {
  const id = fieldId(idPrefix, path);
  const messages = issues.get(pathKey(path));
  const options = node.enum ?? [];
  const current = options.findIndex(option => option === value);
  return <div className="schema-field">
    <label htmlFor={id}>{label}</label>
    <select id={id} value={current >= 0 ? String(current) : ''} onChange={e => { onChange(options[Number(e.target.value)] as JsonValue); }}
      aria-invalid={messages ? true : undefined} aria-describedby={messages ? `${id}-error` : undefined}>
      {current < 0 && <option value="" disabled>{value !== undefined && value !== null && value !== '' ? 'Opção não reconhecida: ' + (typeof value === 'string' ? value : JSON.stringify(value)) : 'Escolha…'}</option>}
      {options.map((option, i) => <option key={String(option)} value={i}>{typeof option==='string'&&node.referenceNames&&Object.hasOwn(node.referenceNames,option)?node.referenceNames[option]:fieldValueLabel(String(path[path.length - 1]), option, options)}</option>)}
    </select>
    <Errors id={`${id}-error`} messages={messages} />
  </div>;
}

function TextField({ node, value, onChange, path, label, issues, idPrefix }: FieldProps) {
  const id = fieldId(idPrefix, path);
  const messages = issues.get(pathKey(path));
  const key = String(path[path.length - 1] ?? '');
  const common = {
    id, value: typeof value === 'string' ? value : '', maxLength: node.maxLength,
    'aria-invalid': messages ? true : undefined, 'aria-describedby': messages ? `${id}-error` : undefined,
  };
  const referenceName=typeof value==='string'&&node.referenceNames&&Object.hasOwn(node.referenceNames,value)?node.referenceNames[value]:undefined;
  return <div className="schema-field">
    <label htmlFor={id}>{label}</label>
    {LONG_TEXT.has(key)
      ? <textarea {...common} rows={3} onChange={e => { onChange(e.target.value); }} />
      : <input {...common} type={isColor(node) ? 'color' : 'text'} onChange={e => { onChange(e.target.value); }} />}
    {referenceName&&<small className="hint">{referenceName}</small>}
    <Errors id={`${id}-error`} messages={messages} />
  </div>;
}

function NumberField({ node, value, onChange, path, label, issues, idPrefix }: FieldProps) {
  const id = fieldId(idPrefix, path);
  const messages = issues.get(pathKey(path));
  const [text, setText] = useState<string | null>(null);
  const shown = text ?? (typeof value === 'number' ? String(value) : '');
  const big = (n: number | undefined) => (n !== undefined && Math.abs(n) < 1e9 ? n : undefined);
  return <div className="schema-field">
    <label htmlFor={id}>{label}</label>
    <input id={id} type="number" inputMode="numeric" value={shown}
      min={big(node.minimum)} max={big(node.maximum)} step={node.multipleOf ?? (node.type === 'integer' ? 1 : 'any')}
      aria-invalid={messages ? true : undefined} aria-describedby={messages ? `${id}-error` : undefined}
      onChange={e => {
        setText(e.target.value);
        const parsed = Number(e.target.value);
        if (e.target.value.trim() !== '' && Number.isFinite(parsed)) onChange(parsed);
      }}
      onBlur={() => { setText(null); }} />
    <Errors id={`${id}-error`} messages={messages} />
  </div>;
}

function BooleanField({ value, onChange, path, label, issues, idPrefix }: FieldProps) {
  const id = fieldId(idPrefix, path);
  const messages = issues.get(pathKey(path));
  return <div className="schema-field">
    <label className="check" htmlFor={id}>
      <input id={id} type="checkbox" checked={value === true} onChange={e => { onChange(e.target.checked); }}
        aria-describedby={messages ? `${id}-error` : undefined} /> {label}
    </label>
    <Errors id={`${id}-error`} messages={messages} />
  </div>;
}

/** O que o schema não descreve em campos (valores livres): edição como JSON. */
function JsonField({ value, onChange, path, label, issues, idPrefix }: FieldProps) {
  const id = fieldId(idPrefix, path);
  const [text, setText] = useState(() => JSON.stringify(value ?? null, null, 1));
  const [bad, setBad] = useState(false);
  const messages = issues.get(pathKey(path));
  return <div className="schema-field">
    <label htmlFor={id}>{label} <span className="hint">(JSON)</span></label>
    <textarea id={id} rows={3} value={text} spellCheck={false} aria-invalid={bad || messages ? true : undefined}
      onChange={e => {
        setText(e.target.value);
        try { onChange(JSON.parse(e.target.value) as JsonValue); setBad(false); } catch { setBad(true); }
      }} />
    {bad && <p className="error schema-error">JSON inválido.</p>}
    <Errors id={`${id}-error`} messages={messages} />
  </div>;
}

function ObjectField({ node, root, value, onChange, path, label, issues, idPrefix, hideLegend, skip }: FieldProps & { hideLegend?: boolean; skip?: string | undefined }) {
  const object: JsonObject = isObject(value) ? value : {};
  const required = new Set(node.required ?? []);
  const entries = Object.entries(node.properties ?? {}).filter(([key, child]) => key !== skip && resolve(child, root).const === undefined);
  const messages = issues.get(pathKey(path));
  const id = fieldId(idPrefix, path);
  const fields = entries.map(([key, child]) => {
    const present = Object.hasOwn(object, key);
    if (!required.has(key) && !present) return null;
    const childPath = [...path, key];
    return <div key={key} className="schema-property">
      <SchemaField node={child} root={root} value={object[key]} path={childPath} label={fieldLabel(key)} issues={issues} idPrefix={idPrefix}
        onChange={next => { onChange({ ...object, [key]: next }); }} />
      {!required.has(key) && <button type="button" className="link danger schema-remove-optional"
        aria-label={`Remover ${fieldLabel(key)}`} onClick={() => {
          onChange(Object.fromEntries(Object.entries(object).filter(([name]) => name !== key)));
        }}>Remover</button>}
    </div>;
  });
  const optional = entries.filter(([key]) => !required.has(key) && !Object.hasOwn(object, key));
  const body = <>
    {fields}
    {optional.length > 0 && <div className="schema-optional row">
      <label htmlFor={`${id}-optional`} className="hint">Campo opcional</label>
      <select id={`${id}-optional`} value="" onChange={e => {
        const key = e.target.value;
        const child = node.properties?.[key];
        if (child) onChange({ ...object, [key]: defaultFor(child, root) });
      }}>
        <option value="">Adicionar…</option>
        {optional.map(([key]) => <option key={key} value={key}>{fieldLabel(key)}</option>)}
      </select>
    </div>}
    <Errors id={`${id}-error`} messages={messages} />
  </>;
  if (hideLegend) return <div className="schema-object">{body}</div>;
  return <fieldset className="schema-object" aria-describedby={messages ? `${id}-error` : undefined}>
    <legend>{label}</legend>
    {body}
  </fieldset>;
}

function ArrayField({ node, root, value, onChange, path, label, issues, idPrefix }: FieldProps) {
  const list: JsonValue[] = Array.isArray(value) ? value : [];
  const items = resolve(itemsOf(node) ?? {}, root);
  const id = fieldId(idPrefix, path);
  const messages = issues.get(pathKey(path));
  const full = node.maxItems !== undefined && list.length >= node.maxItems;

  // Lista de números de tamanho fixo (as magias preparadas por nível): uma grade.
  const itemType = Array.isArray(items.type) ? items.type[0] : items.type;
  if ((itemType === 'integer' || itemType === 'number') && node.minItems !== undefined && node.minItems === node.maxItems) {
    return <fieldset className="schema-object schema-grid" aria-describedby={messages ? `${id}-error` : undefined}>
      <legend>{label}</legend>
      <div className="schema-grid-cells">
        {Array.from({ length: node.minItems }, (_, index) => <SchemaField key={index} node={items} root={root} value={list[index]}
          path={[...path, index]} label={`${index + 1}º`} issues={issues} idPrefix={idPrefix}
          onChange={next => { const copy = [...list]; copy[index] = next; onChange(copy); }} />)}
      </div>
      <Errors id={`${id}-error`} messages={messages} />
    </fieldset>;
  }

  // Lista de opções fixas (os tamanhos, as classes de uma magia): caixas de seleção.
  const fixed = fixedOptions(items, root, String(path.at(-1)));
  if (fixed) {
    const known = new Set(fixed.map(option => option.value));
    const missing = list.filter(entry => !known.has(entry));
    const toggle = (option: JsonValue, on: boolean) => {
      onChange(on ? [...fixed.map(o => o.value).filter(v => list.includes(v) || v === option), ...missing] : list.filter(v => v !== option));
    };
    if (fixed.length > MAX_CHECKS) return <ChosenList {...{ label, id, messages, list, fixed, onChange, full }} />;
    return <fieldset className="schema-object schema-checks" aria-describedby={messages ? `${id}-error` : undefined}>
      <legend>{label}</legend>
      <div className="row">
        {fixed.map(option => <label key={JSON.stringify(option.value)} className="check">
          <input type="checkbox" checked={list.includes(option.value)} onChange={e => { toggle(option.value, e.target.checked); }} /> {option.label}
        </label>)}
        {missing.map(entry => <label key={JSON.stringify(entry)} className="check">
          <input type="checkbox" checked onChange={() => { toggle(entry, false); }} /> {valueLabel(entry)} (não encontrado)
        </label>)}
      </div>
      <Errors id={`${id}-error`} messages={messages} />
    </fieldset>;
  }

  const move = (from: number, to: number) => {
    if (to < 0 || to >= list.length) return;
    const copy = [...list];
    const [moved] = copy.splice(from, 1);
    if (moved !== undefined) copy.splice(to, 0, moved);
    onChange(copy);
  };
  return <fieldset className="schema-object schema-array" aria-describedby={messages ? `${id}-error` : undefined}>
    <legend>{label} <span className="hint">({list.length})</span></legend>
    {list.length === 0 && <p className="hint">Nenhum item.</p>}
    <ol className="schema-items">
      {list.map((entry, index) => {
        const childPath = [...path, index];
        const invalid = [...issues.keys()].some(key => key === pathKey(childPath) || key.startsWith(`${pathKey(childPath)}.`));
        return <ListItem key={index} entry={entry} index={index} last={index === list.length - 1} invalid={invalid} items={items} root={root}
          path={childPath} issues={issues} idPrefix={idPrefix} move={move}
          remove={() => { onChange(list.filter((_, i) => i !== index)); }}
          change={next => { onChange(list.map((current, i) => (i === index ? next : current))); }} />;
      })}
    </ol>
    <button type="button" className="secondary schema-add" disabled={full} aria-label={`Adicionar em ${label}`}
      onClick={() => { onChange([...list, defaultFor(items, root)]); }}>+ Adicionar</button>
    <Errors id={`${id}-error`} messages={messages} />
  </fieldset>;
}

/** Acima disto, as opções fixas de uma lista viram um seletor para adicionar (as magias do SRD são centenas). */
const MAX_CHECKS = 24;

interface FixedOption { value: JsonValue; label: string }

/** As opções fixas dos itens de uma lista: um enum, ou uma união de constantes com nome (as referências). */
function fixedOptions(items: JsonSchema, root: JsonSchema, field: string): FixedOption[] | undefined {
  if (items.enum) return items.enum.map(option => ({ value: option as JsonValue, label: fieldValueLabel(field, option, items.enum) }));
  const variants = variantsOf(items, root);
  if (variants.length === 0 || !variants.every(v => v.const !== undefined)) return undefined;
  return variants.map(v => ({ value: v.const as JsonValue, label: v.title ?? valueLabel(v.const) }));
}

/** Uma lista longa de opções fixas: os escolhidos, cada um com "Remover", e um seletor para adicionar. */
function ChosenList({ label, id, messages, list, fixed, onChange, full }: {
  label: string; id: string; messages: readonly string[] | undefined; list: JsonValue[]; fixed: FixedOption[];
  onChange: (next: JsonValue) => void; full: boolean;
}) {
  const name = (entry: JsonValue) => fixed.find(option => option.value === entry)?.label ?? `${valueLabel(entry)} (não encontrado)`;
  const remaining = fixed.filter(option => !list.includes(option.value));
  return <fieldset className="schema-object schema-chosen" aria-describedby={messages ? `${id}-error` : undefined}>
    <legend>{label} <span className="hint">({list.length})</span></legend>
    {list.length === 0 ? <p className="hint">Nenhum item.</p> : <ul className="schema-chosen-list">
      {list.map(entry => <li key={JSON.stringify(entry)} className="row">
        <span>{name(entry)}</span>
        <button type="button" className="link danger" aria-label={`Remover ${name(entry)}`} onClick={() => { onChange(list.filter(v => v !== entry)); }}>Remover</button>
      </li>)}
    </ul>}
    <div className="schema-optional row">
      <label htmlFor={`${id}-add`} className="hint">Adicionar</label>
      <select id={`${id}-add`} value="" disabled={full} onChange={e => {
        const option = remaining[Number(e.target.value)];
        if (option) onChange([...list, option.value]);
      }}>
        <option value="">Escolha…</option>
        {remaining.map((option, i) => <option key={JSON.stringify(option.value)} value={i}>{option.label}</option>)}
      </select>
    </div>
    <Errors id={`${id}-error`} messages={messages} />
  </fieldset>;
}

interface ListItemProps {
  entry: JsonValue;
  index: number;
  last: boolean;
  invalid: boolean;
  items: JsonSchema;
  root: JsonSchema;
  path: Path;
  issues: ReadonlyMap<string, string[]>;
  idPrefix: string;
  move: (from: number, to: number) => void;
  remove: () => void;
  change: (next: JsonValue) => void;
}

/**
 * Um item de lista recolhível. Os campos só existem com o item aberto: uma
 * classe como o Bruxo tem centenas de concessões (nota 0237).
 */
function ListItem({ entry, index, last, invalid, items, root, path, issues, idPrefix, move, remove, change }: ListItemProps) {
  const [open, setOpen] = useState(false);
  const shown = open || invalid;
  const summary = itemSummary(entry, index);
  return <li className={invalid ? 'schema-item invalid' : 'schema-item'}>
    <details open={shown} onToggle={e => { setOpen(e.currentTarget.open); }}>
      <summary>{summary}{invalid && <span className="schema-item-flag"> · com erro</span>}</summary>
      {shown && <>
        <div className="schema-item-actions row">
          <button type="button" className="secondary small" aria-label={`Subir ${summary}`} disabled={index === 0} onClick={() => { move(index, index - 1); }}>↑</button>
          <button type="button" className="secondary small" aria-label={`Descer ${summary}`} disabled={last} onClick={() => { move(index, index + 1); }}>↓</button>
          <button type="button" className="secondary small danger" aria-label={`Remover ${summary}`} onClick={remove}>Remover</button>
        </div>
        <SchemaField node={items} root={root} value={entry} path={path} label={summary} issues={issues} idPrefix={idPrefix} bare onChange={change} />
      </>}
    </details>
  </li>;
}

/** Uma tupla: posições fixas, sem adicionar nem remover (ex.: os três atributos de um antecedente). */
function TupleField({ node, root, value, onChange, path, label, issues, idPrefix }: FieldProps) {
  const list: JsonValue[] = Array.isArray(value) ? value : [];
  const id = fieldId(idPrefix, path);
  const messages = issues.get(pathKey(path));
  return <fieldset className="schema-object schema-tuple" aria-describedby={messages ? `${id}-error` : undefined}>
    <legend>{label}</legend>
    <div className="row">
      {(node.prefixItems ?? []).map((item, index) => <SchemaField key={index} node={item} root={root} value={list[index]}
        path={[...path, index]} label={`${index + 1}º`} issues={issues} idPrefix={idPrefix}
        onChange={next => { const copy = [...list]; copy[index] = next; onChange(copy); }} />)}
    </div>
    <Errors id={`${id}-error`} messages={messages} />
  </fieldset>;
}

/** Um registro: chaves escolhidas de uma lista (ou digitadas), cada uma com o seu valor. */
function RecordField({ node, root, value, onChange, path, label, issues, idPrefix }: FieldProps) {
  const object: JsonObject = isObject(value) ? value : {};
  const values = typeof node.additionalProperties === 'object' ? node.additionalProperties : {};
  const keys = resolve(node.propertyNames ?? {}, root).enum?.map(String);
  const [typed, setTyped] = useState('');
  const id = fieldId(idPrefix, path);
  const messages = issues.get(pathKey(path));
  const remaining = keys?.filter(key => !Object.hasOwn(object, key)) ?? [];
  const add = (key: string) => { if (key && !Object.hasOwn(object, key)) onChange({ ...object, [key]: defaultFor(values, root) }); };
  return <fieldset className="schema-object schema-record" aria-describedby={messages ? `${id}-error` : undefined}>
    <legend>{label}</legend>
    {Object.keys(object).length === 0 && <p className="hint">Nenhum item.</p>}
    {Object.entries(object).map(([key, entry]) => <div key={key} className="schema-property">
      <SchemaField node={values} root={root} value={entry} path={[...path, key]} label={valueLabel(key)} issues={issues} idPrefix={idPrefix}
        onChange={next => { onChange({ ...object, [key]: next }); }} />
      <button type="button" className="link danger schema-remove-optional" aria-label={`Remover ${valueLabel(key)}`}
        onClick={() => { onChange(Object.fromEntries(Object.entries(object).filter(([name]) => name !== key))); }}>Remover</button>
    </div>)}
    {keys ? remaining.length > 0 && <div className="schema-optional row">
      <label htmlFor={`${id}-add`} className="hint">Adicionar</label>
      <select id={`${id}-add`} value="" onChange={e => { add(e.target.value); }}>
        <option value="">Escolha…</option>
        {remaining.map(key => <option key={key} value={key}>{valueLabel(key)}</option>)}
      </select>
    </div> : <div className="schema-optional row">
      <label htmlFor={`${id}-add`} className="hint">Nova chave</label>
      <input id={`${id}-add`} value={typed} onChange={e => { setTyped(e.target.value); }} />
      <button type="button" className="secondary small" disabled={!typed.trim()} onClick={() => { add(typed.trim()); setTyped(''); }}>Adicionar</button>
    </div>}
    <Errors id={`${id}-error`} messages={messages} />
  </fieldset>;
}
