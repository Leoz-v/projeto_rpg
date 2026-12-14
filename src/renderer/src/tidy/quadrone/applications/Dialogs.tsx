import { GoldHeaderUnderline } from '../components/GoldHeaderUnderline';
import { type ReactNode, useId, useRef, useState } from 'react';
import { type ProjetoRpgTidyApi, tidy5eProjetoRpgApi } from '../ProjetoRpgTidyApi';
import { SheetWindow } from '../sheets/SheetWindow';
import type { JournalEntry } from '../tabs/JournalTab';
import type { TidyTheme } from '../types';

export interface DocumentSheetDialogProps {
  title: string;
  subtitle?: string;
  /** Additional native dialog selectors, e.g. tidy-sheet-settings. */
  dialogClass?: string;
  iconClass?: string;
  confirmLabel?: string;
  /** Applications with native in-content controls do not need a second footer. */
  hideFooter?: boolean;
  suspended?: boolean;
  /** Native application-specific footer, when the shared confirm/cancel bar is unsuitable. */
  footerContent?: ReactNode;
  initialTheme?: TidyTheme;
  contentClass?: string;
  cancelLabel?: string;
  onConfirm?: () => void;
  onClose: () => void;
  api?: ProjetoRpgTidyApi;
  children: ReactNode;
}

/**
 * 1-to-1 React port of `DocumentSheetDialog.svelte.ts`.
 */
export function DocumentSheetDialog({
  title,
  subtitle,
  dialogClass = '',
  iconClass = 'fas fa-window-maximize',
  confirmLabel,
  hideFooter = false,
  suspended = false,
  footerContent,
  initialTheme,
  contentClass = '',
  cancelLabel = 'Fechar',
  onConfirm,
  onClose,
  api = tidy5eProjetoRpgApi,
  children,
}: DocumentSheetDialogProps) {
  const [theme, setTheme] = useState<TidyTheme>(initialTheme ?? api.config.defaultTheme);

  return (
    <SheetWindow
      sheetClass={`dialog ${dialogClass}`}
      suspended={suspended}
      title={title}
      subtitle={subtitle}
      iconClass={iconClass}
      theme={theme}
      onToggleTheme={() => {
        setTheme((t) => (t === 'theme-dark' ? 'theme-light' : 'theme-dark'));
      }}
      onClose={onClose}
    >
      <div className={`dialog-content-container ${contentClass ? contentClass + ' ' : ''}flexcol`}>
        {children}
      </div>
      {footerContent ?? (!hideFooter && <footer className="button-bar">
        <button type="button" className="button button-secondary" onClick={onClose}>
          {cancelLabel}
        </button>
        {onConfirm && confirmLabel && (
          <button type="button" className="button button-primary" onClick={onConfirm}>
            {confirmLabel}
          </button>
        )}
      </footer>)}
    </SheetWindow>
  );
}

/**
 * 1-to-1 React port of `JournalEntryApplication.svelte.ts`.
 */
export function JournalEntryDialog({
  entry,
  canEdit = true,
  onSave,
  onDelete,
  onClose,
}: {
  entry: JournalEntry;
  canEdit?: boolean;
  onSave: (next: JournalEntry) => void;
  onDelete?: () => void;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(entry.title);
  const [content, setContent] = useState(entry.content);

  return (
    <DocumentSheetDialog
      title={title || 'Anotação'}
      subtitle="Diário"
      iconClass="fas fa-book-open"
      confirmLabel={canEdit ? 'Salvar' : undefined}
      onConfirm={
        canEdit
          ? () => {
              onSave({ ...entry, title: title.trim() || 'Sem título', content, updatedAt: new Date().toISOString() });
              onClose();
            }
          : undefined
      }
      onClose={onClose}
    >
      <div className="flexcol" style={{ gap: '0.75rem' }}>
        <label className="flexcol" style={{ gap: '0.25rem' }}>
          <span className="font-label-medium color-text-gold">Título</span>
          <input
            type="text"
            disabled={!canEdit}
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
            }}
            className="dialog-text-field"
          />
        </label>
        <label className="flexcol" style={{ gap: '0.25rem' }}>
          <span className="font-label-medium color-text-gold">Conteúdo</span>
          <textarea
            rows={14}
            disabled={!canEdit}
            value={content}
            onChange={(e) => {
              setContent(e.target.value);
            }}
            className="dialog-textarea"
          />
        </label>
        {canEdit && onDelete && (
          <div>
            <button
              type="button"
              className="button button-secondary button-small"
              onClick={() => {
                onDelete();
                onClose();
              }}
            >
              <i className="fas fa-trash" /> Excluir Anotação
            </button>
          </div>
        )}
      </div>
    </DocumentSheetDialog>
  );
}

/**
 * 1-to-1 React port of `SectionSelectorApplication.svelte.ts`.
 */
