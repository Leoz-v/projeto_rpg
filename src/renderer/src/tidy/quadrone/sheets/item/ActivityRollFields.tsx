import { ActivityFormField, ActivitySplitGroup } from './ActivityFormField';
import type { TidyActivityRollConfiguration as Roll, TidyActivityRollPart as Part, TidyActivityDC as DC } from '../../host-api';
import { ABILITIES, ATTACK_TYPE, ATTACK_CLASS, DAMAGE, HEALING, ON_SAVE, DC_CALCULATION, SKILLS, PART_SCALING, DIE_STEPS, isRollKind, emptyRoll } from './activity-roll-configuration';

function Choice({ label, choices, value, change, top = false }: { label: string; top?: boolean; choices: Readonly<Record<string, string>>; value: string | undefined; change: (value: string) => void }) {
  return <ActivityFormField label={label} top={top}><select value={value ?? ''} onChange={e => change(e.target.value)}>
    <option value="">Padrão / não configurado</option>
    {value && !Object.hasOwn(choices, value) && <option value={value} disabled>{value} (importado)</option>}
    {Object.entries(choices).map(([id, text]) => <option key={id} value={id}>{text}</option>)}
  </select></ActivityFormField>;
}
function Field({ label, value, change, top = false }: { label: string; top?: boolean; value: string | undefined; change: (value: string) => void }) {
  return <ActivityFormField label={label} top={top}><input value={value ?? ''} onChange={e => change(e.target.value)} /></ActivityFormField>;
}
function Flag({ label, value, change }: { label: string; value: boolean | undefined; change: (value: boolean | undefined) => void }) {
  return <ActivityFormField label={label}><select value={value === undefined ? '' : String(value)} onChange={e => change(e.target.value === '' ? undefined : e.target.value === 'true')}>
    <option value="">Padrão do Host</option><option value="true">Sim</option><option value="false">Não</option>
  </select></ActivityFormField>;
}
function NumberField({ label, value, min, max, change, top = false }: { label: string; top?: boolean; value: number | undefined; min: number; max?: number; change: (value: number | undefined) => void }) {
  return <ActivityFormField label={label} top={top}><input type="number" min={min} max={max} step={1} value={value ?? ''} onChange={e => change(e.target.value === '' ? undefined : Number(e.target.value))} /></ActivityFormField>;
}
function optional<T extends object, K extends keyof T>(row: T, key: K, value: T[K]): T {
  const next = { ...row };
  if (value === undefined || value === '') delete next[key]; else next[key] = value;
  return next;
}
function Multiple({ label, choices, values, change }: { label: string; choices: Readonly<Record<string, string>>; values: readonly string[]; change: (values: string[]) => void }) {
  const options = [...Object.entries(choices), ...values.filter(id => !Object.hasOwn(choices, id)).map(id => [id, id + ' (importado)'] as const)];
  return <div className="form-group stacked checkbox-grid" role="group" aria-label={label}>
    <span className="font-label-medium">{label}</span>
    <div className="form-fields">
      {options.map(([id, text]) => <label className="checkbox" key={id}>
        <input type="checkbox" checked={values.includes(id)} onChange={event => change(event.target.checked ? [...values, id] : values.filter(value => value !== id))} />
        {text}
      </label>)}
    </div>
  </div>;
}
function DCFields({ value, change }: { value: DC | undefined; change: (value: DC | undefined) => void }) {
  return <ActivitySplitGroup label="Classe de dificuldade">
    <Choice label="Cálculo da CD" top value={value?.calculation} choices={DC_CALCULATION} change={calculation => change(calculation ? { calculation, ...(calculation === 'custom' ? { formula: value?.formula ?? '10' } : {}) } : undefined)} />
    {value?.calculation === 'custom' && <Field label="Fórmula da CD" top value={value.formula} change={formula => change({ ...value, formula })} />}
  </ActivitySplitGroup>;
}
function PartFields({ part, healing, change, remove }: { part: Part; healing: boolean; change: (part: Part) => void; remove: () => void }) {
  return <div className="card flexcol">
    <ActivitySplitGroup label={healing ? 'Cura' : 'Dano'}>
      <Field label={healing ? 'Fórmula de cura' : 'Fórmula de dano'} top value={part.formula} change={formula => change({ ...part, formula })} />
      <ActivityFormField label="Substituir fórmula por dado" top><select value="" onChange={e => { if (e.target.value) change({ ...part, formula: '1d' + e.target.value }); }}>
        <option value="">Escolher dado</option>{DIE_STEPS.map(die => <option key={die} value={die}>d{die}</option>)}
      </select></ActivityFormField>
    </ActivitySplitGroup>
    {healing ? <Choice label="Tipo de cura" value={part.types[0]} choices={HEALING} change={id => change({ ...part, types: id ? [id] : [] })} />
      : <Multiple label="Tipos de dano" values={part.types} choices={DAMAGE} change={types => change({ ...part, types })} />}
    <Choice label="Escala da fórmula" choices={PART_SCALING} value={part.scaling?.mode} change={mode => {
      if (mode === 'whole' || mode === 'half') change({ ...part, scaling: { ...part.scaling, mode } });
      else { const next = { ...part }; delete next.scaling; change(next); }
    }} />
    {part.scaling && <ActivitySplitGroup label="Escalonamento da parte">
      <NumberField label="Dados adicionais por etapa" top min={0} value={part.scaling.dice} change={dice => { if (part.scaling) change({ ...part, scaling: optional(part.scaling, 'dice', dice) }); }} />
      <Field label="Fórmula adicional de escala" top value={part.scaling.formula} change={formula => { if (part.scaling) change({ ...part, scaling: optional(part.scaling, 'formula', formula) }); }} />
    </ActivitySplitGroup>}
    <button type="button" className="button button-borderless" onClick={remove}>Remover parte</button>
  </div>;
}

