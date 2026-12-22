import { confirmAction, confirmThen } from '../../../../store/confirm';
import { useState } from 'react';
import { ActivityFormField, ActivitySplitGroup } from './ActivityFormField';
import type { TidyEffectConfiguration as Config, TidyEffectChange as Change, TidyItemEffect, TidyItemSheetData } from '../../host-api';
import { EFFECT_KINDS, validEffectFilter, validEffectIds } from './effect-configuration';
import { effectRiderIssues, riderOptions } from './effect-dependencies';

function Field({ label, value, change, top = false }: { label: string; top?: boolean; value: string | undefined; change: (value: string) => void }) {
  return <ActivityFormField label={label} top={top}><input value={value ?? ''} onChange={e => change(e.target.value)} /></ActivityFormField>;
}
function Area({ label, value, change, top = false }: { label: string; top?: boolean; value: string | undefined; change: (value: string) => void }) {
  return <ActivityFormField label={label} top={top}><textarea value={value ?? ''} onChange={e => change(e.target.value)} /></ActivityFormField>;
}
function FilterField({ label, value, change }: { label: string; value: string | undefined; change: (value: string) => void }) {
  const invalid = !validEffectFilter(value);
  return <div className="flexcol">
    <ActivityFormField label={label}><textarea value={value ?? ''} aria-invalid={invalid} spellCheck={false} onChange={e => change(e.target.value)} /></ActivityFormField>
    <p className="hint">Objeto JSON opcional. O Host interpreta o filtro; deixe vazio para remover.</p>
    {invalid && <p role="alert">Informe um objeto JSON válido de até 16.384 caracteres, sem usar listas ou valores simples.</p>}
  </div>;
}
function NumberField({ label, value, min = 0, change, top = false }: { label: string; top?: boolean; value: number | undefined; min?: number; change: (value: number | undefined) => void }) {
  return <ActivityFormField label={label} top={top}><input type="number" min={min} step={1} value={value ?? ''} onChange={e => change(e.target.value === '' ? undefined : Number(e.target.value))} /></ActivityFormField>;
}
function set<T extends object, K extends keyof T>(row: T, key: K, value: T[K]): T {
  const next = { ...row };
  if (value === undefined || value === '') delete next[key]; else next[key] = value;
  return next;
}
function IDs({ label, values, change }: { label: string; values: readonly string[]; change: (ids: string[]) => void }) {
  return <fieldset>
    <legend><div className="legend-with-button"><span>{label} (IDs do Host)</span>
      <button type="button" className="button button-borderless" onClick={() => change([...values, ''])}><i className="fas fa-plus" aria-hidden="true" /> Adicionar {label.toLowerCase()}</button>
    </div></legend>
    {values.length === 0 && <div className="empty">Nenhuma referência declarada.</div>}
    {values.map((id, i) => <div className="flexrow" key={i}><Field label={label + ' ' + (i + 1)} value={id} change={value => change(values.map((row, index) => i === index ? value : row))} />
      <button type="button" className="button button-borderless" aria-label={'Remover ' + label.toLowerCase() + ' ' + (i + 1)} onClick={() => change(values.filter((_, index) => index !== i))}>Remover</button></div>)}
    {!validEffectIds(values) && <p role="alert">Use IDs não vazios, únicos e com até 512 caracteres.</p>}
  </fieldset>;
}
type EffectSection = 'details' | 'conditions' | 'duration' | 'changes' | 'riders';

export function effectConfigurationSections(kind: Config['kind']): readonly { id: EffectSection; label: string }[] {
  return [
    { id: 'details', label: 'Detalhes' },
    { id: 'conditions', label: 'Estados e restrições' },
    { id: 'duration', label: 'Duração' },
    { id: 'changes', label: 'Modificações' },
    ...(kind === 'enchantment' ? [{ id: 'riders' as const, label: 'Dependências' }] : []),
  ];
}

