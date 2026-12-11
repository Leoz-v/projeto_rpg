import { useState } from 'react';
import { activityCreatesCycle } from './effect-dependencies';
import { AdvancementConfigurationFields } from './AdvancementConfigurationFields';
import { validAdvancementConfiguration, hitDieLabels } from './advancement-configuration';
import { ActivityConfigurationFields } from './ActivityConfigurationFields';
import { ActivityFormField } from './ActivityFormField';
import { validActivityConfiguration } from './activity-configuration';
import { forwardCandidates, resolveForwardTarget, withForwardTarget } from './activity-forward-links';
import type { TidyItemActivity, TidyItemAdvancement, TidyItemSubtype, TidyItemEffect } from '../../host-api';
import { ACTIVITY_TYPE_CHOICES, activityTypeLabel, activityFieldVisibility, activityDraft, advancementDraft, advancementTypeChoices, advancementTypeLabel, advancementSummaryLabel, parseActivity, parseAdvancement, type ActivityDraft, type AdvancementDraft } from './definition-editing';

type EditorProps<T> = {
  entry?: T | undefined;
  onSave: (next: T) => boolean;
  onCancel: () => void;
};

const conflict = 'A entrada mudou no Host. Cancele e abra novamente.';

export function ActivityEditor({ entries, entry, effects = [], onSave, onCancel }: EditorProps<TidyItemActivity> & { entries: readonly TidyItemActivity[]; effects?: readonly TidyItemEffect[] }) {
  const [before] = useState(entry);
  const [draft, setDraft] = useState(() => activityDraft(entry));
  const [targetId, setTargetId] = useState(entry?.forwardTargetId ?? '');
  const [configuration, setConfiguration] = useState(entry?.configuration);
  const [configurationChanged, setConfigurationChanged] = useState(false);
  const [error, setError] = useState('');
  const field = (key: keyof ActivityDraft, label: string) => (
    <ActivityFormField label={label}><input value={draft[key]} onChange={e => setDraft(d => ({ ...d, [key]: e.target.value }))} /></ActivityFormField>
  );
  const fields = activityFieldVisibility(draft);
  const save = () => {
    const next = parseActivity(before?.id ?? crypto.randomUUID(), draft, before);
    if (!next) { setError('Informe um nome e um tipo de atividade configurável.'); return; }
    const linked = withForwardTarget(entries, next, targetId);
    if (!linked) { setError('Selecione uma atividade válida deste item.'); return; }
    if (configurationChanged && !validActivityConfiguration(configuration, draft.type, effects)) { setError('Revise a configuração declarada, incluindo níveis e vínculos de efeitos.'); return; }
    if (configurationChanged) {
      if (configuration && Object.keys(configuration).length) linked.configuration = configuration;
      else delete linked.configuration;
    }
    if (activityCreatesCycle(entries, effects, linked)) { setError('O vínculo criaria uma dependência circular.'); return; }
    if (!onSave(linked)) setError(conflict);
  };
  const targets = forwardCandidates(entries, before?.id);
  const invalidTarget = targetId !== '' && !resolveForwardTarget(entries, { id: before?.id ?? '', type: 'forward', forwardTargetId: targetId });
  return (
    <div className="inline-content-view flexcol" style={{ gap: '0.5rem', padding: '0.5rem' }}>
      <strong>{before ? 'Editar atividade' : 'Nova atividade'}</strong>
      <fieldset><legend>Identificação</legend>
      {field('name', 'Nome')}
      {before ? <div className="form-group"><span>Tipo</span><div className="form-fields"><span className="font-label-medium">{activityTypeLabel(before.type)}</span></div></div> :
        <ActivityFormField label="Tipo"><select value={draft.type} onChange={e => { setDraft(d => ({ ...d, type: e.target.value })); setConfiguration(undefined); setConfigurationChanged(false); setError(''); }}>
          <option value="">Selecionar tipo…</option>
          {ACTIVITY_TYPE_CHOICES.map(choice => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
        </select></ActivityFormField>}
      {draft.type === 'forward' && <ActivityFormField label="Atividade vinculada"><select value={targetId} onChange={e => { setTargetId(e.target.value); setError(''); }}>
        <option value="">Sem vínculo</option>
        {invalidTarget && <option value={targetId} disabled>Vínculo indisponível</option>}
        {targets.map(target => <option key={target.id} value={target.id}>{target.name}</option>)}
      </select></ActivityFormField>}
      {draft.type === 'forward' && <p className="color-text-lighter font-default-small">O vínculo abre a atividade deste item. Consumo alternativo e execução do encaminhamento dependem do Host.</p>}
      </fieldset>
      <fieldset><legend>Descrição e resumo</legend>
      {field('activation', 'Rótulo de ativação (texto)')}
      {(fields.damage || !!before?.damage) && field('damage', fields.damageLabel)}{(fields.save || !!before?.save) && field('save', 'Salvaguarda')}
      <p className="color-text-lighter font-default-small">Dados descritivos. Fórmulas, alvos, consumo e execução dependem da configuração do Host.</p>
      <ActivityFormField label="Descrição"><textarea value={draft.description} onChange={e => setDraft(d => ({ ...d, description: e.target.value }))} /></ActivityFormField>
      </fieldset>
      {draft.type && ACTIVITY_TYPE_CHOICES.some(choice => choice.value === draft.type) && <ActivityConfigurationFields key={draft.type} type={draft.type} value={configuration} effects={effects} onChange={next => { setConfigurationChanged(true); setConfiguration(next); setError(''); }} />}
      {error && <p role="alert">{error}</p>}
      <div className="flexrow">
        <button type="button" className="button button-primary" disabled={!draft.name.trim() || !draft.type || before?.type === 'order' || (draft.type === 'forward' && invalidTarget)} onClick={save}>Salvar atividade</button>
        <button type="button" className="button button-secondary" onClick={onCancel}>Cancelar</button>
      </div>
    </div>
  );
}

export function AdvancementEditor({ entry, subtype, hitDie, initialLevel = 1, onSave, onCancel }: EditorProps<TidyItemAdvancement> & { initialLevel?: number; subtype: TidyItemSubtype; hitDie?: string | number | boolean | undefined }) {
  const [before] = useState(entry);
  const [draft, setDraft] = useState(() => ({ ...advancementDraft(entry), ...(entry ? {} : { level: String(initialLevel) }) }));
  const [configuration, setConfiguration] = useState(entry?.configuration);
  const [changed, setChanged] = useState(false);
  const [error, setError] = useState('');
  const field = (key: keyof AdvancementDraft, label: string) => (
    <ActivityFormField label={label}><input value={draft[key]} onChange={e => { setDraft(d => ({ ...d, [key]: e.target.value })); setError(''); }} /></ActivityFormField>
  );
  const save = () => {
    const next = parseAdvancement(before?.id ?? crypto.randomUUID(), draft, before, subtype);
    if (!next) { setError('Informe o título, um tipo permitido para este item e um nível inteiro de 0 a 20.'); return; }
    if (changed) {
      if (!validAdvancementConfiguration(configuration, next.type)) { setError('Revise a configuração da progressão.'); return; }
      if (configuration) next.configuration = configuration; else delete next.configuration;
    }
    if (!onSave(next)) setError(conflict);
  };
  return (
    <div className="inline-content-view flexcol" style={{ gap: '0.5rem', padding: '0.5rem' }}>
      <strong>{before ? 'Editar progressão' : 'Nova progressão'}</strong>
      <fieldset><legend>Identificação</legend>
      {field('title', 'Título')}
      {before ? <div className="form-group"><span>Tipo</span><div className="form-fields"><span className="font-label-medium">{advancementTypeLabel(before.type)}</span></div></div> :
        <ActivityFormField label="Tipo"><select value={draft.type} onChange={e => { setDraft(d => ({ ...d, type: e.target.value })); setConfiguration(undefined); setChanged(false); setError(''); }}>
          <option value="">Selecionar tipo…</option>
          {advancementTypeChoices(subtype).map(choice => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
        </select></ActivityFormField>}
      <ActivityFormField label="Nível"><input type="number" min={0} max={20} step={1} value={draft.level} onChange={e => { setDraft(d => ({ ...d, level: e.target.value })); setError(''); }} /></ActivityFormField>
      <ActivityFormField label={advancementSummaryLabel(draft.type)}><textarea value={draft.summary} onChange={e => { setDraft(d => ({ ...d, summary: e.target.value })); setError(''); }} /></ActivityFormField>
      </fieldset>
      {draft.type === 'HitPoints' ? <fieldset className="flexcol"><legend>Pontos de vida da classe</legend>{hitDieLabels(hitDie).map(label => <span key={label}>{label}</span>)}</fieldset> : <AdvancementConfigurationFields type={draft.type} value={configuration} onChange={value => { setConfiguration(value); setChanged(true); setError(''); }} />}
      <p className="color-text-lighter font-default-small">Definição declarada. Escolhas, concessões, fórmulas e valores efetivos são resolvidos e validados no Host.</p>
      {error && <p role="alert">{error}</p>}
      <div className="flexrow">
        <button type="button" className="button button-primary" disabled={!draft.title.trim() || !draft.type} onClick={save}>Salvar progressão</button>
        <button type="button" className="button button-secondary" onClick={onCancel}>Cancelar</button>
      </div>
    </div>
  );
}