export function ActivityRollFields({ type, value, onChange }: { type: string; value: Roll | undefined; onChange: (value: Roll | undefined) => void }) {
  if (!isRollKind(type)) return null;
  const roll = value?.kind === type ? value : undefined;
  const heading = { attack: 'Ataque', save: 'Salvaguarda', damage: 'Dano', heal: 'Cura', check: 'Teste de atributo' }[type];
  if (!roll) return <fieldset className="flexcol"><legend>{heading}</legend><button type="button" className="button button-borderless" onClick={() => onChange(emptyRoll(type))}>Configurar rolagem</button></fieldset>;
  return <fieldset className="flexcol">
    <legend>{heading}</legend>
    <p className="color-text-lighter font-default-small">Fórmulas e tipos são declarações. Não substituem as rolagens, bônus ou regras do Host.</p>
    {roll.kind === 'attack' && <>
      <Choice label="Atributo de ataque" value={roll.ability} choices={{ ...ABILITIES, none: 'Nenhum' }} change={ability => onChange(optional(roll, 'ability', ability))} />
      <ActivitySplitGroup label="Classificação">
        <Choice label="Tipo de ataque" top value={roll.attackType} choices={ATTACK_TYPE} change={attackType => onChange(optional(roll, 'attackType', attackType))} />
        <Choice label="Classificação do ataque" top value={roll.classification} choices={ATTACK_CLASS} change={classification => onChange(optional(roll, 'classification', classification))} />
      </ActivitySplitGroup>
      <Flag label="Ataque fixo" value={roll.flat} change={flat => onChange(optional(roll, 'flat', flat))} />
      <Flag label="Incluir dano base" value={roll.includeBase} change={includeBase => onChange(optional(roll, 'includeBase', includeBase))} />
    </>}
    {roll.kind === 'save' && <>
      <Multiple label="Atributos de salvaguarda" choices={ABILITIES} values={roll.abilities} change={abilities => onChange({ ...roll, abilities })} />
      <Choice label="Dano após salvaguarda bem-sucedida" choices={ON_SAVE} value={roll.onSave} change={onSave => onChange(optional(roll, 'onSave', onSave))} />
    </>}
    {roll.kind === 'check' && <>
      <Choice label="Atributo do teste" choices={{ ...ABILITIES, spellcasting: 'Conjuração' }} value={roll.ability} change={ability => onChange(optional(roll, 'ability', ability))} />
      <Multiple label="Perícias associadas" choices={SKILLS} values={roll.associated ?? []} change={associated => onChange({ ...roll, associated })} />
    </>}
    {(roll.kind === 'attack' || roll.kind === 'save' || roll.kind === 'check') && <Field label="Bônus da rolagem" value={roll.bonus} change={bonus => onChange(optional(roll, 'bonus', bonus))} />}
    {(roll.kind === 'save' || roll.kind === 'check') && <>
      <DCFields value={roll.dc} change={dc => onChange(optional(roll, 'dc', dc))} />
      <Flag label="Exibir CD" value={roll.visible} change={visible => onChange(optional(roll, 'visible', visible))} />
    </>}
    {roll.kind === 'damage' && <Flag label="Permitir crítico" value={roll.critical} change={critical => onChange(optional(roll, 'critical', critical))} />}
    {(roll.kind === 'attack' || roll.kind === 'damage') && <ActivitySplitGroup label="Crítico">
      {roll.kind === 'attack' && <NumberField label="Limiar crítico" top min={1} max={20} value={roll.criticalThreshold} change={threshold => onChange(optional(roll, 'criticalThreshold', threshold))} />}
      <Field label="Fórmula de bônus crítico" top value={roll.criticalBonus} change={bonus => onChange(optional(roll, 'criticalBonus', bonus))} />
    </ActivitySplitGroup>}
    {(roll.kind === 'attack' || roll.kind === 'save' || roll.kind === 'damage') && <fieldset>
      <legend><div className="legend-with-button"><span>Partes de dano</span>
        <button type="button" className="button button-borderless" onClick={() => onChange({ ...roll, parts: [...roll.parts, { formula: '1d6', types: [] }] })}><i className="fas fa-plus" aria-hidden="true" /> Adicionar parte de dano</button>
      </div></legend>
      {roll.parts.length === 0 && <div className="empty">Nenhuma parte de dano declarada.</div>}
      {roll.parts.map((part, i) => <PartFields key={i} part={part} healing={false} change={next => onChange({ ...roll, parts: roll.parts.map((p, j) => j === i ? next : p) })} remove={() => onChange({ ...roll, parts: roll.parts.filter((_, j) => i !== j) })} />)}
    </fieldset>}
    {roll.kind === 'heal' && (roll.part ? <PartFields part={roll.part} healing={true} change={part => onChange({ ...roll, part })} remove={() => onChange({ kind: 'heal' })} />
      : <button type="button" className="button button-borderless" onClick={() => onChange({ ...roll, part: { formula: '1d6', types: ['healing'] } })}>Configurar cura</button>)}
    <button type="button" className="button button-borderless" onClick={() => onChange(undefined)}>Limpar rolagem declarada</button>
  </fieldset>;
}