export function ItemEffectEditor({ item, entry, linked, onSave, onCancel }: { item: TidyItemSheetData; entry?: TidyItemEffect | undefined; linked: boolean; onSave: (next: TidyItemEffect) => boolean; onCancel: () => void }) {
  const [draft, setDraft] = useState<TidyItemEffect>(() => entry ? structuredClone(entry) : { id: crypto.randomUUID(), name: '', configuration: { kind: 'base', changes: [] } });
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<EffectSection>('details');
  const config = draft.configuration;
  const sections = config ? effectConfigurationSections(config.kind) : [];
  const section = sections.some(entry => entry.id === selected) ? selected : 'details';
  const riderIssues = config?.kind === 'enchantment' ? effectRiderIssues(item, draft) : undefined;
  const update = (configuration: Config | undefined) => {
    setDraft(previous => set(previous, 'configuration', configuration));
    setError('');
  };
  const changeRow = (index: number, next: Change) => { if (config) update({ ...config, changes: config.changes.map((row, i) => i === index ? next : row) }); };
  return <div className="inline-content-view flexcol" style={{ gap: '0.5rem', padding: '0.5rem' }}>
    <strong>{entry ? 'Editar efeito' : 'Novo efeito'}</strong>
    <fieldset><legend>Identificação</legend>
    <Field label="Nome" value={draft.name} change={name => setDraft({ ...draft, name })} />
    <Area label="Resumo" value={draft.summary} change={summary => setDraft(set(draft, 'summary', summary))} />
    <label><input type="checkbox" disabled={linked && !draft.disabled} checked={draft.disabled ?? false} onChange={e => setDraft({ ...draft, disabled: e.target.checked })} /> Desativado</label>
    {linked && <p className="color-text-lighter font-default-small">Vinculado a uma atividade. A transferência automática e desativação não podem ser ativadas enquanto houver vínculo. Desmarque valores importados incompatíveis antes de salvar.</p>}
    </fieldset>
    {!config ? <button type="button" className="button button-borderless" onClick={() => { setSelected('details'); update({ kind: 'base', changes: [] }); }}>Configurar efeito</button> : <>
      <nav className="flexrow" style={{ flexWrap: 'wrap' }} aria-label="Seções da configuração do efeito">
        {sections.map(entry => <button key={entry.id} type="button"
          className={'button ' + (section === entry.id ? 'button-primary' : 'button-secondary')}
          aria-pressed={section === entry.id} onClick={() => setSelected(entry.id)}>{entry.label}</button>)}
      </nav>
      {section === 'details' && <fieldset className="flexcol" data-effect-configuration-section="details">
        <legend>Detalhes</legend>
        <ActivityFormField label="Tipo"><select value={config.kind} onChange={async e => {
          const kind = e.target.value;
          if (kind !== 'base' && kind !== 'enchantment' && kind !== 'condition') return;
          const removesFields = (kind !== 'base' && (config.conditions !== undefined || !!config.riderStatuses?.length)) ||
            (kind !== 'enchantment' && config.riders !== undefined) ||
            (kind !== 'condition' && config.condition !== undefined);
          if (removesFields && !(await confirmAction({ title: 'Alterar o tipo do efeito?', detail: 'Dados de condições ou dependências incompatíveis serão removidos.', action: 'Alterar tipo', danger: true }))) return;
          const next: Config = { ...config, kind };
          if (kind !== 'base') { delete next.conditions; delete next.riderStatuses; }
          if (kind !== 'enchantment') delete next.riders;
          if (kind === 'condition') next.condition = config.condition ?? { type: '' }; else delete next.condition;
          update(next);
        }}>{Object.entries(EFFECT_KINDS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></ActivityFormField>
        <Area label="Descrição" value={config.description} change={description => update(set(config, 'description', description))} />
        <label><input type="checkbox" disabled={linked && !config.transfer} checked={config.transfer ?? false} onChange={e => update({ ...config, transfer: e.target.checked })} /> Transferência automática declarada</label>
        <label><input type="checkbox" checked={config.magical ?? false} onChange={e => update({ ...config, magical: e.target.checked })} /> Mágico</label>
      </fieldset>}
      {section === 'conditions' && <fieldset className="flexcol" data-effect-configuration-section="conditions">
        <legend>Estados e restrições</legend>
        <IDs label="Estado" values={config.statuses ?? []} change={statuses => update({ ...config, statuses })} />
        {config.kind === 'base' && <>
          <FilterField label="Condições de aplicação (objeto JSON)" value={config.conditions} change={conditions => update(set(config, 'conditions', conditions))} />
          <IDs label="Estado adicional" values={config.riderStatuses ?? []} change={riderStatuses => update({ ...config, riderStatuses })} />
        </>}
        {config.kind === 'condition' && <>
          <ActivitySplitGroup label="Condição declarada">
            <Field label="Condição (ID do Host)" top value={config.condition?.type} change={type => update({ ...config, condition: { ...config.condition, type } })} />
            <NumberField label="Nível da condição" top min={1} value={config.condition?.level} change={level => { if (config.condition) update({ ...config, condition: set(config.condition, 'level', level) }); }} />
          </ActivitySplitGroup>
          {(!config.condition || !validEffectIds([config.condition.type])) && <p role="alert">Informe o ID da condição no Host.</p>}
          {config.condition?.level !== undefined && (!Number.isSafeInteger(config.condition.level) || config.condition.level < 1) && <p role="alert">O nível deve ser um inteiro positivo.</p>}
        </>}
      </fieldset>}
      {section === 'riders' && config.kind === 'enchantment' && <fieldset className="flexcol" data-effect-configuration-section="riders">
        <legend>Dependências do encantamento</legend>
        {(['activities', 'effects'] as const).map(kind => {
          const values = config.riders?.[kind] ?? [];
          const options = riderOptions(item, draft.id, kind);
          const known = new Set(options.map(option => option.id));
          const label = kind === 'activities' ? 'Atividades vinculadas' : 'Efeitos vinculados';
          const choices = [...options, ...[...new Set(values)].filter(id => !known.has(id)).map(id => ({ id, name: id + ' (indisponível)' }))];
          const change = (refs: string[]) => update({ ...config, riders: { ...config.riders, [kind]: refs } });
          return <fieldset key={kind}>
            <legend>{label}</legend>
            {!choices.length && <div className="empty">Nenhuma referência local disponível.</div>}
            <div className="form-group stacked checkbox-grid" role="group" aria-label={label}>
              <div className="form-fields">
                {choices.map(option => <label key={option.id} className="checkbox">
                  <input type="checkbox" checked={values.includes(option.id)} onChange={event => change(event.target.checked ? [...values, option.id] : values.filter(id => id !== option.id))} />
                  {option.name}
                </label>)}
              </div>
            </div>
            {!!riderIssues?.unavailable[kind].length && <p role="alert">Remova as referências indisponíveis para salvar alterações nesta configuração.</p>}
            {!!riderIssues?.duplicates[kind].length && <p role="alert">Referências duplicadas. Desmarque e selecione novamente para corrigir.</p>}
          </fieldset>;
        })}
        <IDs label="Item vinculado" values={config.riders?.items ?? []} change={items => update({ ...config, riders: { ...config.riders, items } })} />
        {riderIssues?.cycle && <p role="alert">Dependência circular detectada entre atividades e efeitos deste item. Remova um vínculo antes de salvar alterações nesta configuração.</p>}
        {config.riders && <button type="button" className="button button-borderless" onClick={() => { confirmThen({ title: 'Limpar todas as dependências deste encantamento?', action: 'Limpar', danger: true }, () => { update(set(config, 'riders', undefined)); }); }}>Limpar dependências</button>}
        <p className="color-text-lighter font-default-small">Referências locais únicas, sem ciclos. Itens externos são IDs do Host; nenhuma cópia é criada nesta ficha.</p>
      </fieldset>}
      {section === 'duration' && <fieldset className="flexcol" data-effect-configuration-section="duration">
        <legend>Duração declarada</legend>
        <NumberField label="Segundos" value={config.duration?.seconds} change={seconds => {
          const next = set({ ...config.duration }, 'seconds', seconds); if (seconds !== undefined) { delete next.rounds; delete next.turns; } update({ ...config, duration: next });
        }} />
        <ActivitySplitGroup label="Duração em combate">
          <NumberField label="Rodadas" top value={config.duration?.rounds} change={rounds => { const next = set({ ...config.duration }, 'rounds', rounds); if (rounds !== undefined) delete next.seconds; update({ ...config, duration: next }); }} />
          <NumberField label="Turnos" top value={config.duration?.turns} change={turns => { const next = set({ ...config.duration }, 'turns', turns); if (turns !== undefined) delete next.seconds; update({ ...config, duration: next }); }} />
        </ActivitySplitGroup>
        <p className="hint">Segundos e duração em combate são alternativas. Preencher um deles substitui o outro; o evento de expiração é mantido.</p>
        {config.duration?.seconds !== undefined && (config.duration.rounds !== undefined || config.duration.turns !== undefined) && <p role="alert">Duração importada incompatível. Limpe os segundos ou as rodadas e turnos antes de salvar a configuração.</p>}
        <Field label="Evento de expiração (ID do Host)" value={config.duration?.expiry} change={expiry => update({ ...config, duration: set({ ...config.duration }, 'expiry', expiry) })} />
        <button type="button" className="button button-borderless" onClick={() => update(set(config, 'duration', undefined))}>Limpar duração</button>
      </fieldset>}
      {section === 'changes' && <fieldset className="flexcol" data-effect-configuration-section="changes">
        <legend><div className="legend-with-button"><span>Modificações declaradas</span>
          <button type="button" className="button button-borderless" onClick={() => update({ ...config, changes: [...config.changes, { id: crypto.randomUUID(), key: '', type: '', value: '' }] })}><i className="fas fa-plus" aria-hidden="true" /> Adicionar modificação</button>
        </div></legend>
        {config.changes.length === 0 && <div className="empty">Nenhuma modificação declarada.</div>}
        {config.changes.map((row, index) => <fieldset className="card flexcol" key={row.id}>
          <legend>Modificação {index + 1}</legend>
          <ActivitySplitGroup label="Atributo e tipo">
            <Field label="Chave do atributo (caminho)" top value={row.key} change={key => changeRow(index, { ...row, key })} />
            <Field label="Tipo de modificação (ID do Host)" top value={row.type} change={type => changeRow(index, { ...row, type })} />
          </ActivitySplitGroup>
          <Area label="Valor ou fórmula" value={row.value} change={value => changeRow(index, { ...row, value })} />
          <ActivitySplitGroup label="Ordem e substituição">
            <NumberField label="Prioridade" top min={Number.MIN_SAFE_INTEGER} value={row.priority} change={priority => changeRow(index, set(row, 'priority', priority))} />
            <ActivityFormField label="Substituição" top><select value={row.replacement ?? ''} onChange={e => {
              const value = e.target.value; changeRow(index, set(row, 'replacement', value === 'origin' || value === 'target' ? value : undefined));
            }}><option value="">Padrão</option><option value="origin">Origem</option><option value="target">Alvo</option></select></ActivityFormField>
          </ActivitySplitGroup>
          <FilterField label="Condições (objeto JSON)" value={row.conditions} change={conditions => changeRow(index, set(row, 'conditions', conditions))} />
          <button type="button" className="button button-borderless" onClick={() => update({ ...config, changes: config.changes.filter((_, i) => i !== index) })}>Remover modificação</button>
        </fieldset>)}
      </fieldset>}
      <button type="button" className="button button-borderless" onClick={() => { confirmThen({ title: 'Limpar toda a configuração declarada deste efeito?', action: 'Limpar', danger: true }, () => { setSelected('details'); update(undefined); }); }}>Limpar toda a configuração declarada</button>
    </>}
    <p className="color-text-lighter font-default-small">O Host resolve tipos, atributos, filtros, referências, duração e aplicação. A ficha não executa fórmulas nem altera atributos.</p>
    {error && <p role="alert">{error}</p>}
    <div className="flexrow">
      <button type="button" className="button button-primary" disabled={!draft.name.trim()} onClick={() => {
        if (!onSave({ ...draft, name: draft.name.trim() })) setError('Revise a configuração ou reabra o efeito: os dados podem ter mudado.');
      }}>Salvar efeito</button>
      <button type="button" className="button button-secondary" onClick={onCancel}>Cancelar</button>
    </div>
  </div>;
}
