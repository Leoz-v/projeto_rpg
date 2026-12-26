import { confirmThen } from '../../../store/confirm';
import {useDragCancellation} from '../features/use-drag-cancellation';
import {staysInDropTarget} from '../features/drag-lifecycle';
import { type CSSProperties, type ReactNode, type DragEvent, useEffect, useRef, useState } from 'react';
import { type ProjetoRpgTidyApi, tidy5eProjetoRpgApi, useTidyExtensions } from '../ProjetoRpgTidyApi';
import { SecondaryAbilityScore } from '../components/SecondaryAbilityScore';
import { TidyContextMenuProvider, useTidyContextMenu } from '../context-menu/FloatingContextMenu';
import { buildVehicleMemberContextMenu } from '../context-menu/builders';
import { currentMenuRow, rowMenuKeyboard } from '../context-menu/secondary-row-menu';
import { VEHICLE_ROLE_DRAG_MIME, vehicleRoleDrag, resolveVehicleRoleDrop, type VehicleRoleDrag } from './vehicle-role-drag';
import type { Ability, TidyVehicleSheetData, TidyVehiclePassenger } from '../host-api';
import { ABILITIES, conditionLabel, sizeLabel } from '../labels';
import { useTidyTheme } from '../theme/engine';
import { OccupantSummaryTooltip } from '../tooltips/QuadroneTooltips';
import { TidyTooltip } from '../tooltips/TooltipPortal';
import type { TidyTheme } from '../types';
import { SheetWindow } from './SheetWindow';
import { SecondaryActorPortrait } from './SecondaryActorPortrait';
import { useCharacterAbilityLayout } from '../components/character-ability-layout';
import { extensionEnabled, SafeExtension } from '../components/ExtensionBoundary';
import { TidyTabs } from '../components/TidyTabs';
import { useActorTabs } from '../components/useActorTabs';
import { ActorSidebarToggle, useActorSidebarPreference } from '../components/ActorSidebarToggle';
import { TidyPersistentTab, tabPanelAttributes } from '../components/TidyPersistentTab';
import { useTidySetting, useTidySettingsStore } from '../settings/store';

export interface TidyVehicleSheetProps {
  vehicle: TidyVehicleSheetData;
  isGm?: boolean;
  unlocked?: boolean;
  onToggleUnlocked?: () => void;
  /** Optional host-provided roll actions; no generic vehicle roll is assumed. */
  onRollAbility?: (ability: Ability) => void;
  onRollSave?: (ability: Ability) => void;
  onSwitchMemberRole?: (memberId: string) => void;
  onRemoveMember?: (memberId: string) => void;
  hiredCrew?: number;
  supportsEffects?: boolean;
  statusPanel?: ReactNode;
  crewPanel?: ReactNode | ((unlocked: boolean) => ReactNode);
  cargoPanel?: ReactNode | ((unlocked: boolean) => ReactNode);
  floating?: boolean;
  onClose: () => void;
  api?: ProjetoRpgTidyApi;
}


/**
 * React port of `Tidy5eVehicleSheetQuadrone` (`VehicleSheet.svelte`).
 */
export function TidyVehicleSheet(props: TidyVehicleSheetProps) {
  const { scope } = useTidySettingsStore();
  const key = JSON.stringify([scope?.campaignId, scope?.playerId, props.vehicle.id, props.isGm ?? false]);
  return <TidyContextMenuProvider key={key}><VehicleSheetInstance {...props} /></TidyContextMenuProvider>;
}

