import { confirmThen } from '../../../../store/confirm';
import { useState } from 'react';
import { isRollKind } from './activity-roll-configuration';
import { isSpecialKind } from './activity-special-configuration';
import { ActivityFormField, ActivitySplitGroup } from './ActivityFormField';
import type { TidyActivityConfiguration as Config, TidyItemEffect } from '../../host-api';
import { ActivityRollFields } from './ActivityRollFields';
import { ActivitySpecialFields } from './ActivitySpecialFields';
import { ACTIVATION, RANGE, DISTANCE, AFFECTS, AREA, CONSUMPTION, scalarActivation, scalarRange, areaWidth, areaHeight, RECOVERY_PERIOD, RECOVERY_TYPE, SCALING_MODE, RECHARGE_THRESHOLD, DURATION, scalarDuration, availableEffectDefinitions } from './activity-configuration';

type Cost = NonNullable<Config['consumption']>[number];
type Recovery = NonNullable<Config['limitedUses']>['recovery'][number];
function Choice({ label, value, choices, onChange, empty = true, top = false }: {
  label: string; value: string; choices: Readonly<Record<string, string>>; onChange: (value: string) => void; empty?: boolean; top?: boolean;
}) {
  return <ActivityFormField label={label} top={top}><select value={value} onChange={e => onChange(e.target.value)}>
    {empty && <option value="">Não configurado</option>}
    {value && !Object.hasOwn(choices, value) && <option value={value} disabled>{value} (importado)</option>}
    {Object.entries(choices).map(([id, text]) => <option key={id} value={id}>{text}</option>)}
  </select></ActivityFormField>;
}
function Expression({ label, value, onChange, top = false }: { label: string; value: string | undefined; onChange: (value: string) => void; top?: boolean }) {
  return <ActivityFormField label={label} top={top}><input value={value ?? ''} onChange={e => onChange(e.target.value)} /></ActivityFormField>;
}

type ConfigurationSection = 'activation' | 'roll' | 'resources' | 'effects';

export function activityConfigurationSections(type: string): readonly { id: ConfigurationSection; label: string }[] {
  return [
    { id: 'activation', label: 'Ativação e alvos' },
    ...(isRollKind(type) || isSpecialKind(type) ? [{ id: 'roll' as const, label: 'Configuração do tipo' }] : []),
    { id: 'resources', label: 'Consumo e usos' },
    { id: 'effects', label: type === 'forward' ? 'Visibilidade' : 'Efeitos e visibilidade' },
  ];
}

