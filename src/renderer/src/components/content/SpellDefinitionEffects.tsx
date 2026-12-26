import { spellCastingDisplay } from '../../spell-casting-fields';
import { useState } from 'react';
import { spellActivityLabel } from '../../tidy/quadrone/sheets/item/activity-table-presentation';
import { useTabPanelActive } from '../../tidy/quadrone/components/TidyPersistentTab';
import { MAX_SPELL_PARTS } from '../../../../shared/protocol';
import { configuredSpellEffect, spellEffectFields } from './spell-effect-fields';
import { spellEffectFieldLabel, spellEffectRows } from './spell-effect-rows';
import { NativeDeclarationEditor } from './NativeDeclarationEditor';
import { defaultFor, isObject, itemsOf, resolve, variantsOf, type JsonValue, type JsonObject, type JsonSchema } from './schema-form';
import { initialDeclaration } from './declaration-layout';

interface Props {
  shape: JsonSchema; root: JsonSchema; source: JsonObject; change: (value: JsonValue) => void;
  disabled: boolean; issues: ReadonlyMap<string, string[]>; idPrefix: string;
}
const PRIMARY = new Set(['effects', 'onFailEffects', 'onHitConditions', 'onFailConditions', 'conditions', 'endConditions', 'options', 'casterEffects']);
const removeField = (value: JsonObject, field: string) => Object.fromEntries(Object.entries(value).filter(([key]) => key !== field));

/** Effects are owned by the resolution part and are saved in the ordinary
 * definition draft. Never create a parallel document or a runtime effect here. */
