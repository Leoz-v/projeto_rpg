import { useTabPanelAttributes, useTabPanelActive } from '../components/TidyPersistentTab';
import { useId, useState } from 'react';
import { biographyLimit } from '../biography';
import { SheetProse, plainSheetProse } from '../components/SheetProse';
import { SheetProseEditor } from '../components/SheetProseEditor';
import { DescriptionControls } from '../components/DescriptionControls';
import { GoldHeaderUnderline } from '../components/GoldHeaderUnderline';
import type { TidyBiographyStub, TidyCharacterContext } from '../types';

const BIO_FIELDS: readonly { field: keyof TidyBiographyStub; label: string }[] = [
  { field: 'alignment', label: 'Alinhamento' },
  { field: 'gender', label: 'Gênero' },
  { field: 'age', label: 'Idade' },
  { field: 'height', label: 'Altura' },
  { field: 'weight', label: 'Peso' },
  { field: 'eyes', label: 'Olhos' },
  { field: 'skin', label: 'Pele' },
  { field: 'hair', label: 'Cabelo' },
  { field: 'faith', label: 'Fé' },
];

const PERSONALITY_ENTRIES: readonly {
  field: keyof TidyBiographyStub;
  icon: string;
  label: string;
}[] = [
  { field: 'trait', icon: 'fa-puzzle-piece', label: 'Traços de Personalidade' },
  { field: 'ideal', icon: 'fa-seedling', label: 'Ideais' },
  { field: 'bond', icon: 'fa-link', label: 'Vínculos' },
  { field: 'flaw', icon: 'fa-heart-crack', label: 'Defeitos' },
];

const DESCRIPTION_ENTRIES: readonly {
  field: keyof TidyBiographyStub;
  icon: string;
  label: string;
}[] = [
  { field: 'appearance', icon: 'fa-image-portrait', label: 'Aparência' },
  { field: 'biography', icon: 'fa-book-user', label: 'Biografia' },
];

