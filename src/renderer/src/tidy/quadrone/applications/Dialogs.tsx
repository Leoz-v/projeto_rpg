import { GoldHeaderUnderline } from '../components/GoldHeaderUnderline';
import { type ReactNode, useState } from 'react';
import { type ProjetoRpgTidyApi, tidy5eProjetoRpgApi } from '../ProjetoRpgTidyApi';
import { SheetWindow } from '../sheets/SheetWindow';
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