export function SpellDefinitionEffects({ shape, root, source, change, disabled, issues, idPrefix }: Props) {
  const active = useTabPanelActive();
  const locked = disabled || !active;
  const parts = Array.isArray(source.resolution) ? source.resolution : [];
  const resolution = shape.properties?.resolution && itemsOf(resolve(shape.properties.resolution, root));
  const variants = resolution ? variantsOf(resolve(resolution, root), root) : [];
  const [opened, setOpened] = useState<ReadonlySet<number>>(new Set());
  const [closed, setClosed] = useState<ReadonlySet<number>>(new Set());
  const [expandedFields, setExpandedFields] = useState<ReadonlySet<string>>(new Set());
  const [newKind, setNewKind] = useState<'buff' | 'condition'>('buff');
  const updatePart = (index: number, next: JsonObject) => {
    if (!locked) change({ ...source, resolution: parts.map((part, i) => i === index ? next : part) });
  };
  function addPart() {
    if (locked || parts.length >= MAX_SPELL_PARTS) return;
    const schema = variants.find(variant => variant.properties?.kind?.const === newKind);
    if (!schema) return;
    const draft = initialDeclaration(schema, root);
    if (!isObject(draft)) return;
    const label = newKind === 'buff' ? 'Efeitos' : 'Condições';
    const used = new Set(parts.flatMap(part => isObject(part) && typeof part.label === 'string' ? [part.label] : []));
    let name = label;
    for (let number = 2; used.has(name); number++) name = label + ' ' + String(number);
    const index = parts.length;
    const next = { ...draft, label: name, ...(newKind === 'buff' ? { effects: [] } : { conditions: [] }) };
    change({ ...source, resolution: [...parts, next] });
    setOpened(new Set([...opened, index]));
    setClosed(new Set([...closed].filter(i => i !== index)));
  }
  const rows = spellEffectRows(parts, typeof source.duration === 'string' ? source.duration : undefined, source.concentration === true);
  const eligible = parts.flatMap((value, index) => {
    if (!isObject(value) || typeof value.kind !== 'string') return [];
    const kind = value.kind;
    const fields = spellEffectFields(value);
    const schema = variants.find(variant => variant.properties?.kind?.const === value.kind);
    return fields.length && schema ? [{ value, index, fields, schema, kind }] : [];
  });
  return <div className="tidy-table-container spell-native-effects">
    <section className="tidy-table" aria-label="Efeitos da magia">
      <header className="tidy-table-header-row theme-dark">
        <div className="tidy-table-header-cell header-label-cell primary"><h3>Efeitos da magia</h3><span className="table-header-count">{rows.length}</span></div>
      </header>
      <div className="definition-fields-body">
        <div className="flexrow"><strong>Duração da magia</strong><span title={typeof source.duration==='string'?source.duration:undefined}>{typeof source.duration==='string'?spellCastingDisplay('duration',source.duration,{concentration:source.concentration===true}):'—'}</span></div>
        <p className="hint">Cada efeito pertence a uma atividade. Condições, bônus, penalidades e suas opções usam as regras nativas da magia. O término pode estar ligado à magia, a um turno ou à remoção manual, conforme a declaração.</p>
        {!eligible.length && <p className="empty-state-container">Nenhuma atividade com efeitos configuráveis.</p>}
        <div className="definition-create-row">
          <label>Nova parte de efeito<select aria-label="Nova parte de efeito" value={newKind} disabled={locked} onChange={e => { setNewKind(e.currentTarget.value === 'condition' ? 'condition' : 'buff'); }}>
            <option value="buff">Bônus ou penalidade</option><option value="condition">Condição sem salvaguarda</option>
          </select></label>
          <button type="button" className="button button-secondary" disabled={locked || parts.length >= MAX_SPELL_PARTS} onClick={addPart}><i className="fas fa-plus" aria-hidden="true"/> Adicionar parte de efeito</button>
        </div>
        <p className="hint">Para remover ou mudar o tipo de uma parte inteira, use a aba Atividades. Excluir um efeito aqui altera somente a declaração correspondente.</p>
      </div>
    </section>
    {eligible.map(({ value, index, fields, schema, kind }) => {
      const label = typeof value.label === 'string' && value.label ? value.label : spellActivityLabel(kind);
      const count = spellEffectRows([value]).length;
      const invalid = [...issues.keys()].some(key => key === 'resolution.'+String(index) || fields.some(field => key.startsWith('resolution.'+String(index)+'.'+field)));
      const open = invalid || opened.has(index) || (count > 0 && !closed.has(index));
      const field = (key: string) => {
        const node = schema.properties?.[key];
        if (!node) return null;
        const resolved = resolve(node, root);
        const has = Object.hasOwn(value, key);
        const required = schema.required?.includes(key) === true;
        const path = ['resolution', index, key] as const;
        const error = issues.get(path.join('.'));
        const name = spellEffectFieldLabel(key);
        const update = (next: JsonValue) => { updatePart(index, { ...value, [key]: next }); };
        const remove = () => { updatePart(index, removeField(value, key)); };
        if (resolved.const === true && !required) return <label key={key} className="check"><input type="checkbox" checked={value[key] === true} disabled={locked} onChange={e => { if(e.currentTarget.checked) update(true); else remove(); }}/> {name}</label>;
        if (!has && !required && resolved.default === undefined) return <div className="definition-optional-field" key={key}>
          <span>{name}</span><button type="button" className="button button-secondary" disabled={locked} aria-label={'Adicionar '+name} onClick={() => { update(initialDeclaration(node, root)); }}><i className="fas fa-plus" aria-hidden="true"/> Adicionar</button>
          {error?.map((message,i)=><p className="error" key={i}>{message}</p>)}
        </div>;
        // Empty optional arrays stay compact until the user asks to configure
        // them. The activity's primary effect/condition list remains visible.
        const primaryList = (kind === 'buff' && key === 'effects') || (kind === 'save' && key === 'onFailEffects') ||
          (kind === 'condition' && key === 'conditions') || (kind === 'attack' && key === 'onHitConditions') ||
          (kind === 'cure' && key === 'options');
        const fieldKey = path.join('.');
        if (!primaryList && !required && Array.isArray(value[key] ?? resolved.default) && !configuredSpellEffect(value[key])
            && !expandedFields.has(fieldKey) && !error?.length) {
          return <div key={key} className="definition-optional-field"><span>{name}</span>
            <button type="button" className="button button-secondary" disabled={locked} aria-label={'Configurar '+name} onClick={() => { setExpandedFields(new Set([...expandedFields,fieldKey])); }}>Configurar</button>
          </div>;
        }
        return <div key={key} className="definition-field" data-spell-effect-field={key}>
          <NativeDeclarationEditor node={node} root={root} value={has ? value[key] : defaultFor(node,root)} change={update} disabled={locked} issues={issues} path={path} label={name} idPrefix={idPrefix}/>
          {!required && has && resolved.default === undefined && <button type="button" className="link danger schema-remove-optional" disabled={locked} aria-label={'Remover '+name} onClick={remove}>Remover</button>}
        </div>;
      };
      const primary = fields.filter(key => PRIMARY.has(key));
      const advanced = fields.filter(key => !PRIMARY.has(key));
      return <section key={String(index)+':'+kind} className="tidy-table spell-effect-activity" aria-label={'Efeitos: '+label}>
        <header className="tidy-table-header-row theme-dark"><div className="tidy-table-header-cell header-label-cell primary"><h3>
          <button type="button" className="unbutton spell-activity-heading" aria-expanded={open} onClick={() => {
            if (open) { setOpened(new Set([...opened].filter(i=>i!==index))); setClosed(new Set([...closed,index])); }
            else { setOpened(new Set([...opened,index])); setClosed(new Set([...closed].filter(i=>i!==index))); }
          }}><i className={'fas fa-chevron-'+(open?'down':'right')} aria-hidden="true"/> {label} <span className="table-header-count">{count}</span></button>
        </h3></div></header>
        {open && <div className="definition-fields-body">
          {primary.map(field)}
          {advanced.length>0 && <details className="spell-advanced-activities" open={advanced.some(key=>configuredSpellEffect(value[key]))||invalid||undefined}>
            <summary>Aplicação e duração</summary><div className="spell-advanced-body">{advanced.map(field)}</div>
          </details>}
          {issues.get('resolution.'+String(index))?.map((message,i)=><p className="error" key={i}>{message}</p>)}
        </div>}
      </section>;
    })}
  </div>;
}
