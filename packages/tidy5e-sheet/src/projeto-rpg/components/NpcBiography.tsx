import { useId, useState } from 'react';
import type { BiographyField, CharacterBiography, CreatureData } from '../host-api';
import type { BiographyEditor } from '../biography';
import { biographyLimit } from '../biography';
import { GoldHeaderUnderline } from './GoldHeaderUnderline';
import { DescriptionControls } from './DescriptionControls';
import { useTabPanelActive } from './TidyPersistentTab';
import type { TidyTheme } from '../types';

type Entry = { field: BiographyField; label: string; icon: string };
const BIOGRAPHY: Entry = { field: 'biography', label: 'Biografia privada', icon: 'fa-book' };
const PERSONALITY: readonly Entry[] = [
  { field: 'appearance', label: 'Aparência', icon: 'fa-head-side' },
  { field: 'trait', label: 'Traços de Personalidade', icon: 'fa-puzzle-piece' },
  { field: 'ideal', label: 'Ideais', icon: 'fa-seedling' },
  { field: 'bond', label: 'Vínculos', icon: 'fa-link' },
  { field: 'flaw', label: 'Defeitos', icon: 'fa-heart-crack' },
];
const CHARACTERISTICS: readonly { field: BiographyField; label: string }[] = [
  { field: 'alignment', label: 'Alinhamento' }, { field: 'gender', label: 'Gênero' },
  { field: 'age', label: 'Idade' }, { field: 'height', label: 'Altura' },
  { field: 'weight', label: 'Peso' }, { field: 'eyes', label: 'Olhos' },
  { field: 'skin', label: 'Pele' }, { field: 'hair', label: 'Cabelo' },
  { field: 'faith', label: 'Fé' },
];

/** A small, safe plain-text enrichment: paragraph breaks and Markdown-style
 * emphasis. React escapes all input; Foundry document links and inline rolls
 * remain literal, not executable. */
/** Strip only the emphasis syntax that the visible NPC renderer recognizes. */
export function plainNpcDescription(value: string): string {
  return value.split(/(\*\*[^*\n]+\*\*|\*[^*\n]+\*)/g).map(part =>
    part.startsWith('**') && part.endsWith('**') && part.length > 4 ? part.slice(2,-2)
    : part.startsWith('*') && part.endsWith('*') && part.length > 2 ? part.slice(1,-1) : part).join('');
}
export function EnrichedNpcDescription({ value }: { value: string }) {
  return <div className="user-select-text font-default-longform">
    {value.split(/\r?\n\s*\r?\n/).map((paragraph, i) => <p key={i} style={{ whiteSpace: 'pre-wrap' }}>
      {paragraph.split(/(\*\*[^*\n]+\*\*|\*[^*\n]+\*)/g).map((part, j) =>
        part.startsWith('**') && part.endsWith('**') && part.length > 4 ? <strong key={j}>{part.slice(2, -2)}</strong>
        : part.startsWith('*') && part.endsWith('*') && part.length > 2 ? <em key={j}>{part.slice(1, -1)}</em>
        : part)}
    </p>)}
  </div>;
}

