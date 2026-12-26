import { type ReactNode, useRef } from 'react';
import '../../css/foundry-bridge.css';
import { useSheetEscape } from './window-escape';
import { useModalFocus } from '../overlays/modal-focus';
import { ConfiguredHeaderControls } from '../components/ConfiguredHeaderControls';
import { SheetSettingsButton } from '../applications/SheetSettingsButton';
import type { SheetConfigurationTarget } from '../settings/sheet-configuration';
import type { ProjetoRpgHeaderControl, ProjetoRpgTidyApi } from '../ProjetoRpgTidyApi';
import { TidyContextMenuBoundary } from '../context-menu/FloatingContextMenu';
import type { TidyTheme } from '../types';
import { sheetStyleClasses, useTidyTheme } from '../theme/engine';
import type { ThemeDocumentTarget } from '../theme/types';
import { themeScopeAttribute } from '../persistence-scope';
import { useTidySettingsStore } from '../settings/store';

export interface SheetWindowProps {
  /** Extra Quadrone sheet classes, e.g. `"actor npc"` or `"item weapon"`. */
  sheetClass: string;
  /** Use the upstream two-column item/container window structure. */
  itemLayout?: boolean;
  /** Optional document ID for per-sheet Theme 3.0 CSS custom properties. */
  sheetId?: string;
  themeTarget?: ThemeDocumentTarget;
  /** When true, omits the full-screen modal backdrop so the sheet fits inside a floating window manager. */
  floating?: boolean;
  /** Temporarily yield the tabletop to a local destination picker without unmounting the draft. */
  suspended?: boolean;
  title: string;
  subtitle?: string;
  iconClass?: string;
  theme: TidyTheme;
  onToggleTheme: () => void;
  canEdit?: boolean;
  unlocked?: boolean;
  onToggleUnlocked?: () => void;
  modeLabels?: { locked: string; unlocked: string };
  editInSidebar?: boolean;
  editInTitle?: boolean;
  compactActorHeader?: boolean;
  headerControls?: readonly ProjetoRpgHeaderControl[];
  extensionApi?: ProjetoRpgTidyApi;
  controlContext?: unknown;
  extraHeaderActions?: ReactNode;
  /** Item publication or other read-only metadata alongside the window controls. */
  itemHeaderLabel?: ReactNode;
  errorBanner?: string | null;
  onDismissError?: () => void;
  onClose: () => void;
  children: ReactNode;
}

/**
 * Shared Quadrone ApplicationV2 modal/window frame used by all ported React sheets
 * (`TidyNpcSheet`, `TidyItemSheet`, `TidyContainerSheet`, `TidyGroupSheet`,
 * `TidyEncounterSheet`, `TidyVehicleSheet`, `TidyFactionSheet`, `TidyActorLimitedSheet`).
 */
