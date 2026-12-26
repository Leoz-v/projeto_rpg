import { type ReactNode, useState } from 'react';
import { type ProjetoRpgTidyApi, tidy5eProjetoRpgApi, useTidyExtensions } from '../ProjetoRpgTidyApi';
import { TidyContextMenuProvider, useTidyContextMenu } from '../context-menu/FloatingContextMenu';
import { buildGroupMemberContextMenu } from '../context-menu/builders';
import type { TidyFactionSheetData } from '../host-api';
import { useTidyTheme } from '../theme/engine';
import type { TidyTheme } from '../types';
import { SheetWindow } from './SheetWindow';
import { SecondaryActorPortrait } from './SecondaryActorPortrait';
import { extensionEnabled, SafeExtension } from '../components/ExtensionBoundary';
import { TidyTabs } from '../components/TidyTabs';
import { useActorTabs } from '../components/useActorTabs';
import { TidyPersistentTab, tabPanelAttributes } from '../components/TidyPersistentTab';
import { useTidySettingsStore } from '../settings/store';

export interface TidyFactionSheetProps {
  faction: TidyFactionSheetData;
  isGm?: boolean;
  unlocked?: boolean;
  onToggleUnlocked?: () => void;
  onOpenMember?: (memberId: string) => void;
  onOpenRenown?: (memberId: string) => void;
  onRemoveMember?: (memberId: string) => void;
  /** Authoritative editing controls supplied by the host. */
  managementPanel?: ReactNode | ((unlocked: boolean) => ReactNode);
  /** Read-only or editable diplomatic relationships. */
  relationshipsPanel?: ReactNode | ((unlocked: boolean) => ReactNode);
  floating?: boolean;
  onClose: () => void;
  api?: ProjetoRpgTidyApi;
}


/**
 * React port of `Tidy5eFactionSheetQuadrone` (`FactionSheet.svelte`).
 */
export function TidyFactionSheet(props: TidyFactionSheetProps) {
  const { scope } = useTidySettingsStore();
  const key = JSON.stringify([scope?.campaignId, scope?.playerId, props.faction.id, props.isGm ?? false]);
  return <TidyContextMenuProvider key={key}><FactionSheetInstance {...props} /></TidyContextMenuProvider>;
}