export function NpcBiography({ creature, editor, committed, canEdit, theme }: {
  creature: CreatureData;
  editor: BiographyEditor;
  committed?: CharacterBiography;
  canEdit: boolean;
  theme: TidyTheme;
}) {
  const id = useId();
  const [unlocked, setUnlocked] = useState(false);
  const [field, setField] = useState<Entry | null>(null);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [copyError, setCopyError] = useState<string | null>(null);
  const panelActive = useTabPanelActive();
  const editable = canEdit && editor.supported;
  const editing = editable && unlocked && !editor.busy;
  const values = editor.values;
  const toggle = (key: string) => setCollapsed(previous => {
    const next = new Set(previous);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });
  const section = (key: string, label: string, icon: string, value: string, entry?: Entry) => {
    const expanded = !collapsed.has(key);
    const edit = entry && editable && !editor.busy ? () => { setUnlocked(true); setField(entry); } : undefined;
    return <article key={key} className="biography-editor-container collapsible-editor" data-prop={key}>
      <div className="biography-editor-title title-underlined">
        <h3 className="font-title-small flexrow">
          <button type="button" className="title unbutton" aria-expanded={expanded} onClick={() => toggle(key)}>
            <i className={`fa-solid ${icon} flexshrink`} aria-hidden="true" /><span className="flex1">{label}</span>
            {value && <i className={`fas fa-angle-right fa-fw expand-indicator${expanded ? ' expanded' : ''}`} aria-hidden="true" />}
          </button>
          <DescriptionControls label={label} value={value} plainText={plainNpcDescription(value)} theme={theme} active={panelActive} onError={setCopyError} onEdit={edit} />
        </h3>
        <GoldHeaderUnderline />
      </div>
      {expanded && <div className="editor"><EnrichedNpcDescription value={value} /></div>}
    </article>;
  };
  const privateEntries = [BIOGRAPHY, ...PERSONALITY];
  const anyPrivate = privateEntries.some(entry => values[entry.field]) || CHARACTERISTICS.some(entry => values[entry.field]);
  return <div className="tab-content">
    {editor.supported && <div className="flexcol">
      <p className="color-text-lighter">Biografia privada deste token, sincronizada com o Host. Apenas o mestre e seus donos têm acesso.</p>
      {editor.conflicts.length > 0 && <div role="alert">
        <p>Outro editor alterou os campos abaixo. Revise antes de salvar.</p>
        {editor.conflicts.map(key => <details key={key}><summary>{[...privateEntries, ...CHARACTERISTICS].find(entry => entry.field === key)?.label ?? key}: texto atual</summary><EnrichedNpcDescription value={committed?.[key] ?? ''} /></details>)}
        <button type="button" disabled={editor.busy || !editable} onClick={editor.rebase}>Manter rascunho sobre a versão atual</button>
      </div>}
      {editor.error && <p role="alert">{editor.error}</p>}
      {editable && editor.dirty && <div className="flexrow">
        <button type="button" className="button button-primary" disabled={editor.busy || editor.conflicts.length > 0} onClick={() => { void editor.save(); }}>{editor.busy ? 'Salvando…' : 'Salvar biografia'}</button>
        <button type="button" disabled={editor.busy} onClick={editor.discard}>Descartar rascunho</button>
      </div>}
    </div>}
    {copyError && <p role="alert">{copyError}</p>}
    {editable && !unlocked && !anyPrivate && <div className="biography-empty empty-state-container">
      <button type="button" className="button button-tertiary" onClick={() => setUnlocked(true)}><i className="fas fa-feather" /> Modo Edição</button>
    </div>}
    {field && editable && unlocked ? <article className="flexible-editor-container singleton">
      <label htmlFor={id + '-long'}>{field.label}</label>
      <textarea id={id + '-long'} rows={12} maxLength={biographyLimit(field.field)} disabled={!editing}
        value={values[field.field]} onChange={event => editor.change(field.field, event.target.value)} />
      <div className="flexrow"><button type="button" disabled={editor.busy} onClick={() => setField(null)}>Voltar à biografia</button></div>
    </article> : <>
      <div className="tidy-tab-column flexcol">
        {editor.supported && (values.biography || editing) && section('biography', BIOGRAPHY.label, BIOGRAPHY.icon, values.biography, BIOGRAPHY)}
        {creature.notes?.length ? section('catalog-notes', 'Notas do bloco (compêndio)', 'fa-book-open', creature.notes.join('\n\n')) : null}
      </div>
      <div className="tidy-tab-row flexrow">
        {editor.supported && (editing || PERSONALITY.some(entry => values[entry.field])) && <div className="tidy-tab-column flexcol">
          {PERSONALITY.filter(entry => editing || values[entry.field]).map(entry => section(entry.field, entry.label, entry.icon, values[entry.field], entry))}
        </div>}
        {(creature.alignment || (editor.supported && (editing || CHARACTERISTICS.some(entry => values[entry.field])))) && <div className="tidy-tab-column flexcol">
          <div className="biography-editor-title title-underlined"><h3 className="font-title-small flexrow">
            <i className="fa-solid fa-address-card flexshrink" /><span className="flex1">Características</span>
          </h3><GoldHeaderUnderline /></div>
          <ul className="biography-entries">
            {creature.alignment && <li className="form-group"><span className="biography-entry-label">Alinhamento do bloco</span><span className="form-fields user-select-text">{creature.alignment}</span></li>}
            {editor.supported && CHARACTERISTICS.filter(entry => editing || values[entry.field]).map(entry => <li key={entry.field} className="form-group">
              <label className="biography-entry-label" htmlFor={id + '-' + entry.field}>{entry.label}</label>
              <div className="form-fields"><input id={id + '-' + entry.field} className="biography-entry-value" type="text" maxLength={biographyLimit(entry.field)} disabled={!editing} value={values[entry.field]} onFocus={event => event.currentTarget.select()} onChange={event => editor.change(entry.field, event.target.value)} /></div>
            </li>)}
          </ul>
        </div>}
      </div>
    </>}
    {!editor.supported && !creature.notes?.length && !creature.alignment && <p className="color-text-lighter">Nenhuma descrição disponível.</p>}
    {editable && <div className="sheet-footer flexrow biography-footer"><div className="footer-content-right flexrow">
      <button type="button" className="button button-primary" aria-pressed={unlocked} disabled={editor.busy} onClick={() => { setUnlocked(value => !value); setField(null); }}><i className="fas fa-feather" /> {unlocked ? 'Encerrar edição' : 'Editar biografia'}</button>
    </div></div>}
  </div>;
}