export function SectionSelectorDialog({
  itemName,
  currentSection,
  availableSections,
  initialTheme,
  onSelectSection,
  onClose,
}: {
  itemName: string;
  currentSection?: string;
  availableSections: readonly string[];
  initialTheme?: TidyTheme;
  onSelectSection: (sectionName: string | null) => void;
  onClose: () => void;
}) {
  const [customSection, setCustomSection] = useState(currentSection ?? '');
  const [search,setSearch] = useState('');
  const select = (name:string|null) => { onSelectSection(name); onClose(); };
  return <DocumentSheetDialog dialogClass="tidy-section-selector-application scrollable-window-content" title="Escolher seção" subtitle={itemName} iconClass="fas fa-folder-open" initialTheme={initialTheme} hideFooter onClose={onClose}>
    <h2>Seções</h2>
    <form onSubmit={event=>{event.preventDefault();event.stopPropagation();if(customSection.trim())select(customSection.trim());}}>
      <fieldset>
        <legend>Criar nova<GoldHeaderUnderline /></legend>
        <div className="flexrow button-bar">
          <input type="text" className="flex2" autoFocus aria-label="Nome da nova seção" placeholder="Nome da seção" value={customSection} onFocus={event=>event.currentTarget.select()} onChange={event=>setCustomSection(event.target.value)} />
          <button type="submit" className="button flex1" disabled={!customSection.trim()}>Salvar</button>
        </div>
      </fieldset>
    </form>
    <fieldset>
      <legend>Seções existentes<GoldHeaderUnderline /></legend>
      <search className="clearable-input"><span className="icon-and-input"><i className="fa-fw fa-solid fa-magnifying-glass" /><input type="text" aria-label="Buscar seção" value={search} onChange={event=>setSearch(event.target.value)} /></span>
        {search && <button type="button" className="unbutton clear-input" aria-label="Limpar busca" onClick={()=>setSearch('')}><i className="fas fa-xmark fa-fw" /></button>}
      </search>
      <section className="existing-sections">
        <button type="button" className={`button button-toggle${!currentSection ? ' button-primary' : ''}`} aria-pressed={!currentSection} onClick={()=>select(null)}>{!currentSection && <i className="fa-solid fa-check" />} Usar padrão</button>
        {availableSections.filter(section=>section.toLocaleLowerCase('pt-BR').includes(search.trim().toLocaleLowerCase('pt-BR'))).map(section=><button key={section} type="button" className={`button button-toggle${currentSection===section?' active':''}`} aria-pressed={currentSection===section} onClick={()=>select(section)}>{currentSection===section && <i className="fa-solid fa-check" />} {section}</button>)}
      </section>
    </fieldset>
  </DocumentSheetDialog>;
}

/**
 * React presentation of MaxPreparedSpellsConfig.svelte. The caller must supply
 * an authorized, revision-checked save for the identified class document.
 * Foundry expression syntax is not assumed to be supported by the VTT.
 */
export function MaxPreparedSpellsDialog({
  className,
  currentFormula,
  derivedValue,
  examples = [],
  initialTheme,
  onSave,
  onClose,
}: {
  className: string;
  currentFormula: string;
  derivedValue?: number;
  /** Only expressions supported and supplied by the authoritative host. */
  examples?: readonly { label: string; value: string }[];
  initialTheme?: TidyTheme;
  /** Resolve success only after authorization, revision validation and persistence. */
  onSave: (formula: string) => Promise<{ ok: true } | { ok: false; message: string }>;
  onClose: () => void;
}) {
  const fieldId = useId();
  const [formula, setFormula] = useState(currentFormula);
  const [original] = useState(currentFormula);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const stale = original !== currentFormula;

  const save = async () => {
    if (inFlight.current || stale) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await onSave(formula);
      if (result.ok) {
        onClose();
      } else {
        setError(result.message);
      }
    } catch {
      setError('Não foi possível salvar a fórmula.');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  return (
    <DocumentSheetDialog
      title="Máximo de Magias Preparadas"
      subtitle={className}
      dialogClass="tidy-max-prepared-spells-application"
      iconClass="fas fa-wand-sparkles"
      initialTheme={initialTheme}
      onClose={() => { if (!inFlight.current) onClose(); }}
      footerContent={
        <div className="button-bar">
          <button type="button" className="button button-primary" disabled={busy || stale} onClick={() => { void save(); }}>
            <i className="fas fa-save" aria-hidden="true" /> Salvar alterações
          </button>
        </div>
      }
    >
      <div className="form-group">
        <label htmlFor={fieldId}>Fórmula</label>
        <div className="form-fields">
          <input id={fieldId} type="text" placeholder="0" value={formula} disabled={busy || stale} onChange={event => setFormula(event.target.value)} />
        </div>
        {derivedValue !== undefined && <p className="hint">Valor calculado pelas regras: {derivedValue}</p>}
      </div>
      {examples.length > 0 && <>
        <br />
        <h3>Exemplos de fórmulas</h3>
        <p className="flex-row flex-wrap sample-formulas">
          {examples.map(example => <button key={example.value} type="button" className="button button-secondary" disabled={busy || stale} onClick={() => setFormula(example.value)}>{example.label}</button>)}
        </p>
      </>}
      {(stale || error) && <p role="alert">{stale ? 'A fórmula foi alterada. Reabra a configuração para editar a versão atual.' : error}</p>}
    </DocumentSheetDialog>
  );
}