function VehicleSheetInstance({
  vehicle,
  isGm = false,
  unlocked,
  onToggleUnlocked,
  onRollAbility,
  onRollSave,
  onSwitchMemberRole,
  onRemoveMember,
  hiredCrew = 0,
  supportsEffects = true,
  statusPanel,
  crewPanel,
  cargoPanel,
  floating = false,
  onClose,
  api = tidy5eProjetoRpgApi,
}: TidyVehicleSheetProps) {
  useTidyExtensions(api);
  const headerRef = useRef<HTMLElement>(null);
  const abilityLayout = useCharacterAbilityLayout(headerRef, ABILITIES.length, vehicle.abilities !== undefined || vehicle.saves !== undefined);
  const [theme, setTheme] = useState<TidyTheme>(api.config.defaultTheme);
  const [internalUnlocked, setInternalUnlocked] = useState(false);
  const effectiveUnlocked = isGm && (unlocked ?? internalUnlocked);
  const toggleUnlocked = onToggleUnlocked ?? (() => setInternalUnlocked((v) => !v));
  const { openMenu } = useTidyContextMenu();
  const [menusEnabled]=useTidySetting('useContextMenu');
  const latestMenu=useRef({vehicle,effectiveUnlocked,onSwitchMemberRole,onRemoveMember,menusEnabled});
  latestMenu.current={vehicle,effectiveUnlocked,onSwitchMemberRole,onRemoveMember,menusEnabled};
  const memberMenu=(p:NonNullable<TidyVehicleSheetData['crewAndPassengers']>[number],event:Parameters<typeof openMenu>[0])=>{
    const current=()=>{const now=latestMenu.current;return now.menusEnabled&&now.effectiveUnlocked&&now.vehicle.id===vehicle.id&&currentMenuRow(now.vehicle.crewAndPassengers??[],p)?now:undefined;};
    if(!current())return;
    openMenu(event,buildVehicleMemberContextMenu({canEdit:effectiveUnlocked,role:p.role,
      onSwitchRole:onSwitchMemberRole?()=>current()?.onSwitchMemberRole?.(p.id):undefined,
      onRemove:onRemoveMember?()=>{if(current())confirmThen({ title: 'Remover '+p.name+' do veículo?', action: 'Remover', danger: true },()=>current()?.onRemoveMember?.(p.id));}:undefined,
    }),theme);
  };
  useTidyTheme({ id: vehicle.id, documentName: 'Actor', type: 'vehicle' });

  const hpPct =
    vehicle.hp.max > 0
      ? Math.max(0, Math.min(100, Math.round((vehicle.hp.value / vehicle.hp.max) * 100)))
      : 0;
  const crew = (vehicle.crewAndPassengers ?? []).filter((p) => p.role === 'crew');
  const passengers = (vehicle.crewAndPassengers ?? []).filter((p) => p.role === 'passenger');

  const sheetCtx = { sheetKind: 'vehicle' as const, vehicle, isGm };
  const headerControls = api
    .getRegisteredHeaderControls()
    .filter((c) => extensionEnabled(c.id, c.visible, sheetCtx));
  const customTabs = api
    .getRegisteredVehicleTabs()
    .filter((t) => extensionEnabled(t.id, t.enabled, sheetCtx));
  const tabSelection = useActorTabs([
    { id: 'statblock', title: 'Veículo', iconClass: 'fas fa-compass' },
    { id: 'crew', title: 'Tripulação', iconClass: 'fas fa-users' },
    { id: 'cargo', title: 'Carga', iconClass: 'fas fa-boxes-stacked' },
    { id: 'effects', title: 'Efeitos', iconClass: 'fas fa-bolt', available: supportsEffects },
    { id: 'description', title: 'Descrição', iconClass: 'fas fa-book-open' },
  ], customTabs, 'statblock', { documentName: 'Actor', type: 'vehicle', id: vehicle.id });
  const sidebar = useActorSidebarPreference('vehicle', tabSelection.selectedTabId);
  const crewActive=tabSelection.isTabActive('crew');
  const dragEnabled=crewActive&&effectiveUnlocked&&!!onSwitchMemberRole;
  const drag=useRef<{payload:VehicleRoleDrag;source:HTMLElement}|null>(null);
  const [roleHover,setRoleHover]=useState<TidyVehiclePassenger['role']|null>(null);
  const roleHost=useRef({vehicle,effectiveUnlocked,crewActive,onSwitchMemberRole});
  roleHost.current={vehicle,effectiveUnlocked,crewActive,onSwitchMemberRole};
  const occupantsSnapshot=JSON.stringify(vehicle.crewAndPassengers??[]);
  const clearRoleDrag=()=>{drag.current=null;setRoleHover(null);};
  useDragCancellation(clearRoleDrag);
  useEffect(()=>{clearRoleDrag();return ()=>{drag.current=null;};},[vehicle.id,dragEnabled,occupantsSnapshot]);
  const currentRole=(member:TidyVehiclePassenger)=>{
    const now=roleHost.current;
    return now.crewActive&&now.effectiveUnlocked&&now.onSwitchMemberRole&&now.vehicle.id===vehicle.id?vehicleRoleDrag(now.vehicle,member):undefined;
  };
  const switchRole=(member:TidyVehiclePassenger)=>{
    if(currentRole(member))roleHost.current.onSwitchMemberRole?.(member.id);
  };
  const roleSource=(member:TidyVehiclePassenger)=>({
    draggable:dragEnabled&&!!vehicleRoleDrag(vehicle,member),
    'data-tidy-draggable':dragEnabled&&vehicleRoleDrag(vehicle,member)?'':undefined,
    onDragStart:(event:DragEvent<HTMLElement>)=>{
      const payload=currentRole(member);
      if(!payload){event.preventDefault();return;}
      event.stopPropagation();
      drag.current={payload,source:event.currentTarget};
      event.dataTransfer.effectAllowed='move';
      event.dataTransfer.setData(VEHICLE_ROLE_DRAG_MIME,member.id);
    },
    onDragEnd:clearRoleDrag,
  });
  const roleTarget=(role:TidyVehiclePassenger['role'])=>{
    const resolve=(event:DragEvent<HTMLElement>)=>{
      const now=roleHost.current,source=drag.current;
      if(!now.crewActive||!now.effectiveUnlocked||!now.onSwitchMemberRole||!source||!source.source.isConnected||source.source.closest('[hidden], [inert], [aria-hidden="true"]')||!event.dataTransfer.types.includes(VEHICLE_ROLE_DRAG_MIME))return undefined;
      return resolveVehicleRoleDrop(now.vehicle,source.payload,role);
    };
    return {
      'data-area':role==='crew'?'crew':'passengers',
      'data-tidy-role-drop':role,
      style:roleHover===role?{outline:'2px dashed currentColor',outlineOffset:'-2px'}:undefined,
      onDragOver:(event:DragEvent<HTMLElement>)=>{
        if(!resolve(event)){setRoleHover(previous=>previous===role?null:previous);return;}
        event.preventDefault();event.stopPropagation();event.dataTransfer.dropEffect='move';setRoleHover(role);
      },
      onDragLeave:(event:DragEvent<HTMLElement>)=>{
        if(staysInDropTarget(event.currentTarget,event.relatedTarget))return;
        setRoleHover(previous=>previous===role?null:previous);
      },
      onDrop:(event:DragEvent<HTMLElement>)=>{
        const member=resolve(event);
        if(!member||event.dataTransfer.getData(VEHICLE_ROLE_DRAG_MIME)!==member.id){clearRoleDrag();return;}
        event.preventDefault();event.stopPropagation();clearRoleDrag();switchRole(member);
      },
    };
  };

  return (
    <SheetWindow
      extensionApi={api}
      floating={floating}
      sheetClass={`actor vehicle ${effectiveUnlocked ? 'sheet-mode-edit' : 'sheet-mode-play'}`}
      compactActorHeader
      editInTitle
      canEdit={isGm}
      unlocked={effectiveUnlocked}
      onToggleUnlocked={toggleUnlocked}
      sheetId={vehicle.id}
      title={vehicle.name}
      subtitle={vehicle.vehicleType ?? 'Veículo'}
      iconClass="fas fa-ship"
      theme={theme}
      onToggleTheme={() => {
        setTheme((t) => (t === 'theme-dark' ? 'theme-light' : 'theme-dark'));
      }}
      headerControls={headerControls}
      controlContext={sheetCtx}
      onClose={onClose}
    >
      <header ref={headerRef} className="sheet-header flexcol theme-dark">
        <div className="sheet-header-content flexrow" style={{ padding: '0.5rem 1rem', gap: '1rem' }}>
          <div className="actor-details-container flexcol flex1">
            <h1 className="actor-name" style={{ margin: 0 }}>
              <span>{vehicle.name}</span>
            </h1>
            <div className="actor-subtitle flexrow" style={{ gap: '0.5rem', flexWrap: 'wrap' }}>
              {vehicle.size && (
                <span className="font-label-medium color-text-gold">{sizeLabel(vehicle.size)}</span>
              )}
              {vehicle.vehicleType && (
                <>
                  <div className="divider-dot" />
                  <span className="font-label-medium color-text-lighter">{vehicle.vehicleType}</span>
                </>
              )}
              {vehicle.speed && (
                <>
                  <div className="divider-dot" />
                  <span className="font-default-medium">{vehicle.speed}</span>
                </>
              )}
              {vehicle.damageThreshold !== undefined && (
                <>
                  <div className="divider-dot" />
                  <span className="font-label-medium color-text-gold">
                    Limiar de Dano {vehicle.damageThreshold}
                  </span>
                </>
              )}
              {vehicle.mishapThreshold !== undefined && (
                <>
                  <div className="divider-dot" />
                  <span className="font-label-medium color-text-lighter">
                    Avaria {vehicle.mishapThreshold}
                  </span>
                </>
              )}
            </div>

            {!vehicle.abilities && !vehicle.saves && <span className="font-label-medium">CA {vehicle.ac}</span>}
            {(vehicle.abilities || vehicle.saves) && (
              <div className={`abilities-container ${abilityLayout}`}>
                <div className="abilities-container-inner">
                  <div className="ac-container flexcol">
                    <div className="shield">
                      <span className="ac-value color-text-default">{vehicle.ac}</span>
                      <span className="ac-label font-label-medium color-text-gold">CA</span>
                    </div>
                  </div>
                  {ABILITIES.map(ab => <SecondaryAbilityScore key={ab} ability={ab}
                    score={vehicle.abilities?.[ab]} save={vehicle.saves?.[ab]}
                    proficient={vehicle.saveProficiencies?.includes(ab) === true}
                    onCheck={isGm && onRollAbility && vehicle.abilities?.[ab] !== undefined ? () => onRollAbility(ab) : undefined}
                    onSave={isGm && onRollSave && vehicle.saves?.[ab] !== undefined ? () => onRollSave(ab) : undefined} />)}
                </div>
              </div>
            )}
          </div>

          <div className="actor-vitals-container">
            <div className="actor-image round">
              {vehicle.image ? (
                <img src={vehicle.image} alt={vehicle.name} />
              ) : (
                <div className="portrait-placeholder">
                  <i className="fas fa-ship" />
                </div>
              )}
            </div>
            <div className="actor-vitals npc-vitals theme-dark view-only">
              <div className="hp-row flexrow">
              <div
                className={`meter progress hit-points${hpPct === 0 ? ' empty' : ''}`}
                style={{ '--bar-percentage': `${hpPct}%` } as CSSProperties}
              >
                <span className="label">
                  <span className="value">{vehicle.hp.value}</span><span className="separator">/</span><span className="max">{vehicle.hp.max}</span>
                </span>
              </div>
              {vehicle.hp.temp ? <span className="temp-hp label">+{vehicle.hp.temp}</span> : null}
              </div>
            </div>
          </div>
        </div>

        <div className="tabs-row">
          <ActorSidebarToggle expanded={sidebar.expanded} onToggle={sidebar.toggle} />
          <TidyTabs tabs={tabSelection.tabs} selectedTabId={tabSelection.selectedTabId}
              extraTabs={tabSelection.extraTabs} onTabSelected={tabSelection.selectTab}
              onExtraTab={tabSelection.onExtraTab} cssClass="actor-tabs"
              label="Seções do veículo" tabContext={sheetCtx} />
        </div>
      </header>

      <div className="sheet-body">
        <div className="main-content">
          <div className={`sidebar flexcol${sidebar.expanded ? ' expanded' : ''}`} inert={!sidebar.expanded} data-tidy-sheet-part="sidebar-container">
            <div className="vehicle-sidebar flexcol">
              <div className="traits list">
                {vehicle.speed && <div className="list-entry trait-horizontal"><h4 className="list-label">Deslocamento</h4><span className="trait-values">{vehicle.speed}</span></div>}
                <div className="list-entry trait-horizontal"><h4 className="list-label">CA</h4><span className="trait-values">{vehicle.ac}</span></div>
                {vehicle.damageThreshold !== undefined && <div className="list-entry trait-horizontal"><h4 className="list-label">Limiar de dano</h4><span className="trait-values">{vehicle.damageThreshold}</span></div>}
                {vehicle.mishapThreshold !== undefined && <div className="list-entry trait-horizontal"><h4 className="list-label">Avaria</h4><span className="trait-values">{vehicle.mishapThreshold}</span></div>}
                {vehicle.crewCapacity !== undefined && <div className="list-entry trait-horizontal"><h4 className="list-label">Tripulação</h4><span className="trait-values">{crew.length + hiredCrew}/{vehicle.crewCapacity}</span></div>}
                {vehicle.passengerCapacity !== undefined && <div className="list-entry trait-horizontal"><h4 className="list-label">Passageiros</h4><span className="trait-values">{passengers.length}/{vehicle.passengerCapacity}</span></div>}
                {vehicle.cargoCapacity && <div className="list-entry"><h4 className="list-label">Carga</h4><span className="trait-values">{vehicle.cargoCapacity.value}/{vehicle.cargoCapacity.max} {vehicle.cargoCapacity.units ?? 'ton'}</span></div>}
              </div>
            </div>
          </div>
          <div className={tabSelection.contentsClass} style={tabSelection.contentsStyle}>
            <TidyPersistentTab active={tabSelection.isTabActive('statblock')} available={tabSelection.isTabAvailable('statblock')}>
              <div {...tabPanelAttributes('statblock', tabSelection.isTabActive('statblock'), 'tidy-tab statblock')}>
                <div className="tab-content">
                  <div className="tidy-table-container">
                    {statusPanel && <div className="tidy5e-embedded-panel">{statusPanel}</div>}
                    {vehicle.traits && vehicle.traits.length > 0 && (
                      <section className="tidy-table">
                        <header className="tidy-table-header-row theme-dark">
                          <div className="tidy-table-header-cell header-label-cell primary">
                            <h3>Traços do Veículo</h3>
                          </div>
                        </header>
                        <div className="item-table-body">
                          {vehicle.traits.map((t) => (
                            <div key={t.id} className="tidy-table-row flexcol" style={{ padding: '0.45rem 0.65rem' }}>
                              <strong className="font-label-medium">{t.name}</strong>
                              {t.description && (
                                <p className="font-default-small color-text-lighter" style={{ margin: '0.2rem 0 0' }}>
                                  {t.description}
                                </p>
                              )}
                            </div>
                          ))}
                        </div>
                      </section>
                    )}

                    {(!statusPanel || (vehicle.actions?.length ?? 0) > 0) && <section className="tidy-table">
                      <header className="tidy-table-header-row theme-dark">
                        <div className="tidy-table-header-cell header-label-cell primary">
                          <h3>Estações &amp; Ações</h3>
                          <span className="table-header-count">{vehicle.actions?.length ?? 0}</span>
                        </div>
                      </header>
                      <div className="item-table-body">
                        {!vehicle.actions || vehicle.actions.length === 0 ? (
                          <div className="empty-state-container" style={{ padding: '1rem' }}>
                            <span className="color-text-lighter">Nenhuma estação ou ação configurada.</span>
                          </div>
                        ) : (
                          vehicle.actions.map((act) => (
                            <div key={act.id} className="tidy-table-row flexcol" style={{ padding: '0.45rem 0.65rem' }}>
                              <div className="flexrow" style={{ gap: '0.5rem' }}>
                                <strong className="font-label-medium flex1">{act.name}</strong>
                                {act.crewRequired !== undefined && (
                                  <span className="pill pill-small">Tripulação: {act.crewRequired}</span>
                                )}
                                {act.activation && <span className="pill pill-small">{act.activation}</span>}
                              </div>
                              {act.description && (
                                <p className="font-default-small color-text-lighter" style={{ margin: '0.2rem 0 0' }}>
                                  {act.description}
                                </p>
                              )}
                            </div>
                          ))
                        )}
                      </div>
                    </section>}
                  </div>
                </div>
              </div>
            </TidyPersistentTab>

            <TidyPersistentTab active={tabSelection.isTabActive('crew')} available={tabSelection.isTabAvailable('crew')}>
              <div {...tabPanelAttributes('crew', tabSelection.isTabActive('crew'), 'tidy-tab crew-and-passengers')}>
                <div className="tab-content">
                  <div className="tidy-table-container">
                    <section className="tidy-table" {...roleTarget('crew')}>
                      <header className="tidy-table-header-row theme-dark">
                        <div className="tidy-table-header-cell header-label-cell primary">
                          <TidyTooltip
                            focusable
                            theme={theme}
                            content={
                              <OccupantSummaryTooltip
                                title="Tripulação"
                                occupants={crew.map((c) => ({ id: c.id, name: c.name, role: c.station }))}
                                capacity={vehicle.crewCapacity}
                              />
                            }
                          >
                            <h3>Tripulação</h3>
                          </TidyTooltip>
                          <span className="table-header-count">
                            {crew.length + hiredCrew}
                            {vehicle.crewCapacity !== undefined ? `/${vehicle.crewCapacity} mínimo` : ''}
                          </span>
                        </div>
                      </header>
                      <div className="item-table-body">
                        {hiredCrew > 0 && <p className="font-default-small">{hiredCrew} tripulante(s) contratado(s)</p>}
                        {crew.length === 0 && hiredCrew === 0 ? (
                          <div className="empty-state-container" style={{ padding: '0.75rem' }}>
                            <span className="color-text-lighter">Nenhum tripulante designado.</span>
                          </div>
                        ) : (
                          crew.map((p) => (
                            <div
                              key={p.id}
                              className="tidy-table-row flexrow"
                              style={{ padding: '0.4rem 0.65rem' }}
                              data-context-menu="vehicle-member" data-member-id={p.id} {...roleSource(p)} tabIndex={menusEnabled&&effectiveUnlocked?0:undefined}
                              onContextMenu={event=>memberMenu(p,event)} onKeyDown={event=>rowMenuKeyboard(event,anchor=>memberMenu(p,anchor))}
                            >
                              <div className="tidy-table-cell primary item-label secondary-member-name-cell"><SecondaryActorPortrait image={p.image} name={p.name} icon="fas fa-user" /><span className="cell-name font-label-medium">{p.name}</span></div>
                              {p.station && <span className="pill pill-small">{p.station}</span>}
                              {dragEnabled&&!!vehicleRoleDrag(vehicle,p)&&<button type="button" className="button button-borderless button-icon-only" aria-label={p.role==='crew'?'Mover '+p.name+' para passageiros':'Designar '+p.name+' como tripulante'} title={p.role==='crew'?'Mover para passageiros':'Designar como tripulação'} onClick={()=>switchRole(p)}><i className={p.role==='crew'?'fa-solid fa-user-minus':'fa-solid fa-user-plus'} aria-hidden="true"/></button>}
                            </div>
                          ))
                        )}
                      </div>
                    </section>

                    <section className="tidy-table" {...roleTarget('passenger')}>
                      <header className="tidy-table-header-row theme-dark">
                        <div className="tidy-table-header-cell header-label-cell primary">
                          <h3>Passageiros</h3>
                          <span className="table-header-count">
                            {passengers.length}
                            {vehicle.passengerCapacity !== undefined ? `/${vehicle.passengerCapacity}` : ''}
                          </span>
                        </div>
                      </header>
                      <div className="item-table-body">
                        {passengers.length === 0 ? (
                          <div className="empty-state-container" style={{ padding: '0.75rem' }}>
                            <span className="color-text-lighter">Nenhum passageiro a bordo.</span>
                          </div>
                        ) : (
                          passengers.map((p) => (
                            <div key={p.id} className="tidy-table-row flexrow" style={{ padding: '0.4rem 0.65rem' }} data-member-id={p.id} data-context-menu="vehicle-member" {...roleSource(p)} tabIndex={menusEnabled&&effectiveUnlocked?0:undefined}
                              onContextMenu={event=>memberMenu(p,event)} onKeyDown={event=>rowMenuKeyboard(event,anchor=>memberMenu(p,anchor))}>
                              <div className="tidy-table-cell primary item-label secondary-member-name-cell"><SecondaryActorPortrait image={p.image} name={p.name} icon="fas fa-user" /><span className="cell-name font-label-medium">{p.name}</span></div>
                              {dragEnabled&&!!vehicleRoleDrag(vehicle,p)&&<button type="button" className="button button-borderless button-icon-only" aria-label={p.role==='crew'?'Mover '+p.name+' para passageiros':'Designar '+p.name+' como tripulante'} title={p.role==='crew'?'Mover para passageiros':'Designar como tripulação'} onClick={()=>switchRole(p)}><i className={p.role==='crew'?'fa-solid fa-user-minus':'fa-solid fa-user-plus'} aria-hidden="true"/></button>}
                            </div>
                          ))
                        )}
                      </div>
                    </section>
                    {crewPanel != null && <div className="tidy5e-embedded-panel">{typeof crewPanel === 'function' ? crewPanel(effectiveUnlocked) : crewPanel}</div>}
                  </div>
                </div>
              </div>
            </TidyPersistentTab>

            <TidyPersistentTab active={tabSelection.isTabActive('cargo')} available={tabSelection.isTabAvailable('cargo')}>
              <div {...tabPanelAttributes('cargo', tabSelection.isTabActive('cargo'), 'tidy-tab cargo')}>
                <div className="tab-content">
                  <section className="tidy-table">
                    <header className="tidy-table-header-row theme-dark">
                      <div className="tidy-table-header-cell header-label-cell primary">
                        <h3>Carga</h3>
                        <span className="table-header-count">{vehicle.cargo?.length ?? 0}</span>
                      </div>
                      {vehicle.cargoCapacity && (
                        <div className="tidy-table-header-cell">
                          {vehicle.cargoCapacity.value}/{vehicle.cargoCapacity.max}{' '}
                          {vehicle.cargoCapacity.units ?? 'ton'}
                        </div>
                      )}
                    </header>
                    <div className="item-table-body">
                      {!vehicle.cargo || vehicle.cargo.length === 0 ? (
                        <div className="empty-state-container" style={{ padding: '1rem' }}>
                          <span className="color-text-lighter">Porão vazio.</span>
                        </div>
                      ) : (
                        vehicle.cargo.map((item) => (
                          <div key={item.id} className={`tidy-table-row secondary-inventory-row${item.equipped ? ' equipped' : ''}`}>
                            <span className="tidy-table-cell primary item-label font-label-medium">{item.image && <img className="item-image" src={item.image} alt="" />}<span className="cell-name">{item.name}</span></span>
                            <span className="tidy-table-cell secondary-quantity-column font-data-medium color-text-lighter">×{item.quantity}</span>
                          </div>
                        ))
                      )}
                    </div>
                  </section>
                  {cargoPanel != null && <div className="tidy5e-embedded-panel">{typeof cargoPanel === 'function' ? cargoPanel(effectiveUnlocked) : cargoPanel}</div>}
                </div>
              </div>
            </TidyPersistentTab>

            <TidyPersistentTab active={tabSelection.isTabActive('effects')} available={tabSelection.isTabAvailable('effects')}>
              <div {...tabPanelAttributes('effects', tabSelection.isTabActive('effects'), 'tidy-tab effects')}>
                <div className="tab-content">
                  {!vehicle.conditions || vehicle.conditions.length === 0 ? (
                    <p className="color-text-lighter font-default-medium">
                      Nenhuma condição ativa neste veículo.
                    </p>
                  ) : (
                    <ul className="pills">
                      {vehicle.conditions.map((c) => (
                        <li key={c} className="pill pill-medium">
                          {conditionLabel(c)}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </TidyPersistentTab>

            <TidyPersistentTab active={tabSelection.isTabActive('description')} available={tabSelection.isTabAvailable('description')}>
              <div {...tabPanelAttributes('description', tabSelection.isTabActive('description'), 'tidy-tab description')}>
                <div className="tab-content">
                  <p className="font-default-longform color-text-default" style={{ whiteSpace: 'pre-wrap' }}>
                    {vehicle.description && vehicle.description.trim() !== ''
                      ? vehicle.description
                      : 'Sem descrição do veículo.'}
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