export function SheetWindow({
  sheetClass,
  itemLayout = false,
  sheetId,themeTarget,
  floating = false,
  suspended = false,
  title,
  subtitle,
  iconClass = 'fas fa-scroll',
  theme,
  onToggleTheme,
  canEdit = false,
  unlocked = false,
  onToggleUnlocked,
  modeLabels,
  editInSidebar = false,
  editInTitle = false,
  compactActorHeader = false,
  headerControls = [],
  extensionApi,
  controlContext,
  extraHeaderActions, itemHeaderLabel,
  errorBanner,
  onDismissError,
  onClose,
  children,
}: SheetWindowProps) {
  const { scope } = useTidySettingsStore();
  const root = useRef<HTMLDivElement>(null);
  const classNames=sheetClass.split(/\s+/);
  const type=classNames.includes('container')?'container':classNames.includes('faction')?'faction':classNames[1];
  const target: SheetConfigurationTarget | undefined=sheetId&&type&&type!=='limited'&&(classNames.includes('actor')||classNames.includes('item'))?{id:sheetId,documentName:classNames.includes('item')?'Item':'Actor',type}:undefined;
  const themeDoc: ThemeDocumentTarget | undefined = themeTarget ?? (target?.id ? { id: target.id, documentName: target.documentName, type: target.type } : undefined);
  const themeSettings = useTidyTheme(themeDoc);
  useSheetEscape(root, floating, onClose);
  useModalFocus(root, !floating && !suspended);

  const modeLabel = unlocked ? (modeLabels?.unlocked ?? 'Alternar para Modo Jogo') : (modeLabels?.locked ?? 'Alternar para Modo Edição');
  const modeToggle = canEdit && onToggleUnlocked && (
    <button type="button" className={`header-control${unlocked ? ' active' : ''}${editInSidebar ? ' item-reference-lock' : ''}${compactActorHeader ? ' npc-mode-toggle' : ''}`}
      title={modeLabel} aria-label={editInSidebar || editInTitle ? modeLabel : undefined} aria-pressed={unlocked} onClick={onToggleUnlocked}>
      <i className={`fas fa-${unlocked ? 'lock-open' : 'lock'}`} aria-hidden="true" />
      {!editInSidebar && !editInTitle && <span>{unlocked ? 'Edição' : 'Jogo'}</span>}
    </button>
  );

  const windowElement = (
    <div
      className={`tidy5e-sheet application quadrone ${sheetClass}${itemLayout ? ' item-layout' : ''} themed ${theme}${sheetStyleClasses(themeSettings)}${floating ? ' floating' : ''}`}
      {...(sheetId ? { 'data-tidy-sheet-id': sheetId } : {})}
      id={themeTarget?.sheetElementId}
      data-tidy-theme-scope={scope ? themeScopeAttribute(scope) : undefined}
      ref={root}
      data-tidy-window=""
      role="dialog"
      tabIndex={floating ? undefined : -1}
      aria-modal={!floating && !suspended}
      aria-hidden={suspended || undefined}
      aria-label={title}
    >
        <div className="window-header">
          <div className="window-header-left">
            {itemLayout ? (
              <div className="header-over-sidebar theme-dark">
                {editInSidebar && modeToggle}
                <i className={`${iconClass} color-text-gold`} aria-hidden="true" />
                <span className="header-item-type-label truncate" title={subtitle}>{subtitle}</span>
              </div>
            ) : compactActorHeader ? (
              <>{modeToggle}{!floating && <span className="font-default-small color-text-lighter">{title}</span>}</>
            ) : (
              <>
                <i className={`${iconClass} color-text-gold`} />
                <h2 className="window-title">{title}</h2>
                {editInTitle && modeToggle}
                {subtitle && (
                  <span className="font-default-small color-text-lighter">({subtitle})</span>
                )}
              </>
            )}
            {itemLayout && itemHeaderLabel}
          </div>

          <div className="window-controls">
            <ConfiguredHeaderControls controls={headerControls} target={target} context={controlContext}/>
            {itemLayout && extraHeaderActions}
            {target&&<SheetSettingsButton doc={{...target,...themeTarget,id:sheetId!}} sheetTitle={title} controls={headerControls} api={extensionApi}/>}

            {!itemLayout && extraHeaderActions}

            {!editInSidebar && !editInTitle && modeToggle}

            <button
              type="button"
              className="header-control"
              title={theme === 'theme-dark' ? 'Mudar para tema claro' : 'Mudar para tema escuro'}
              onClick={onToggleTheme}
            >
              <i className={`fas fa-${theme === 'theme-dark' ? 'sun' : 'moon'}`} />
            </button>

            <button
              type="button"
              className="header-control"
              aria-label="Fechar ficha"
              title="Fechar ficha (Esc)"
              onClick={onClose}
            >
              <i className="fas fa-times" />
            </button>
          </div>
        </div>

        <div className="window-content">
          {errorBanner && (
            <div
              className="flexrow"
              role="alert"
              style={{
                padding: '0.4rem 0.85rem',
                background: 'rgba(154, 42, 48, 0.35)',
                borderBottom: '1px solid rgba(255, 120, 120, 0.35)',
                color: '#ffd5d7',
                gap: '0.5rem',
              }}
            >
              <i className="fas fa-triangle-exclamation" />
              <span className="flex1 font-default-small">{errorBanner}</span>
              {onDismissError && (
                <button
                  type="button"
                  className="unbutton"
                  aria-label="Dispensar aviso"
                  onClick={onDismissError}
                >
                  <i className="fas fa-times" />
                </button>
              )}
            </div>
          )}

          {children}
        </div>
    </div>
  );

  return (
    <TidyContextMenuBoundary>
      {floating ? (
        windowElement
      ) : (
        <div
          className="tidy5e-modal-backdrop"
          style={suspended ? { display: 'none' } : undefined}
          aria-hidden={suspended || undefined}
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget) onClose();
          }}
        >
          {windowElement}
        </div>
      )}
    </TidyContextMenuBoundary>
  );
}
