import { confirmAction } from '../../../store/confirm';
import { type ReactNode, useRef, useState } from 'react';
import { type ProjetoRpgTidyApi, tidy5eProjetoRpgApi, useTidyExtensions } from '../ProjetoRpgTidyApi';
import { TidyContextMenuProvider, useTidyContextMenu } from '../context-menu/FloatingContextMenu';
import { buildEncounterMemberContextMenu } from '../context-menu/builders';
import { currentMenuRow, rowMenuKeyboard } from '../context-menu/secondary-row-menu';
import type { TidyEncounterSheetData } from '../host-api';
import { useTidyTheme } from '../theme/engine';
import type { TidyTheme } from '../types';
import { SheetWindow } from './SheetWindow';
import { SecondaryActorPortrait } from './SecondaryActorPortrait';
import { extensionEnabled, SafeExtension } from '../components/ExtensionBoundary';
import { TidyTabs } from '../components/TidyTabs';
import { useActorTabs } from '../components/useActorTabs';
import { TidyPersistentTab, tabPanelAttributes } from '../components/TidyPersistentTab';
import { useTidySetting, useTidySettingsStore } from '../settings/store';

export interface TidyEncounterSheetProps {
  encounter: TidyEncounterSheetData;
  isGm?: boolean;
  onStartCombat?: () => void;
  /** Host-authoritative combat controls, including selection and surprise. */
  combatPanel?: ReactNode;
  /** Host-owned saved encounter editor and treasure controls. */
  managementPanel?: ReactNode;
  lootPanel?: ReactNode;
  onOpenMember?: (memberId: string) => void;
  onRollMemberInitiative?: (memberId: string) => void;
  onRemoveMember?: (memberId: string) => void;
  floating?: boolean;
  onClose: () => void;
  api?: ProjetoRpgTidyApi;
}


function formatCr(cr: number): string {
  if (cr === 0.125) return '1/8';
  if (cr === 0.25) return '1/4';
  if (cr === 0.5) return '1/2';
  return String(cr);
}

/**
 * React port of `Tidy5eEncounterSheetQuadrone` (`EncounterSheet.svelte`).
 */
export function TidyEncounterSheet(props: TidyEncounterSheetProps) {
  const { scope } = useTidySettingsStore();
  const key = JSON.stringify([scope?.campaignId, scope?.playerId, props.encounter.id, props.isGm ?? false]);
  return <TidyContextMenuProvider key={key}><EncounterSheetInstance {...props} /></TidyContextMenuProvider>;
}

