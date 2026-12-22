import { useId, useState } from 'react';
import { confirmAction } from '../../../store/confirm';
import type { BiographyField, CharacterBiography, CreatureData } from '../host-api';
import type { BiographyEditor } from '../biography';
import { biographyLimit, normalizeBiography } from '../biography';
import type { Creature } from 'rules-engine/schemas';
import { GoldHeaderUnderline } from './GoldHeaderUnderline';
import { DescriptionControls } from './DescriptionControls';
import { useTabPanelActive } from './TidyPersistentTab';
import type { TidyTheme } from '../types';

type Entry = { field: BiographyField; label: string; icon: string; public?: true };
const BIOGRAPHY: Entry = { field: 'biography', label: 'Biografia privada', icon: 'fa-book' };
const PUBLIC_BIOGRAPHY: Entry = { field: 'biography', label: 'Biografia pública', icon: 'fa-book-user', public: true };
const PERSONALITY: readonly Entry[] = [
  { field: 'appearance', label: 'Aparência', icon: 'fa-head-side' },
  { field: 'trait', label: 'Traços de Personalidade', icon: 'fa-puzzle-piece' },
  { field: 'ideal', label: 'Ideais', icon: 'fa-seedling' },
  { field: 'bond', label: 'Vínculos', icon: 'fa-link' },
  { field: 'flaw', label: 'Defeitos', icon: 'fa-heart-crack' },
];
const CHARACTERISTICS: readonly { field: BiographyField; label: string }[] = [
  { field: 'alignment', label: 'Alinhamento privado' }, { field: 'gender', label: 'Gênero' },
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

export function NpcBiography({ creature, editor, committed, publicEditor, publicBiography, canEdit, theme, unlocked, onUnlock, onFinish, definition }: {
  creature: CreatureData;
  editor: BiographyEditor;
  committed?: CharacterBiography;
  publicEditor: BiographyEditor;
  publicBiography: string;
  canEdit: boolean;
  theme: TidyTheme;
  unlocked: boolean;
  onUnlock: () => void;
  onFinish?: () => void;
  definition?: { value: Creature; change: (value: Creature) => void; disabled: boolean };
}) {
  const id = useId();
  const [field, setField] = useState<Entry | null>(null);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [copyError, setCopyError] = useState<string | null>(null);
  const panelActive = useTabPanelActive();
  const editable = canEdit && editor.supported;
  const showAll = editable && unlocked;
  const editing = panelActive && showAll && !editor.busy && !publicEditor.busy;
  if (field && (!panelActive || !editable || !unlocked)) setField(null);
  const currentField = panelActive && editable && unlocked ? field : null;
  const values = unlocked && editable ? editor.values : normalizeBiography(committed);
  const publicText = unlocked && editable ? publicEditor.values.biography : publicBiography;
  const currentEditor = currentField?.public ? publicEditor : editor;
  const busy = editor.busy || publicEditor.busy;
  const alignment = definition ? definition.value.alignment : creature.alignment;
  const notes = definition ? definition.value.notes : creature.notes;
  const toggle = (key: string) => setCollapsed(previous => {
    const next = new Set(previous);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });
  const section = (key: string, label: string, icon: string, value: string, entry?: Entry) => {
    const expanded = !collapsed.has(key);
    const edit = entry && panelActive && editable && !busy ? () => {
      if (!unlocked) onUnlock();
      setField(entry);
    } : undefined;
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
  async function savePublic() {
    if (!editing || !publicEditor.dirty || publicEditor.conflicts.length) return;
    if (publicText && !(await confirmAction({ title: 'Publicar a biografia para quem puder identificar este NPC?', action: 'Publicar' }))) return;
    await publicEditor.save();
  }
  return <div className="tab-content">
    {editor.supported && <div className="flexcol">
      <p className="color-text-lighter">Biografia privada deste token, sincronizada com o Host. Apenas o mestre e seus donos têm acesso. {unlocked && 'Salve os campos privados separadamente da variante.'}</p>
      {unlocked && editable && editor.conflicts.length > 0 && <div role="alert">
        <p>Outro editor alterou os campos abaixo. Revise antes de salvar.</p>
        {editor.conflicts.map(key => <details key={key}><summary>{[...privateEntries, ...CHARACTERISTICS].find(entry => entry.field === key)?.label ?? key}: texto atual</summary><EnrichedNpcDescription value={committed?.[key] ?? ''} /></details>)}
        <button type="button" disabled={editor.busy || !editable} onClick={editor.rebase}>Manter rascunho sobre a versão atual</button>
      </div>}
      {editor.error && <p role="alert">{editor.error}</p>}
      {editable && !unlocked && editor.dirty && <p className="color-text-lighter">Há um rascunho privado não salvo. Abra a edição para continuar.</p>}
      {editable && unlocked && editor.dirty && <div className="flexrow">
        <button type="button" className="button button-primary" disabled={editor.busy || editor.conflicts.length > 0} onClick={() => { void editor.save(); }}>{editor.busy ? 'Salvando…' : 'Salvar biografia'}</button>
        <button type="button" disabled={editor.busy} onClick={editor.discard}>Descartar rascunho</button>
      </div>}
    </div>}
    {publicEditor.supported && <div className="flexcol">
      {unlocked && editable && <p className="color-text-lighter">A biografia pública é visível a quem puder identificar este NPC no mapa. Os campos privados e as notas do bloco não serão publicados.</p>}
      {unlocked && editable && publicEditor.conflicts.length > 0 && <div role="alert">
        <p>Outro editor alterou a biografia pública. Revise antes de publicar.</p>
        <details><summary>Biografia pública: texto atual</summary><EnrichedNpcDescription value={publicBiography} /></details>
        <button type="button" disabled={busy} onClick={publicEditor.rebase}>Manter rascunho público sobre a versão atual</button>
      </div>}
      {publicEditor.error && <p role="alert">{publicEditor.error}</p>}
      {editable && !unlocked && publicEditor.dirty && <p className="color-text-lighter">Há um rascunho público não publicado. Abra a edição para continuar.</p>}
      {editable && unlocked && publicEditor.dirty && <div className="flexrow">
        <button type="button" className="button button-primary" disabled={busy || publicEditor.conflicts.length > 0} onClick={() => { void savePublic(); }}>Salvar biografia pública</button>
        <button type="button" disabled={busy} onClick={publicEditor.discard}>Descartar rascunho público</button>
      </div>}
    </div>}
    {copyError && <p role="alert">{copyError}</p>}
    {editable && !unlocked && !anyPrivate && !publicText && <div className="biography-empty empty-state-container">
      <button type="button" className="button button-tertiary" onClick={onUnlock}><i className="fas fa-feather" /> Modo Edição</button>
    </div>}
    {currentField ? <article className="flexible-editor-container singleton">
      <label htmlFor={id + '-long'}>{currentField.label}</label>
      <textarea id={id + '-long'} rows={12} maxLength={biographyLimit(currentField.field)} disabled={!editing}
        value={currentEditor.values[currentField.field]} onChange={event => { if (editing) currentEditor.change(currentField.field, event.target.value); }} />
      <div className="flexrow"><button type="button" disabled={busy} onClick={() => setField(null)}>Voltar à biografia</button></div>
    </article> : <>
      <div className="tidy-tab-column flexcol">
        {editor.supported && (values.biography || showAll) && section('biography', BIOGRAPHY.label, BIOGRAPHY.icon, values.biography, BIOGRAPHY)}
        {(publicText || showAll) && section('public-biography', PUBLIC_BIOGRAPHY.label, PUBLIC_BIOGRAPHY.icon, publicText, PUBLIC_BIOGRAPHY)}
        {notes?.length ? section('catalog-notes', 'Notas do bloco (compêndio)', 'fa-book-open', notes.join('\n\n')) : null}
      </div>
      <div className="tidy-tab-row flexrow">
        {editor.supported && (showAll || PERSONALITY.some(entry => values[entry.field])) && <div className="tidy-tab-column flexcol">
          {PERSONALITY.filter(entry => showAll || values[entry.field]).map(entry => section(entry.field, entry.label, entry.icon, values[entry.field], entry))}
        </div>}
        {(alignment || definition || (editor.supported && (showAll || CHARACTERISTICS.some(entry => values[entry.field])))) && <div className="tidy-tab-column flexcol">
          <div className="biography-editor-title title-underlined"><h3 className="font-title-small flexrow">
            <i className="fa-solid fa-address-card flexshrink" /><span className="flex1">Características</span>
          </h3><GoldHeaderUnderline /></div>
          <ul className="biography-entries">
            {(alignment || definition) && <li className="form-group"><label className="biography-entry-label" htmlFor={id + '-block-alignment'}>Alinhamento do bloco</label>
              <div className="form-fields">{definition ? <input id={id + '-block-alignment'} className="biography-entry-value" value={alignment ?? ''}
                disabled={!panelActive || definition.disabled} onChange={event => {
                  if (panelActive && !definition.disabled) definition.change({ ...definition.value, alignment: event.target.value || undefined });
                }} /> : <span id={id + '-block-alignment'} className="biography-entry-value user-select-text">{alignment}</span>}</div></li>}
            {editor.supported && CHARACTERISTICS.filter(entry => showAll || values[entry.field]).map(entry => <li key={entry.field} className="form-group">
              <label className="biography-entry-label" htmlFor={id + '-' + entry.field}>{entry.label}</label>
              <div className="form-fields">{unlocked && editable ? <input id={id + '-' + entry.field} className="biography-entry-value" type="text" maxLength={biographyLimit(entry.field)} disabled={!editing} value={values[entry.field]} onFocus={event => event.currentTarget.select()} onChange={event => { if (editing) editor.change(entry.field, event.target.value); }} />
                : <span id={id + '-' + entry.field} className="biography-entry-value user-select-text">{values[entry.field]}</span>}</div>
            </li>)}
          </ul>
        </div>}
      </div>
    </>}
    {!editor.supported && !notes?.length && !alignment && <p className="color-text-lighter">Nenhuma descrição disponível.</p>}
    {editable && (!unlocked || onFinish) && <div className="sheet-footer flexrow biography-footer"><div className="footer-content-right flexrow">
      <button type="button" className="button button-icon-only button-primary flexshrink" aria-label={unlocked ? 'Encerrar edição privada' : 'Editar biografia'}
        title={unlocked ? 'Encerrar edição privada' : 'Editar biografia'} disabled={editor.busy}
        onClick={unlocked ? onFinish : onUnlock}><i className={unlocked ? 'fas fa-lock' : 'fas fa-feather'} aria-hidden="true" /></button>
    </div></div>}
  </div>;
}