function FactionSheetInstance({
  faction,
  isGm = false,
  unlocked,
  onToggleUnlocked,
  onOpenMember,
  onOpenRenown,
  onRemoveMember,
  managementPanel,
  relationshipsPanel,
  floating = false,
  onClose,
  api = tidy5eProjetoRpgApi,
}: TidyFactionSheetProps) {
  useTidyExtensions(api);
  const [theme, setTheme] = useState<TidyTheme>(api.config.defaultTheme);
  const [internalUnlocked, setInternalUnlocked] = useState(false);
  const effectiveUnlocked = isGm && (unlocked ?? internalUnlocked);
  const toggleUnlocked = onToggleUnlocked ?? (() => setInternalUnlocked((v) => !v));
  const { openMenu } = useTidyContextMenu();
  useTidyTheme({ id: faction.id, documentName: 'Actor', type: 'faction' });

  const sheetCtx = { sheetKind: 'faction' as const, faction, isGm };
  const headerControls = api
    .getRegisteredHeaderControls()
    .filter((c) => extensionEnabled(c.id, c.visible, sheetCtx));
  const customTabs = api
    .getRegisteredFactionTabs()
    .filter((t) => extensionEnabled(t.id, t.enabled, sheetCtx));
  const tabSelection = useActorTabs([
    { id: 'members', title: `Membros (${faction.members.length})`, iconClass: 'fas fa-users' },
    { id: 'description', title: 'Descrição', iconClass: 'fas fa-book-open' },
    { id: 'relationships', title: 'Relações', iconClass: 'fas fa-handshake', available: relationshipsPanel != null },
  ], customTabs, 'members', { documentName: 'Actor', type: 'faction', id: faction.id });

  return (
    <SheetWindow
      extensionApi={api}
      floating={floating}
      sheetClass={`actor group faction ${effectiveUnlocked ? 'sheet-mode-edit' : 'sheet-mode-play'}`}
      compactActorHeader
      editInTitle
      canEdit={isGm}
      unlocked={effectiveUnlocked}
      onToggleUnlocked={toggleUnlocked}
      sheetId={faction.id}
      title={faction.name}
      subtitle="Facção"
      iconClass="fas fa-flag"
      theme={theme}
      onToggleTheme={() => {
        setTheme((t) => (t === 'theme-dark' ? 'theme-light' : 'theme-dark'));
      }}
      headerControls={headerControls}
      controlContext={sheetCtx}
      onClose={onClose}
    >
      <header className="sheet-header flexcol theme-dark">
        <div className="sheet-header-content flexrow" style={{ padding: '0.5rem 1rem', gap: '0.75rem' }}>
          <div className="actor-details-container flexcol flex1">
            <h1 className="actor-name" style={{ margin: 0 }}>
              <span>{faction.name}</span>
            </h1>
            {faction.motto && (
              <span className="font-default-small color-text-gold" style={{ fontStyle: 'italic' }}>
                “{faction.motto}”
              </span>
            )}
          </div>
          <div className="actor-vitals-container secondary-actor-portrait">
            <SecondaryActorPortrait image={faction.image} name={faction.name} icon="fas fa-flag" />
          </div>
        </div>

        <div className="tabs-row">
          <TidyTabs tabs={tabSelection.tabs} selectedTabId={tabSelection.selectedTabId}
              extraTabs={tabSelection.extraTabs} onTabSelected={tabSelection.selectTab}
              onExtraTab={tabSelection.onExtraTab} cssClass="actor-tabs"
              label="Seções da facção" tabContext={sheetCtx} />
        </div>
      </header>

      <div className="sheet-body">
        <div className="main-content">
          <div className={tabSelection.contentsClass} style={tabSelection.contentsStyle}>
            <TidyPersistentTab active={tabSelection.isTabActive('members')} available={tabSelection.isTabAvailable('members')}>
              <div {...tabPanelAttributes('members', tabSelection.isTabActive('members'), 'tidy-tab members')}>
                <div className="tab-content">
                  <section className="tidy-table">
                    <header className="tidy-table-header-row theme-dark">
                      <div className="tidy-table-header-cell header-label-cell primary">
                        <h3>Membros</h3>
                      </div>
                      <div className="tidy-table-header-cell faction-rank-column" data-tidy-column-key="rank">
                        Patente
                      </div>
                      <div className="tidy-table-header-cell faction-renown-column" data-tidy-column-key="renown">
                        Renome
                      </div>
                    </header>
                    <div className="item-table-body">
                      {faction.members.length === 0 ? (
                        <div className="empty-state-container" style={{ padding: '1rem' }}>
                          <span className="color-text-lighter">Nenhum membro listado.</span>
                        </div>
                      ) : (
                        faction.members.map((m) => (
                          <div
                            key={m.id}
                            className="tidy-table-row secondary-member-row"
                            onContextMenu={(e) => {
                              openMenu(
                                e,
                                buildGroupMemberContextMenu({
                                  canEdit: effectiveUnlocked,
                                  onOpenSheet: onOpenMember ? () => onOpenMember(m.id) : undefined,
                                  onRemoveMember: effectiveUnlocked && onRemoveMember ? () => onRemoveMember(m.id) : undefined,
                                }),
                                theme,
                              );
                            }}
                          >
                            <div className="tidy-table-cell primary item-label secondary-member-name-cell">
                              <SecondaryActorPortrait image={m.image} name={m.name} icon="fas fa-user" />
                              <div className="item-name flexcol flex1">
                              {onOpenMember ? (
                                <button
                                  type="button"
                                  className="unbutton cell-name font-label-medium color-text-default"
                                  onClick={() => {
                                    onOpenMember(m.id);
                                  }}
                                >
                                  {m.name}
                                </button>
                              ) : (
                                <span className="cell-name font-label-medium color-text-default">{m.name}</span>
                              )}
                              </div>
                            </div>
                            <span className="tidy-table-cell faction-rank-column font-default-small color-text-lighter" data-tidy-column-key="rank">
                              {m.rank ?? '—'}
                            </span>
                            <span className="tidy-table-cell faction-renown-column font-data-medium color-text-gold" data-tidy-column-key="renown">
                              {onOpenRenown && m.renown !== undefined ? <button type="button" className="unbutton font-data-medium color-text-gold" aria-label={`Abrir renome de ${m.name}`} onClick={()=>onOpenRenown(m.id)}>{m.renown}</button> : m.renown ?? '—'}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </section>
                  {isGm && managementPanel != null && <div className="tidy5e-embedded-panel" hidden={!effectiveUnlocked}>{typeof managementPanel === 'function' ? managementPanel(effectiveUnlocked) : managementPanel}</div>}
                </div>
              </div>
            </TidyPersistentTab>

            <TidyPersistentTab active={tabSelection.isTabActive('description')} available={tabSelection.isTabAvailable('description')}>
              <div {...tabPanelAttributes('description', tabSelection.isTabActive('description'), 'tidy-tab description')}>
                <div className="tab-content">
                  <p className="font-default-longform color-text-default" style={{ whiteSpace: 'pre-wrap' }}>
                    {faction.description && faction.description.trim() !== ''
                      ? faction.description
                      : 'Sem descrição da facção.'}
                  </p>
                </div>
              </div>
            </TidyPersistentTab>

            <TidyPersistentTab active={tabSelection.isTabActive('relationships')} available={tabSelection.isTabAvailable('relationships')}>
              <div {...tabPanelAttributes('relationships', tabSelection.isTabActive('relationships'), 'tidy-tab relationships')}>
                <div className="tab-content">{typeof relationshipsPanel === 'function' ? relationshipsPanel(effectiveUnlocked) : relationshipsPanel}</div>
              </div>
            </TidyPersistentTab>

            {tabSelection.customTabs.map(tab => (


              <TidyPersistentTab key={tab.id} active={tabSelection.isTabActive(tab.id)}>


                <div {...tabPanelAttributes(tab.id, tabSelection.isTabActive(tab.id))} aria-label={tab.title}>


                  <div className="tab-content">


                    <SafeExtension id={tab.id} lifetimeKey={tab.lifetimeKey} onVisible={tab.onVisible} render={tab.render} context={sheetCtx} />


                  </div>


                </div>


              </TidyPersistentTab>


            ))}
          </div>
        </div>
      </div>
    </SheetWindow>
  );
}