function EncounterSheetInstance({
  encounter,
  isGm = false,
  onStartCombat,
  combatPanel,
  managementPanel,
  lootPanel,
  onOpenMember,
  onRollMemberInitiative,
  onRemoveMember,
  floating = false,
  onClose,
  api = tidy5eProjetoRpgApi,
}: TidyEncounterSheetProps) {
  useTidyExtensions(api);
  const [theme, setTheme] = useState<TidyTheme>(api.config.defaultTheme);
  const { openMenu } = useTidyContextMenu();
  const [menusEnabled]=useTidySetting('useContextMenu');
  const latestMenu=useRef({encounter,isGm,onOpenMember,onRollMemberInitiative,onRemoveMember,menusEnabled});
  latestMenu.current={encounter,isGm,onOpenMember,onRollMemberInitiative,onRemoveMember,menusEnabled};
  const memberMenu=(m:TidyEncounterSheetData['members'][number],event:Parameters<typeof openMenu>[0])=>{
    const current=()=>{const now=latestMenu.current;return now.menusEnabled&&now.encounter.id===encounter.id&&currentMenuRow(now.encounter.members,m)?now:undefined;};
    if(!current())return;
    openMenu(event,buildEncounterMemberContextMenu({canEdit:isGm,
      onOpenSheet:onOpenMember?()=>current()?.onOpenMember?.(m.id):undefined,
      onRollInitiative:onRollMemberInitiative?()=>{const now=current();if(now?.isGm)now.onRollMemberInitiative?.(m.id);}:undefined,
      onRemoveMember:onRemoveMember?async()=>{if(!current()?.isGm||!(await confirmAction({ title: 'Remover '+m.name+' do encontro?', action: 'Remover', danger: true })))return;const now=current();if(now?.isGm)now.onRemoveMember?.(m.id);}:undefined,
    }),theme);
  };
  useTidyTheme({ id: encounter.id, documentName: 'Actor', type: 'encounter' });

  const totalCreatures = encounter.members.reduce((sum, m) => sum + m.quantity, 0);
  const totalXp = encounter.members.reduce((sum, m) => sum + (m.xpKnown === false ? 0 : m.xp * m.quantity), 0);
  const xpLabel = `${totalXp.toLocaleString('pt-BR')}${encounter.members.some((m) => m.xpKnown === false) ? '+' : ''} XP`;
  const turnOrder = encounter.round !== undefined ? encounter.members : [...encounter.members].sort((a, b) => (b.initiative ?? -99) - (a.initiative ?? -99));

  const sheetCtx = { sheetKind: 'encounter' as const, encounter, isGm };
  const headerControls = api
    .getRegisteredHeaderControls()
    .filter((c) => extensionEnabled(c.id, c.visible, sheetCtx));
  const customTabs = api
    .getRegisteredEncounterTabs()
    .filter((t) => extensionEnabled(t.id, t.enabled, sheetCtx));
  const tabSelection = useActorTabs([
    { id: 'members', title: `Criaturas (${totalCreatures})`, iconClass: 'fas fa-skull' },
    { id: 'combat', title: 'Combate', iconClass: 'fas fa-dice-d20' },
    { id: 'inventory', title: 'Tesouro', iconClass: 'fas fa-coins', available: encounter.supportsTreasure !== false },
    { id: 'description', title: 'Descrição', iconClass: 'fas fa-book-open' },
  ], customTabs, 'members', { documentName: 'Actor', type: 'encounter', id: encounter.id });

  return (
    <SheetWindow
      extensionApi={api}
      floating={floating}
      sheetClass="actor encounter"
      sheetId={encounter.id}
      title={encounter.name}
      subtitle={`${totalCreatures} criatura${totalCreatures === 1 ? '' : 's'} · ${xpLabel}`}
      iconClass="fas fa-swords"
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
            <div className="actor-details-name-row">
              <h1 className="actor-name flex1">
                <span>{encounter.name}</span>
              </h1>
              {isGm && onStartCombat && !encounter.inCombat && !combatPanel && (
                <button
                  type="button"
                  className="button button-primary button-small"
                  onClick={onStartCombat}
                >
                  <i className="fas fa-dice-d20" /> {encounter.inCombat ? 'Em Combate' : 'Iniciar Combate'}
                </button>
              )}
            </div>
            <div className="actor-subtitle flexrow" style={{ gap: '0.5rem' }}>
              <span className="font-label-medium color-text-lighter">
                {totalCreatures} criaturas · {xpLabel}{encounter.round !== undefined && ` · Rodada ${encounter.round}`}
              </span>
            </div>
          </div>
          {encounter.difficulty && (
            <div className="difficulty-block theme-dark"><span className="label difficulty font-label-medium color-text-default">{encounter.difficulty}</span></div>
          )}
          <div className="actor-vitals-container secondary-actor-portrait">
            <SecondaryActorPortrait image={encounter.image} name={encounter.name} icon="fas fa-skull" />
          </div>
        </div>

        <div className="tabs-row">
          <TidyTabs tabs={tabSelection.tabs} selectedTabId={tabSelection.selectedTabId}
              extraTabs={tabSelection.extraTabs} onTabSelected={tabSelection.selectTab}
              onExtraTab={tabSelection.onExtraTab} cssClass="actor-tabs"
              label="Seções do encontro" tabContext={sheetCtx} />
        </div>
      </header>

      <div className="sheet-body">
        <div className="main-content">
          <div className={tabSelection.contentsClass} style={tabSelection.contentsStyle}>
            <TidyPersistentTab active={tabSelection.isTabActive('members')} available={tabSelection.isTabAvailable('members')}>
              <div {...tabPanelAttributes('members', tabSelection.isTabActive('members'), 'tidy-tab members')}>
                <div className="tab-content">
                  {isGm && managementPanel != null && <div className="tidy5e-embedded-panel">{managementPanel}</div>}
                  <section className="tidy-table">
                    <header className="tidy-table-header-row theme-dark">
                      <div className="tidy-table-header-cell header-label-cell primary">
                        <h3>Criaturas</h3>
                      </div>
                      <div className="tidy-table-header-cell secondary-quantity-column" data-tidy-column-key="quantity">
                        Qtd
                      </div>
                      <div className="tidy-table-header-cell encounter-cr-column" data-tidy-column-key="cr">
                        ND
                      </div>
                      <div className="tidy-table-header-cell encounter-vitals-column" data-tidy-column-key="vitals">
                        CA / PV
                      </div>
                      <div className="tidy-table-header-cell encounter-xp-column" data-tidy-column-key="xp">
                        XP
                      </div>
                    </header>
                    <div className="item-table-body">
                      {encounter.members.length === 0 ? (
                        <div className="empty-state-container" style={{ padding: '1rem' }}>
                          <span className="color-text-lighter">Nenhuma criatura neste encontro.</span>
                        </div>
                      ) : (
                        encounter.members.map((m) => (
                          <div
                            key={m.id}
                            className="tidy-table-row secondary-member-row"
                            data-member-id={m.id} data-context-menu="encounter-member" tabIndex={menusEnabled?0:undefined}
                            onContextMenu={event=>memberMenu(m,event)} onKeyDown={event=>rowMenuKeyboard(event,anchor=>memberMenu(m,anchor))}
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
                            <span className="tidy-table-cell secondary-quantity-column font-data-medium" data-tidy-column-key="quantity">
                              ×{m.quantity}
                            </span>
                            <span className="tidy-table-cell encounter-cr-column font-data-medium color-text-gold" data-tidy-column-key="cr">
                              {m.crKnown === false ? '—' : formatCr(m.cr)}
                            </span>
                            <span className="tidy-table-cell encounter-vitals-column font-default-small color-text-lighter" data-tidy-column-key="vitals">
                              {m.ac ?? '—'} / {m.hp ? `${m.hp.value}/${m.hp.max}` : '—'}
                            </span>
                            <span className="tidy-table-cell encounter-xp-column font-data-small color-text-lighter" data-tidy-column-key="xp">
                              {m.xpKnown === false ? '—' : `${m.xp * m.quantity} XP`}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </section>
                </div>
              </div>
            </TidyPersistentTab>

            <TidyPersistentTab active={tabSelection.isTabActive('combat')} available={tabSelection.isTabAvailable('combat')}>
              <div {...tabPanelAttributes('combat', tabSelection.isTabActive('combat'), 'tidy-tab combat')}>
                <div className="tab-content">
                  <section className="tidy-table">
                    <header className="tidy-table-header-row theme-dark">
                      <div className="tidy-table-header-cell header-label-cell primary">
                        <h3>Ordem de Combate</h3>
                      </div>
                      <div className="tidy-table-header-cell encounter-initiative-column" data-tidy-column-key="initiative">
                        Iniciativa
                      </div>
                    </header>
                    <div className="item-table-body">
                      {turnOrder.map((m) => (
                          <div key={m.id} className={`tidy-table-row secondary-member-row${m.current ? ' current-turn' : ''}`}>
                            <div className="tidy-table-cell primary item-label secondary-member-name-cell">
                              <SecondaryActorPortrait image={m.image} name={m.name} icon="fas fa-user" />
                              <div className="item-name flexcol flex1"><span className="cell-name font-label-medium">{m.name}</span>{m.current && <span className="cell-context color-text-gold">Turno atual</span>}</div>
                            </div>
                            <span className="tidy-table-cell encounter-initiative-column font-data-medium color-text-gold" data-tidy-column-key="initiative">
                              {m.initiative ?? '—'}
                            </span>
                          </div>
                        ))}
                    </div>
                  </section>
                  {combatPanel && <div className="tidy5e-embedded-panel">{combatPanel}</div>}
                </div>
              </div>
            </TidyPersistentTab>

            <TidyPersistentTab active={tabSelection.isTabActive('inventory')} available={tabSelection.isTabAvailable('inventory')}>
              <div {...tabPanelAttributes('inventory', tabSelection.isTabActive('inventory'), 'tidy-tab inventory')}>
                <div className="tab-content">
                  {isGm && lootPanel != null && <div className="tidy5e-embedded-panel">{lootPanel}</div>}
                  <section className="tidy-table">
                    <header className="tidy-table-header-row theme-dark">
                      <div className="tidy-table-header-cell header-label-cell primary">
                        <h3>Saque &amp; Tesouro</h3>
                        <span className="table-header-count">{encounter.inventory.length}</span>
                      </div>
                    </header>
                    <div className="item-table-body">
                      {encounter.inventory.length === 0 ? (
                        <div className="empty-state-container" style={{ padding: '1rem' }}>
                          <span className="color-text-lighter">Nenhum item de saque cadastrado.</span>
                        </div>
                      ) : (
                        encounter.inventory.map((item) => (
                          <div key={item.id} className={`tidy-table-row secondary-inventory-row${item.equipped ? ' equipped' : ''}`}>
                            <span className="tidy-table-cell primary item-label font-label-medium"><span className="cell-name">{item.name}</span></span>
                            <span className="tidy-table-cell secondary-quantity-column font-data-medium color-text-lighter">×{item.quantity}</span>
                          </div>
                        ))
                      )}
                    </div>
                  </section>
                </div>
                <div className="sheet-footer flexrow inventory-footer footer-pinned" style={{ padding: '0.4rem 1rem', gap: '0.75rem' }}>
                  <span className="font-label-medium color-text-gold">Moedas:</span>
                  <span className="font-data-small">{encounter.currency.pp} PL</span>
                  <span className="font-data-small">{encounter.currency.gp} PO</span>
                  <span className="font-data-small">{encounter.currency.ep} PE</span>
                  <span className="font-data-small">{encounter.currency.sp} PP</span>
                  <span className="font-data-small">{encounter.currency.cp} PC</span>
                </div>
              </div>
            </TidyPersistentTab>

            <TidyPersistentTab active={tabSelection.isTabActive('description')} available={tabSelection.isTabAvailable('description')}>
              <div {...tabPanelAttributes('description', tabSelection.isTabActive('description'), 'tidy-tab description')}>
                <div className="tab-content">
                  <p className="font-default-longform color-text-default" style={{ whiteSpace: 'pre-wrap' }}>
                    {encounter.description && encounter.description.trim() !== ''
                      ? encounter.description
                      : 'Sem descrição do encontro.'}
                  </p>
                </div>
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