export function ActivityConfigurationFields({ type, value, effects, onChange }: {
  type: string; value: Config | undefined; effects: readonly TidyItemEffect[]; onChange: (value: Config) => void;
}) {
  const [selected, setSelected] = useState<ConfigurationSection>('activation');
  const sections = activityConfigurationSections(type);
  const section = sections.some(entry => entry.id === selected) ? selected : 'activation';
  const config = value ?? {};
  const update = <K extends keyof Config,>(key: K, next: Config[K]) => {
    const result = { ...config };
    if (next === undefined) delete result[key]; else result[key] = next;
    onChange(result);
  };
  const activation = config.activation, range = config.range, target = config.target, affects = target?.affects, area = target?.template;
  const updateTarget = <K extends keyof NonNullable<Config['target']>,>(key: K, next: NonNullable<Config['target']>[K]) => {
    const result = { ...target };
    if (next === undefined) delete result[key]; else result[key] = next;
    update('target', Object.keys(result).length ? result : undefined);
  };
  const costs = config.consumption ?? [];
  const limited = config.limitedUses;
  const scaling = config.consumptionScaling;
  const duration = config.duration, visibility = config.visibility;
  const applied = config.appliedEffects ?? [];
  const candidates = availableEffectDefinitions(effects);
  const effectChoices = Object.fromEntries(candidates.map(effect => [effect.id, effect.name]));
  const changeApplied = (index: number, next: NonNullable<Config['appliedEffects']>[number]) =>
    update('appliedEffects', applied.map((row, i) => i === index ? next : row));
  const setLevel = <T extends { minLevel?: number; maxLevel?: number },>(row: T, key: 'minLevel' | 'maxLevel', text: string): T => {
    const next = { ...row };
    if (text === '') delete next[key]; else next[key] = Number(text);
    return next;
  };
  const levelField = (label: string, value: number | undefined, change: (text: string) => void) =>
    <ActivityFormField label={label} top><input type="number" min={0} step={1} value={value ?? ''} onChange={e => change(e.target.value)} /></ActivityFormField>;
  const changeRecovery = (index: number, next: Recovery) => {
    if (limited) update('limitedUses', { ...limited, recovery: limited.recovery.map((row, i) => i === index ? next : row) });
  };
  const changeCost = (index: number, next: Cost) => update('consumption', costs.map((cost, i) => i === index ? next : cost));
  return <section className="flexcol" data-tidy-sheet-part="activity-configuration" aria-label="Configuração da atividade">
    <p className="color-text-lighter font-default-small">Metadados da definição. O Host valida fórmulas, referências, permissões e gastos. Não alteram recursos atuais nem executam ações.</p>
    <nav className="flexrow" style={{ flexWrap: 'wrap' }} aria-label="Seções da configuração">
      {sections.map(entry => <button key={entry.id} type="button"
        className={'button ' + (section === entry.id ? 'button-primary' : 'button-secondary')}
        aria-pressed={section === entry.id} onClick={() => setSelected(entry.id)}>{entry.label}</button>)}
    </nav>
    {section === 'roll' && <div className="flexcol" data-activity-configuration-section="roll">
      <ActivityRollFields type={type} value={config.roll} onChange={next => update('roll', next)} />
      <ActivitySpecialFields type={type} value={config.special} onChange={next => update('special', next)} />
    </div>}
    {section === 'activation' && <div className="flexcol" data-activity-configuration-section="activation">
    <fieldset className="flexcol">
      <legend>Ativação</legend>
      <ActivitySplitGroup label="Custo de ativação">
        {activation && scalarActivation(activation.type) && <ActivityFormField label="Quantidade" top><input type="number" min={0} step={1} value={Number.isFinite(activation.value) ? activation.value : ''} onChange={e => update('activation', { ...activation, value: e.target.value === '' ? NaN : Number(e.target.value) })} /></ActivityFormField>}
        <Choice label="Tipo de ativação" top choices={ACTIVATION} value={activation?.type ?? ''} onChange={id => update('activation', id ? { type: id, ...(scalarActivation(id) ? { value: activation?.value ?? 1 } : {}), ...(activation?.condition === undefined ? {} : { condition: activation.condition }) } : undefined)} />
      </ActivitySplitGroup>
      {activation && <Expression label="Condição" value={activation.condition} onChange={text => update('activation', { ...activation, condition: text })} />}
    </fieldset>
    {type !== 'forward' && <>
      <fieldset className="flexcol">
        <legend>Duração</legend>
        <ActivitySplitGroup label="Tempo de duração">
          {duration && scalarDuration(duration.units) && <Expression label="Duração (valor ou fórmula)" top value={duration.value} onChange={text => update('duration', { ...duration, value: text })} />}
          <Choice label="Unidade de duração" top choices={DURATION} value={duration?.units ?? ''} onChange={units => {
          if (!units) { update('duration', undefined); return; }
          const next = { ...duration, units };
          if (scalarDuration(units)) next.value = duration?.value ?? '1'; else delete next.value;
          update('duration', next);
        }} />
        </ActivitySplitGroup>
        {duration && <>
          <Expression label="Duração especial" value={duration.special} onChange={text => update('duration', { ...duration, special: text })} />
          <label className="flexcol">Concentração<select value={duration.concentration === undefined ? '' : String(duration.concentration)} onChange={e => {
            const next = { ...duration }; if (e.target.value === '') delete next.concentration; else next.concentration = e.target.value === 'true'; update('duration', next);
          }}><option value="">Padrão do Host</option><option value="true">Sim</option><option value="false">Não</option></select></label>
          <label><input type="checkbox" checked={duration.override ?? false} onChange={e => update('duration', { ...duration, override: e.target.checked })} /> Sobrescrever duração do item</label>
        </>}
      </fieldset>
      <fieldset className="flexcol">
        <legend>Alcance</legend>
        <ActivitySplitGroup label="Distância">
          {range && scalarRange(range.units) && <Expression label="Distância (valor ou fórmula)" top value={range.value} onChange={text => update('range', { ...range, value: text })} />}
          <Choice label="Unidade de alcance" top choices={RANGE} value={range?.units ?? ''} onChange={units => update('range', units ? { units, ...(scalarRange(units) ? { value: range?.value ?? '5' } : {}), ...(range?.special === undefined ? {} : { special: range.special }) } : undefined)} />
        </ActivitySplitGroup>
        {range && <Expression label="Condição especial" value={range.special} onChange={text => update('range', { ...range, special: text })} />}
      </fieldset>
      <fieldset className="flexcol">
        <legend>Alvos</legend>
        <ActivitySplitGroup label="Seleção de alvos">
          {affects && affects.type !== 'self' && <Expression label="Quantidade (opcional)" top value={affects.count} onChange={text => {
            const next = { ...affects }; if (text.trim()) next.count = text; else delete next.count; updateTarget('affects', next);
          }} />}
          <Choice label="Tipo de alvo" top choices={AFFECTS} value={affects?.type ?? ''} onChange={id => updateTarget('affects', id ? { type: id } : undefined)} />
        </ActivitySplitGroup>
        {affects && <Expression label="Restrição de alvo" value={affects.special} onChange={text => updateTarget('affects', { ...affects, special: text })} />}
        <ActivityFormField label="Solicitar seleção de alvos"><select value={target?.prompt === undefined ? '' : String(target.prompt)} onChange={e => updateTarget('prompt', e.target.value === '' ? undefined : e.target.value === 'true')}>
          <option value="">Padrão do Host</option><option value="true">Sim</option><option value="false">Não</option>
        </select></ActivityFormField>
      </fieldset>
      <fieldset className="flexcol">
        <legend>Área</legend>
        <Choice label="Forma da área" choices={AREA} value={area?.type ?? ''} onChange={id => updateTarget('template', id ? { type: id, units: area?.units ?? 'ft', size: area?.size ?? '5', ...(areaWidth(id) ? { width: area?.width ?? '5' } : {}), ...(areaHeight(id) ? { height: area?.height ?? '5' } : {}) } : undefined)} />
        {area && <ActivitySplitGroup label="Dimensões">
          <Expression label="Dimensão principal" top value={area.size} onChange={text => updateTarget('template', { ...area, size: text })} />
          {areaWidth(area.type) && <Expression label="Largura / espessura" top value={area.width} onChange={text => updateTarget('template', { ...area, width: text })} />}
          {areaHeight(area.type) && <Expression label="Altura" top value={area.height} onChange={text => updateTarget('template', { ...area, height: text })} />}
          <Choice label="Unidade da área" top choices={DISTANCE} value={area.units} empty={false} onChange={units => updateTarget('template', { ...area, units })} />
        </ActivitySplitGroup>}
      </fieldset>
    </>}
    </div>}
    {section === 'effects' && <div className="flexcol" data-activity-configuration-section="effects">
    <fieldset className="flexcol">
      <legend>Visibilidade declarada</legend>
      {!visibility ? <button type="button" className="button button-borderless" onClick={() => update('visibility', {})}>Configurar restrições</button> : <>
        <Expression label="Identificador de classe (opcional)" value={visibility.identifier} onChange={text => {
          const next = { ...visibility }; if (text.trim()) next.identifier = text; else delete next.identifier; update('visibility', next);
        }} />
        <ActivitySplitGroup label="Níveis">
          {levelField('Nível mínimo', visibility.minLevel, text => update('visibility', setLevel(visibility, 'minLevel', text)))}
          {levelField('Nível máximo', visibility.maxLevel, text => update('visibility', setLevel(visibility, 'maxLevel', text)))}
        </ActivitySplitGroup>
        {([['requireAttunement', 'Exigir sintonização'], ['requireIdentification', 'Exigir identificação'], ['requireMagic', 'Exigir magia']] as const).map(([key, label]) =>
          <label key={key}><input type="checkbox" checked={visibility[key] ?? false} onChange={e => update('visibility', { ...visibility, [key]: e.target.checked })} /> {label}</label>)}
        <button type="button" className="button button-borderless" onClick={() => update('visibility', undefined)}>Limpar restrições declaradas</button>
      </>}
      <p className="color-text-lighter font-default-small">A visibilidade efetiva e as permissões são calculadas pelo Host.</p>
    </fieldset>
    {type !== 'forward' && <fieldset className="flexcol">
      <legend><div className="legend-with-button"><span>Efeitos aplicados declarados</span>
        <button type="button" className="button button-borderless" disabled={!candidates.some(effect => !applied.some(row => row.effectId === effect.id))} onClick={() => {
          const effect = candidates.find(entry => !applied.some(row => row.effectId === entry.id));
          if (effect) update('appliedEffects', [...applied, { effectId: effect.id }]);
        }}><i className="fas fa-plus" aria-hidden="true" /> Adicionar efeito do item</button>
      </div></legend>
      {applied.length === 0 && <div className="empty">Nenhum efeito vinculado.</div>}
      {applied.map((row, i) => <div className="card flexcol" key={i}>
        <Choice label={'Efeito ' + (i + 1)} value={row.effectId} choices={Object.fromEntries(Object.entries(effectChoices).filter(([id]) => id === row.effectId || !applied.some(other => other.effectId === id)))} empty={false} onChange={effectId => changeApplied(i, { ...row, effectId })} />
        <ActivitySplitGroup label="Níveis do efeito">
          {levelField('Nível mínimo do efeito', row.minLevel, text => changeApplied(i, setLevel(row, 'minLevel', text)))}
          {levelField('Nível máximo do efeito', row.maxLevel, text => changeApplied(i, setLevel(row, 'maxLevel', text)))}
        </ActivitySplitGroup>
        <button type="button" className="button button-borderless" onClick={() => update('appliedEffects', applied.length === 1 ? undefined : applied.filter((_, index) => index !== i))}>Remover vínculo de efeito {i + 1}</button>
      </div>)}
      <p className="color-text-lighter font-default-small">Somente efeitos deste item. O vínculo não aplica nem ativa efeitos.</p>
    </fieldset>}
    </div>}
    {section === 'resources' && <div className="flexcol" data-activity-configuration-section="resources">
    <fieldset className="flexcol">
      <legend><div className="legend-with-button"><span>Consumo declarado</span>
        <button type="button" className="button button-borderless" onClick={() => update('consumption', [...costs, { type: 'activityUses', value: '1' }])}><i className="fas fa-plus" aria-hidden="true" /> Adicionar consumo</button>
      </div></legend>
      {costs.length === 0 && <div className="empty">Nenhum consumo declarado.</div>}
      {costs.map((cost, i) => <div key={i} className="card flexcol">
        <ActivitySplitGroup label={'Consumo ' + (i + 1)}>
          <Choice label={'Tipo de consumo ' + (i + 1)} top value={cost.type} choices={CONSUMPTION} empty={false} onChange={id => changeCost(i, { type: id, value: cost.value })} />
          <Expression label="Quantidade ou fórmula" top value={cost.value} onChange={text => changeCost(i, { ...cost, value: text })} />
        </ActivitySplitGroup>
        <Expression label="Referência do recurso (opcional; ID do Host)" value={cost.target} onChange={text => {
          const next = { ...cost }; if (text.trim()) next.target = text; else delete next.target; changeCost(i, next);
        }} />
        <Choice label="Modo de escalonamento do consumo" value={cost.scaling?.mode ?? ''} choices={cost.type === 'spellSlots' ? SCALING_MODE : { amount: SCALING_MODE.amount }} onChange={mode => {
          const next = { ...cost };
          if (mode) next.scaling = { ...cost.scaling, mode }; else delete next.scaling;
          changeCost(i, next);
        }} />
        {cost.scaling && <Expression label="Fórmula adicional de escalonamento (opcional)" value={cost.scaling.formula} onChange={text => {
          const next = { mode: cost.scaling?.mode ?? 'amount', ...cost.scaling };
          if (text.trim()) next.formula = text; else delete next.formula;
          changeCost(i, { ...cost, scaling: next });
        }} />}
        <button type="button" className="button button-borderless" onClick={() => update('consumption', costs.length === 1 ? undefined : costs.filter((_, index) => index !== i))}>Remover consumo {i + 1}</button>
      </div>)}
    </fieldset>
    <fieldset className="flexcol">
      <legend>Escalonamento</legend>
      <ActivityFormField label="Permitir escalonamento"><select value={scaling === undefined ? '' : String(scaling.allowed)} onChange={e => update('consumptionScaling', e.target.value === '' ? undefined : e.target.value === 'true' ? { allowed: true, ...(scaling?.max === undefined ? {} : { max: scaling.max }) } : { allowed: false })}>
        <option value="">Padrão do Host</option><option value="true">Sim</option><option value="false">Não</option>
      </select></ActivityFormField>
      {scaling?.allowed && <Expression label="Máximo de escalonamento (opcional)" value={scaling.max} onChange={text => {
        const next = { ...scaling }; if (text.trim()) next.max = text; else delete next.max; update('consumptionScaling', next);
      }} />}
      <p className="color-text-lighter font-default-small">O escalonamento herdado do item ou da magia depende do Host.</p>
    </fieldset>
    <fieldset className="flexcol">
      <legend>Usos limitados</legend>
      {!limited ? <button type="button" className="button button-borderless" onClick={() => update('limitedUses', { max: '1', recovery: [] })}>Configurar usos limitados</button> : <>
        <Expression label="Máximo de usos (valor ou fórmula)" value={limited.max} onChange={text => update('limitedUses', { ...limited, max: text })} />
        <button type="button" className="button button-borderless" onClick={() => update('limitedUses', undefined)}>Remover limite declarado</button>
      </>}
      <p className="color-text-lighter font-default-small">O máximo declarado e a recuperação não alteram o contador de usos atual.</p>
    </fieldset>
    {limited && <fieldset className="flexcol">
      <legend><div className="legend-with-button"><span>Recuperação</span>
        <button type="button" className="button button-borderless" onClick={() => update('limitedUses', { ...limited, recovery: [...limited.recovery, { period: 'lr', type: 'recoverAll' }] })}><i className="fas fa-plus" aria-hidden="true" /> Adicionar recuperação</button>
      </div></legend>
      {limited.recovery.length === 0 && <div className="empty">Nenhuma recuperação declarada.</div>}
      {limited.recovery.map((row, i) => <div className="card flexcol" key={i}>
        <ActivitySplitGroup label={'Recuperação ' + (i + 1)}>
          <Choice label={'Período de recuperação ' + (i + 1)} top value={row.period.startsWith('@scale') ? '@scale' : row.period} choices={{ ...RECOVERY_PERIOD, '@scale': 'Valor escalonado' }} empty={false} onChange={period => changeRecovery(i, period === 'recharge'
            ? { period, type: 'recoverAll', formula: '6' }
            : { period: period === '@scale' ? '@scale.' : period, type: row.type, ...(row.type === 'formula' ? { formula: row.formula ?? '1' } : {}) })} />
          {row.period === 'recharge' ? <Choice label="Resultado de recarga (d6)" top value={row.formula ?? ''} choices={RECHARGE_THRESHOLD} empty={false} onChange={formula => changeRecovery(i, { period: row.period, type: 'recoverAll', formula })} />
            : <>
              <Choice label="Tipo de recuperação" top value={row.type} choices={RECOVERY_TYPE} empty={false} onChange={type => changeRecovery(i, { period: row.period, type, ...(type === 'formula' ? { formula: row.formula ?? '1' } : {}) })} />
              {row.type === 'formula' && <Expression label="Fórmula de recuperação" top value={row.formula} onChange={formula => changeRecovery(i, { ...row, formula })} />}
            </>}
        </ActivitySplitGroup>
        {row.period.startsWith('@scale') && <Expression label="Referência do período (@scale.classe.valor)" value={row.period} onChange={period => changeRecovery(i, { ...row, period: period.startsWith('@scale') ? period : '@scale.' + period })} />}
          <button type="button" className="button button-borderless" onClick={() => update('limitedUses', { ...limited, recovery: limited.recovery.filter((_, index) => index !== i) })}>Remover recuperação {i + 1}</button>
        </div>)}
    </fieldset>}
    </div>}
    {value && <button type="button" className="button button-borderless" onClick={() => { confirmThen({ title: 'Limpar toda a configuração declarada desta atividade?', action: 'Limpar', danger: true }, () => { onChange({}); }); }}>Limpar toda a configuração declarada</button>}
  </section>;
}
