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
import { GroupStatisticsSidebar } from './GroupStatisticsSidebar';
import { extensionEnabled, SafeExtension } from '../components/ExtensionBoundary';
import { TidyTabs } from '../components/TidyTabs';
import { useActorTabs } from '../components/useActorTabs';
import { TidyPersistentTab, tabPanelAttributes } from '../components/TidyPersistentTab';
import { useTidySetting, useTidySettingsStore } from '../settings/store';

export interface EncounterMemberActions {
  open?: () => void;
  rollHp?: () => void;
  averageHp?: () => void;
  remove?: () => void;
  rollInitiative?: () => void;
}
export interface TidyEncounterSheetProps {
  encounter: TidyEncounterSheetData;
  isGm?: boolean;
  onStartCombat?: () => void;
  onPlaceMembers?: () => void;
  onRollQuantities?: (() => void) | undefined;
  onChoosePortrait?: (() => void) | undefined;
  onRemovePortrait?: (() => void) | undefined;
  portraitError?: string | null;
  unlocked?: boolean;
  onToggleUnlocked?: () => void;
  sidebarPanel?: ReactNode;
  navigationPanel?: ReactNode;
  /** Host-authoritative combat controls, including selection and surprise. */
  combatPanel?: ReactNode | ((onPlaceMembers: () => void) => ReactNode);
  /** Host-owned saved encounter editor and treasure controls. */
  managementPanel?: ReactNode;
  lootPanel?: ReactNode;
  descriptionPanel?: (theme: TidyTheme) => ReactNode;
  onOpenRewards?: () => void;
  dataWarning?: string | null;
  onOpenMember?: (memberId: string) => void;
  memberActions?: (member: TidyEncounterSheetData['members'][number]) => EncounterMemberActions;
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
  onStartCombat, onPlaceMembers, onRollQuantities, onChoosePortrait, onRemovePortrait, portraitError, unlocked = false, onToggleUnlocked, sidebarPanel, navigationPanel,
  combatPanel,
  managementPanel,
  lootPanel,
  descriptionPanel, onOpenRewards, dataWarning,
  onOpenMember,
  memberActions,
  onRollMemberInitiative,
  onRemoveMember,
  floating = false,
  onClose,
  api = tidy5eProjetoRpgApi,
}: TidyEncounterSheetProps) {
  useTidyExtensions(api);
  const [emphasized, setEmphasized] = useState<string | undefined>();
  const [theme, setTheme] = useState<TidyTheme>(api.config.defaultTheme);
  const { openMenu } = useTidyContextMenu();
  const [menusEnabled]=useTidySetting('useContextMenu');
  const latestMenu=useRef({encounter,isGm,onOpenMember,onRollMemberInitiative,onRemoveMember,menusEnabled,memberActions});
  latestMenu.current={encounter,isGm,onOpenMember,onRollMemberInitiative,onRemoveMember,menusEnabled,memberActions};
  const memberMenu=(m:TidyEncounterSheetData['members'][number],event:Parameters<typeof openMenu>[0])=>{
    const current=()=>{const now=latestMenu.current;return now.menusEnabled&&now.encounter.id===encounter.id&&currentMenuRow(now.encounter.members,m)?now:undefined;};
    if(!current())return;
    if (memberActions) {
      const initial = memberActions(m);
      const invoke = (key: keyof EncounterMemberActions) => () => { current()?.memberActions?.(m)[key]?.(); };
      openMenu(event, buildEncounterMemberContextMenu({canEdit:isGm,
        onOpenSheet: initial.open ? invoke('open') : undefined,
        onRollHp: initial.rollHp ? invoke('rollHp') : undefined,
        onAverageHp: initial.averageHp ? invoke('averageHp') : undefined,
        onRollInitiative: initial.rollInitiative ? invoke('rollInitiative') : undefined,
        onRemoveMember: initial.remove ? invoke('remove') : undefined,
      }), theme);
      return;
    }
    openMenu(event,buildEncounterMemberContextMenu({canEdit:isGm,
      onOpenSheet:onOpenMember?()=>current()?.onOpenMember?.(m.id):undefined,
      onRollInitiative:onRollMemberInitiative?()=>{const now=current();if(now?.isGm)now.onRollMemberInitiative?.(m.id);}:undefined,
      onRemoveMember:onRemoveMember?async()=>{if(!current()?.isGm||!(await confirmAction({ title: 'Remover '+m.name+' do encontro?', action: 'Remover', danger: true })))return;const now=current();if(now?.isGm)now.onRemoveMember?.(m.id);}:undefined,
    }),theme);
  };
  useTidyTheme({ id: encounter.id, documentName: 'Actor', type: 'encounter' });

  const totalCreatures = encounter.members.reduce((sum, m) => sum + m.quantity, 0);
  const totalXp = encounter.members.reduce((sum, m) => sum + (m.xpKnown === false ? 0 : m.xp * m.quantity), 0);
  const minimumCreatures = encounter.members.reduce((sum, m) => sum + (m.minQuantity ?? m.quantity), 0);
  const countLabel = minimumCreatures === totalCreatures ? String(totalCreatures) : minimumCreatures + '–' + totalCreatures;
  const types = new Map<string, number>();
  for (const member of encounter.members) if (member.creatureType) types.set(member.creatureType, (types.get(member.creatureType) ?? 0) + member.quantity);
  const statistics = encounter.members.flatMap(member => member.statistics ? [member.statistics] : []);
  const minimumXp = encounter.members.reduce((sum, m) => sum + (m.xpKnown === false ? 0 : m.xp * (m.minQuantity ?? m.quantity)), 0);
  const xpLabel = `${minimumXp !== totalXp ? minimumXp.toLocaleString("pt-BR")+"–" : ""}${totalXp.toLocaleString('pt-BR')}${encounter.members.some((m) => m.xpKnown === false) ? '+' : ''} XP`;
  const combatMembers = encounter.combatMembers ?? encounter.members;
  const turnOrder = encounter.round !== undefined ? combatMembers : [...combatMembers].sort((a, b) => (b.initiative ?? -99) - (a.initiative ?? -99));

  const sheetCtx = { sheetKind: 'encounter' as const, encounter, isGm };
  const headerControls = api
    .getRegisteredHeaderControls()
    .filter((c) => extensionEnabled(c.id, c.visible, sheetCtx));
  const customTabs = api
    .getRegisteredEncounterTabs()
    .filter((t) => extensionEnabled(t.id, t.enabled, sheetCtx));
  const tabSelection = useActorTabs([
    { id: 'members', title: `Criaturas (${countLabel})`, iconClass: 'fas fa-skull' },
    { id: 'combat', title: 'Combate', iconClass: 'fas fa-dice-d20' },
    { id: 'inventory', title: 'Tesouro', iconClass: 'fas fa-coins', available: encounter.supportsTreasure !== false },
    { id: 'description', title: 'Descrição', iconClass: 'fas fa-book-open' },
  ], customTabs, 'members', { documentName: 'Actor', type: 'encounter', id: encounter.id });

  return (
    <SheetWindow
      extensionApi={api}
      floating={floating}
      sheetClass={"actor encounter " + (unlocked ? "sheet-mode-edit" : "sheet-mode-play")}
      compactActorHeader editInTitle canEdit={isGm && !!onToggleUnlocked} unlocked={unlocked} {...(onToggleUnlocked ? { onToggleUnlocked } : {})}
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
            </div>
            <div className="actor-subtitle flexrow" style={{ gap: '0.5rem' }}>
              <span className="font-label-medium color-text-lighter">
                {countLabel} criaturas · {xpLabel}{encounter.round !== undefined && ` · Rodada ${encounter.round}`}
              </span>
              {encounter.planned && <span className="pill">{encounter.quantitiesRolled ? 'Modelo · quantidades pré-roladas' : 'Modelo · máximo na composição'}</span>}
              {[...types].map(([type,count])=><span key={type} className="font-label-medium color-text-gold">{type} <b>{count}</b></span>)}
              {encounter.wealth !== undefined && <span className="font-label-medium color-text-gold"><i className="fas fa-coins" /> {encounter.wealth.toLocaleString('pt-BR')} PO</span>}
            </div>
            {isGm && <div className="sheet-header-actions flexrow encounter-header-actions">
              {onRollQuantities && <button type="button" className="button button-gold" onClick={() => { tabSelection.selectTab('members'); onRollQuantities(); }}><i className="fas fa-dice" /> Rolar quantidades</button>}
              {onPlaceMembers && <button type="button" className="button button-gold" onClick={() => { tabSelection.selectTab('members'); onPlaceMembers(); }}><i className="fas fa-street-view" /> Colocar membros</button>}
              {onStartCombat && !encounter.inCombat && <button type="button" className="button button-gold" onClick={onStartCombat}><i className="fas fa-dice-d20" /> Iniciar encontro</button>}
              {encounter.supportsTreasure !== false && <button type="button" className="button button-gold" onClick={() => { tabSelection.selectTab('inventory'); onOpenRewards?.(); }}><i className="fas fa-trophy" /> Distribuir saque</button>}
            </div>}
          </div>
          {encounter.difficulty && (
            <div className="difficulty-block theme-dark"><span className="label difficulty font-label-medium color-text-default">{encounter.difficulty}</span></div>
          )}
          <div className="actor-vitals-container secondary-actor-portrait">
            {onChoosePortrait ? <button type="button" className="unbutton encounter-portrait-button" aria-label="Alterar retrato do encontro" title="Alterar retrato do encontro" onClick={onChoosePortrait}><SecondaryActorPortrait image={encounter.image} name={encounter.name} icon="fas fa-skull" /><i className="fas fa-pencil" aria-hidden="true" /></button> : <SecondaryActorPortrait image={encounter.image} name={encounter.name} icon="fas fa-skull" />}
            {onRemovePortrait && <button type="button" className="button button-small" onClick={onRemovePortrait} aria-label="Remover retrato do encontro"><i className="fas fa-trash" /></button>}
            {portraitError && <p role="alert">{portraitError}</p>}
          </div>
        </div>

        {dataWarning && <p role="alert" className="encounter-data-warning">{dataWarning}</p>}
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
                <GroupStatisticsSidebar encounter members={statistics} emphasizedId={emphasized} theme={theme}
                  before={<div className="encounter-sidebar-controls">{sidebarPanel}</div>} />
                <div className="tab-right-column"><div className="tab-content">
                  {navigationPanel && <div className="encounter-navigation-panel">{navigationPanel}</div>}
                  {encounter.budget && <EncounterBudgetBar budget={encounter.budget} difficulty={encounter.difficulty ?? ""} />}
                  {isGm && managementPanel != null && <div className="encounter-edit-content" hidden={!unlocked}>{managementPanel}</div>}
                  {(!unlocked || !encounter.planned) && <section className="tidy-table encounter-member-table">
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
                      {memberActions && <div className="tidy-table-header-cell encounter-row-actions">Ações</div>}
                    </header>
                    <div className="item-table-body">
                      {encounter.members.length === 0 ? (
                        <div className="empty-state-container" style={{ padding: '1rem' }}>
                          <span className="color-text-lighter">Nenhuma criatura neste encontro.</span>
                        </div>
                      ) : (
                        encounter.members.map((m) => {
                          const actions = memberActions?.(m);
                          return <div
                            key={m.id}
                            className="tidy-table-row secondary-member-row"
                            data-member-id={m.id} data-context-menu="encounter-member" tabIndex={menusEnabled?0:undefined}
                            onMouseEnter={() => setEmphasized(m.id)} onMouseLeave={() => setEmphasized(undefined)}
                            onFocus={() => setEmphasized(m.id)} onBlur={() => setEmphasized(undefined)}
                            onContextMenu={event=>{if(!m.planned || memberActions)memberMenu(m,event);}} onKeyDown={event=>{if(!m.planned || memberActions)rowMenuKeyboard(event,anchor=>memberMenu(m,anchor));}}
                          >
                            <div className="tidy-table-cell primary item-label secondary-member-name-cell">
                              <SecondaryActorPortrait image={m.image} name={m.name} icon="fas fa-user" />
                              <div className="item-name flexcol flex1">
                              {(actions?.open || (onOpenMember && !m.planned)) ? (
                                <button
                                  type="button"
                                  className="unbutton cell-name font-label-medium color-text-default"
                                  onClick={() => {
                                    if (actions?.open) actions.open(); else onOpenMember?.(m.id);
                                  }}
                                >
                                  {m.name}
                                </button>
                              ) : (
                                <span className="cell-name font-label-medium color-text-default">{m.name}</span>
                              )}
                              {m.subtitle && <span className="cell-context color-text-gold font-label-medium">{m.subtitle}</span>}
                              </div>
                            </div>
                            <span className="tidy-table-cell secondary-quantity-column font-data-medium" data-tidy-column-key="quantity" title={m.quantityFormula}>
                              ×{m.minQuantity !== undefined && m.minQuantity !== m.quantity ? m.minQuantity + "–" : ""}{m.quantity}
                            </span>
                            <span className="tidy-table-cell encounter-cr-column font-data-medium color-text-gold" data-tidy-column-key="cr">
                              {m.crKnown === false ? '—' : formatCr(m.cr)}
                            </span>
                            <span className="tidy-table-cell encounter-vitals-column font-default-small color-text-lighter" data-tidy-column-key="vitals" title={[m.hpFormula, m.hpTooltip].filter(Boolean).join(' · ')}>
                              <span>{m.ac ?? '—'} / {m.hpSummary ?? (m.hp ? String(m.hp.value) + '/' + String(m.hp.max) : '—')}</span>
                              {!m.planned && m.hp && <span className="encounter-row-hp-meter" role="meter" aria-label={'PV de ' + m.name} aria-valuemin={0} aria-valuemax={m.hp.max} aria-valuenow={m.hp.value}><b style={{width:String(100 * Math.max(0,Math.min(1,m.hp.value / Math.max(1,m.hp.max)))) + '%'}} /></span>}
                            </span>
                            <span className="tidy-table-cell encounter-xp-column font-data-small color-text-lighter" data-tidy-column-key="xp">
                              {m.xpKnown === false ? '—' : `${m.xp * m.quantity} XP`}
                            </span>
                            {memberActions && <div className="tidy-table-cell encounter-row-actions">
                              {actions?.rollHp && <button type="button" className="button button-borderless" title="Rolar PV máximos" aria-label={'Rolar PV de ' + m.name} onClick={actions.rollHp}><i className="fas fa-dice-d6" /></button>}
                              {actions?.remove && <button type="button" className="button button-borderless" title="Retirar do encontro" aria-label={'Retirar ' + m.name + ' do encontro'} onClick={actions.remove}><i className="fas fa-trash" /></button>}
                              {menusEnabled && actions && Object.values(actions).some(Boolean) && <button type="button" className="button button-borderless" title="Mais ações" aria-label={'Mais ações de ' + m.name} onClick={event => { memberMenu(m,event); }}><i className="fas fa-ellipsis-v" /></button>}
                            </div>}
                          </div>;
                        })
                      )}
                    </div>
                  </section>}
                </div></div>
              </div>
            </TidyPersistentTab>

            <TidyPersistentTab active={tabSelection.isTabActive('combat')} available={tabSelection.isTabAvailable('combat')}>
              <div {...tabPanelAttributes('combat', tabSelection.isTabActive('combat'), 'tidy-tab combat')}>
                {combatPanel ? <div className="encounter-combat-content">{typeof combatPanel === 'function' ? combatPanel(() => { tabSelection.selectTab('members'); onPlaceMembers?.(); }) : combatPanel}</div> : <div className="tab-content">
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
                </div>}
              </div>
            </TidyPersistentTab>

            <TidyPersistentTab active={tabSelection.isTabActive('inventory')} available={tabSelection.isTabAvailable('inventory')}>
              <div {...tabPanelAttributes('inventory', tabSelection.isTabActive('inventory'), 'tidy-tab inventory')}>
                {isGm && lootPanel != null ? lootPanel : <><div className="tab-content">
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
                </div></>}
              </div>
            </TidyPersistentTab>

            <TidyPersistentTab active={tabSelection.isTabActive('description')} available={tabSelection.isTabAvailable('description')}>
              <div {...tabPanelAttributes('description', tabSelection.isTabActive('description'), 'tidy-tab description')}>
                {descriptionPanel ? descriptionPanel(theme) : <div className="tab-content">
                  {encounter.summary && <><h3>Resumo</h3><p className="font-default-longform" style={{ whiteSpace: 'pre-wrap' }}>{encounter.summary}</p></>}
                  <p className="font-default-longform color-text-default" style={{ whiteSpace: 'pre-wrap' }}>
                    {encounter.description?.trim() ? encounter.description : 'Sem descrição do encontro.'}
                  </p>
                </div>}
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

function EncounterBudgetBar({ budget, difficulty }: { budget: NonNullable<TidyEncounterSheetData['budget']>; difficulty?: string }) {
  const maximum = Math.max(1,budget.high,budget.xp);
  const pct = (value: number) => (100 * value / maximum).toFixed(2) + '%';
  const number = (value: number) => value.toLocaleString('pt-BR');
  return <section className="encounter-budget-row" aria-label="Orçamento de XP">
    <div className="flexrow"><strong>{difficulty || 'Dificuldade não determinada'}</strong><span>{budget.minimumXp !== budget.xp ? number(budget.minimumXp)+'–' : ''}{number(budget.xp)} XP{!budget.complete ? ' (dados incompletos)' : ''}</span></div>
    {budget.high > 0 && <div className="encounter-budget-track" role="meter" aria-label="XP do encontro" aria-valuemin={0} aria-valuemax={maximum} aria-valuenow={budget.xp}>
      <div className="encounter-budget-fill" style={{width:pct(budget.xp)}} data-difficulty={difficulty || ''} />
      {[budget.low,budget.moderate,budget.high].map((value,i) => <span key={i} className="encounter-budget-marker" style={{left:pct(value)}} title={number(value)+' XP'} />)}
    </div>}
    <small>Baixa {number(budget.low)} · Moderada {number(budget.moderate)} · Alta {number(budget.high)}</small>
  </section>;
}