/** Private host biography, with explicit saves and a legacy local-only fallback. */
export function BiographyTab({ ctx }: { ctx: TidyCharacterContext }) {
  const panel = useTabPanelAttributes('biography');
  const { bioStub, setBioStubField, unlocked, setUnlocked, canEdit, biographyEditor: editor } = ctx;
  const idPrefix = useId();
  const panelActive = useTabPanelActive();
  const editing = panelActive && unlocked && canEdit && !editor?.busy;
  const [field, setField] = useState<keyof TidyBiographyStub | null>(null);
  if (field !== null && (!panelActive || !unlocked || !canEdit)) setField(null);
  const currentField = field !== null && panelActive && unlocked && canEdit ? [...DESCRIPTION_ENTRIES, ...PERSONALITY_ENTRIES].find(entry => entry.field === field) : undefined;
  const [copyError, setCopyError] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const hasDescriptions = DESCRIPTION_ENTRIES.some(({ field }) => bioStub[field] !== '');
  const hasPersonalityEntries = PERSONALITY_ENTRIES.some(({ field }) => bioStub[field] !== '');
  const hasBioFieldValues = BIO_FIELDS.some(({ field }) => bioStub[field] !== '');
  const isEmpty = !hasDescriptions && !hasPersonalityEntries && !hasBioFieldValues;

  const toggle = (key: string): void => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const renderSection = (entry: { field: keyof TidyBiographyStub; icon: string; label: string }) => {
    const isExpanded = !collapsed.has(entry.field);
    const value = bioStub[entry.field];
    if (value === '' && !unlocked) return null;
    return (
      <article key={entry.field} className="biography-editor-container collapsible-editor" data-prop={entry.field}>
        <div className="biography-editor-title">
          <h3 className="font-title-small flexrow">
            <button
              type="button"
              className="title unbutton"
              aria-expanded={isExpanded}
              onClick={() => {
                toggle(entry.field);
              }}
            >
              <i className={`fa-solid ${entry.icon} flexshrink`} />
              <span className="flex1">{entry.label}</span>
              {value !== '' && <i className={`fas fa-angle-right fa-fw expand-indicator${isExpanded ? ' expanded' : ''}`} />}
            </button>
            <DescriptionControls label={entry.label} value={value} plainText={plainSheetProse(value)} theme={ctx.theme} active={panelActive} onError={setCopyError}
              onEdit={canEdit && unlocked && !editor?.busy ? () => { setField(entry.field); } : undefined} />
          </h3>
          <GoldHeaderUnderline />
        </div>
        {isExpanded && (
          <div className="editor">
            <div data-target={entry.field} className="user-select-text" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}><SheetProse value={value}/></div>
          </div>
        )}
      </article>
    );
  };

  return (
    <div {...panel}>
      <div className="tab-content">
        {editor?.supported ? (
          <div className="flexcol" style={{ gap: '0.4rem', marginBottom: '0.75rem' }}>
            <span className="color-text-lighter">Biografia privada, sincronizada com o Host. Somente o dono e o mestre podem acessar.</span>
            {editor.hasLegacy && canEdit && unlocked && <button type="button" disabled={editor.busy} onClick={editor.importLegacy}>Importar campos locais vazios na ficha</button>}
            {unlocked && canEdit && editor.conflicts.length > 0 && <div role="alert" className="flexcol">
              <span>Outro editor alterou: {editor.conflicts.join(', ')}. Descarte ou confirme que deseja manter o rascunho antes de salvar.</span>
              <button type="button" disabled={editor.busy} onClick={editor.rebase}>Manter rascunho sobre a versão atual</button>
            </div>}
            {editor.error && <p role="alert">{editor.error}</p>}
            {canEdit && unlocked && editor.dirty && <div className="flexrow">
              <button type="button" className="button button-primary" disabled={editor.busy || editor.conflicts.length > 0} onClick={() => { void editor.save(); }}>{editor.busy ? 'Salvando…' : 'Salvar biografia'}</button>
              <button type="button" disabled={editor.busy} onClick={editor.discard}>Descartar rascunho</button>
            </div>}
          </div>
        ) : canEdit ? <div className="tidy5e-stub-banner">Host anterior: alterações ficam apenas neste navegador.</div> : <p className="color-text-lighter">Biografia privada indisponível.</p>}

        {copyError && <p role="alert">{copyError}</p>}
        {currentField ? <article className="flexible-editor-container singleton">
          <label htmlFor={idPrefix + '-long'}>{currentField.label}</label>
          <SheetProseEditor id={idPrefix + '-long'} rows={12} maxLength={biographyLimit(currentField.field)} disabled={!editing}
            value={bioStub[currentField.field]} onValueChange={value => { if (editing) setBioStubField(currentField.field, value); }} />
          <button type="button" className="button button-secondary" disabled={editor?.busy} onClick={() => setField(null)}>Voltar à biografia</button>
        </article> : <>
        {isEmpty && !unlocked && canEdit && (
          <div className="biography-empty empty-state-container">
            <button type="button" className="button button-tertiary" onClick={() => setUnlocked(true)}>
              <i className="fas fa-feather" /> Modo Edição
            </button>
          </div>
        )}
        {(hasDescriptions || unlocked) && (
          <div className="tidy-tab-column flexcol">
            {DESCRIPTION_ENTRIES.map(renderSection)}
          </div>
        )}

        <div className="tidy-tab-row flexrow">
          {(hasPersonalityEntries || unlocked) && (
            <div className="tidy-tab-column flexcol">
              {PERSONALITY_ENTRIES.map(renderSection)}
            </div>
          )}

          {(hasBioFieldValues || unlocked) && <div className="tidy-tab-column flexcol">
            <div className="biography-editor-title title-underlined">
              <h3 className="font-title-small flexrow">
                <i className="fa-solid fa-address-card flexshrink" />
                <span className="flex1">Características Físicas</span>
              </h3>
              <GoldHeaderUnderline />
            </div>
            <ul className="biography-entries">
              {BIO_FIELDS.filter(({ field }) => unlocked || bioStub[field] !== '').map(({ field, label }) => (
                <li key={field} className="form-group">
                  <label className="biography-entry-label" htmlFor={`${idPrefix}-${field}`}>
                    {label}
                  </label>
                  <div className="form-fields">
                    {unlocked && canEdit ? <input
                      id={`${idPrefix}-${field}`}
                      maxLength={biographyLimit(field)}
                      type="text"
                      className="biography-entry-value"
                      disabled={!editing}
                      onFocus={event => event.currentTarget.select()}
                      value={bioStub[field]}
                      onChange={(e) => {
                        setBioStubField(field, e.target.value);
                      }}
                    /> : <span id={`${idPrefix}-${field}`} className="biography-entry-value">{bioStub[field]}</span>}
                  </div>
                </li>
              ))}
            </ul>
          </div>}
        </div>

        </>}
        {canEdit && !unlocked && (
          <div className="sheet-footer flexrow biography-footer">
            <div className="footer-content-right flexrow">
              <button
                type="button"
                className="button button-icon-only button-primary flexshrink"
                aria-label="Editar biografia"
                title="Editar biografia"
                onClick={() => {
                  setUnlocked(true);
                }}
              >
                <i className="fas fa-feather" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
