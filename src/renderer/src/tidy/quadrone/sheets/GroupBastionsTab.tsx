import { confirmAction, confirmThen } from '../../../store/confirm';
import { useTidyContextMenu } from '../context-menu/FloatingContextMenu';
import { buildGroupBastionFacilityMenu } from '../context-menu/builders';
import { currentMenuRow,rowMenuKeyboard } from '../context-menu/secondary-row-menu';
import { useTabPanelActive } from '../components/TidyPersistentTab';
import { useTidySetting } from '../settings/store';
import { useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { TidyBastionOccupancy, TidyGroupBastionFacility, TidyGroupSheetData } from '../host-api';
import type { TidyTheme } from '../types';
import { useResizeWidth } from '../components/QuadronePrimitives';
import { visibleItemColumns, type ItemColumn } from '../components/TidyItemTable';
import { GameIcon } from '../components/GameIcon';
import { SecondaryActorPortrait } from './SecondaryActorPortrait';
import { TidyTooltip } from '../tooltips/TooltipPortal';
import { OccupantSummaryTooltip } from '../tooltips/QuadroneTooltips';
import { bastionFacilityColumns, bastionOrderColumns, bastionProgress, groupBastionSections, groupBastionOrders, canGroupBastionAction, groupBastionCancelRequest, type GroupBastionCancelRequest, type BastionSection, type BastionFacilityAction } from './group-bastions';

export interface GroupBastionActions {
  /** Host opens the specific authorized facility. */
  onOpenFacility?: (bastionId: string, facilityId: string) => void;
  /** Host owns permission, revision checks, confirmations and transaction semantics. */
  onFacilityAction?: (request: { groupId: string; bastionId: string; ownerId: string; facilityId: string; expectedRevision: number; action: BastionFacilityAction }) => Promise<string | null>;
  /** Cancel a queued order without resolving or advancing a turn. */
  onCancelOrder?: (request: GroupBastionCancelRequest) => Promise<string | null>;
  /** Host prompts for group-scoped turn results and validates membership. */
  onAdvanceTurn?: (groupId: string) => Promise<string | null>;
}

function Cells({ columns, cell }: { columns: readonly ItemColumn[]; cell: (key: string) => ReactNode }) {
  return <>{columns.map(c => <div key={c.key} className="tidy-table-cell" data-tidy-column-key={c.key} style={{'--tidy-table-column-width':c.widthRems+'rem'} as CSSProperties}>{cell(c.key)}</div>)}</>;
}

function BastionTable({ name, title, count, columns, open, toggle, children }: {
  name: string; title: string; count: number; columns: readonly ItemColumn[]; open: boolean; toggle: () => void; children: ReactNode;
}) {
  return <section className={'tidy-table '+name} data-tidy-section-key={name}>
    <header className="tidy-table-header-row toggleable theme-dark">
      <div className="tidy-table-header-cell header-label-cell primary">
        <button type="button" className={'button button-borderless button-icon-only expand-button'+(open?' expanded':'')} aria-label={open?'Recolher seção':'Expandir seção'} aria-expanded={open} onClick={toggle}><i className="fas fa-angle-right" aria-hidden="true" /></button>
        <h3>{title}<span className="table-header-count">{count}</span></h3>
      </div>
      {columns.map(c=><div key={c.key} className="tidy-table-header-cell" data-tidy-column-key={c.key} style={{'--tidy-table-column-width':c.widthRems+'rem'} as CSSProperties}>{c.label}</div>)}
    </header>
    {open && <div className="item-table-body">{children}</div>}
  </section>;
}

function Occupancy({ occupancy, label, theme, add }: { occupancy?: TidyBastionOccupancy; label: string; theme: TidyTheme; add?: () => void }) {
  if (!occupancy || !Number.isFinite(occupancy.count) || occupancy.count < 0) return <span className="color-text-lightest">—</span>;
  const text = <><span className="value font-label-medium color-text-default">{occupancy.count}</span>{occupancy.max !== undefined && <><span className="separator">/</span><span className="max font-default-medium color-text-default">{occupancy.max}</span></>}</>;
  const trigger = add ? <button type="button" className="unbutton bastion-occupancy interactive" aria-label={'Adicionar '+label.toLocaleLowerCase('pt-BR')} onClick={add}>{text}</button> : <span className="bastion-occupancy" tabIndex={0}>{text}</span>;
  return occupancy.occupants !== undefined ? <TidyTooltip theme={theme} content={<OccupantSummaryTooltip title={label} occupants={occupancy.occupants} capacity={occupancy.max} />}>{trigger}</TidyTooltip> : trigger;
}

function Progress({ facility, decrease, increase }: { facility: TidyGroupBastionFacility; decrease?: () => void; increase?: () => void }) {
  const percentage = bastionProgress(facility.progress), progress = facility.progress;
  if (percentage === undefined || !progress) return <span className="color-text-lightest">—</span>;
  const meter = <div className="meter progress facility-progress theme-dark" role="meter" aria-label="Progresso da ordem" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percentage} aria-valuetext={progress.value+'/'+progress.max+' dias'} style={{'--bar-percentage':percentage+'%'} as CSSProperties}>
    <div className="label"><span className="flexrow counter"><span className="value font-label-medium">{progress.value}</span><span className="separator">/</span><span className="max font-default-medium">{progress.max}</span><span className="units font-default-medium color-text-lighter lowercase">dias</span></span></div>
  </div>;
  return decrease || increase ? <div className="facility-progress-adjust tidy-inline-quantity-tracker">
    <button type="button" className="command decrementer" aria-label="Diminuir progresso" disabled={!decrease} onClick={decrease}><i className="fa-solid fa-minus" aria-hidden="true" /></button>{meter}
    <button type="button" className="command incrementer" aria-label="Aumentar progresso" disabled={!increase} onClick={increase}><i className="fa-solid fa-plus" aria-hidden="true" /></button>
  </div> : meter;
}

export function GroupBastionsTab({ group, isGm, theme, onOpenMember, actions }: {
  group: TidyGroupSheetData; isGm: boolean; theme: TidyTheme; onOpenMember?: (id: string) => void; actions?: GroupBastionActions;
}) {
  const [search,setSearch] = useState('');
  const [collapsed,setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState<string|null>(null);
  const pending = useRef(false);
  const ref = useRef<HTMLDivElement>(null);
  const width = useResizeWidth(ref);
  const font = typeof document === 'undefined' ? 16 : parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const facilityColumns = visibleItemColumns(bastionFacilityColumns,width,font,0);
  const orderColumns = visibleItemColumns(bastionOrderColumns,width,font,0);
  const sections = groupBastionSections(group.bastions ?? [],group.members,search);
  const orders = groupBastionOrders(sections);
  const {openMenu}=useTidyContextMenu();
  const [menusEnabled]=useTidySetting('useContextMenu');
  const panelActive=useTabPanelActive();
  const latestMenu=useRef({group,isGm,actions,sections,panelActive,menusEnabled});
  latestMenu.current={group,isGm,actions,sections,panelActive,menusEnabled};
  const searching = !!search.trim();
  const keys = ['bastion-orders','bastion-facilities'];
  const toggle = (key: string) => setCollapsed(previous => {
    const next = new Set(previous); if(next.has(key))next.delete(key);else next.add(key);return next;
  });
  const isOpen = (key: string) => searching || !collapsed.has(key);
  const run = async (operation: () => Promise<string|null>) => {
    if (pending.current) return;
    pending.current = true;setBusy(true);setError(null);
    try { setError(await operation()); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { pending.current = false;setBusy(false); }
  };
  const openFacility = (section: BastionSection, facility: TidyGroupBastionFacility) => actions?.onOpenFacility && group.bastions?.filter(b=>b.id===section.bastion.id).length===1 && section.bastion.facilities?.filter(f=>f.id===facility.id).length===1
    ? () => actions.onOpenFacility?.(section.bastion.id,facility.id) : undefined;
  const action = (section: BastionSection, facility: TidyGroupBastionFacility, kind: BastionFacilityAction) => {
    const b = section.bastion;
    if (!actions?.onFacilityAction || busy || !section.member || !canGroupBastionAction(b,facility,kind,isGm) || group.bastions?.filter(row=>row.id===b.id).length!==1) return undefined;
    return async () => {
      if ((kind==='increment' || kind==='decrement') && !(await confirmAction({ title: 'Ajustar o progresso desta ordem?', action: 'Ajustar' }))) return;
      void run(()=>actions.onFacilityAction!({groupId:group.id,bastionId:b.id,ownerId:b.ownerId!,facilityId:facility.id,expectedRevision:b.revision!,action:kind}));
    };
  };
  const facilityMenu=(section:BastionSection,facility:TidyGroupBastionFacility,event:Parameters<typeof openMenu>[0])=>{
    const current=()=>{
      const now=latestMenu.current;
      const matches=now.sections.filter(row=>row.bastion.id===section.bastion.id);
      const live=matches[0];
      if(!now.panelActive||!now.menusEnabled||now.group.id!==group.id||matches.length!==1||!live||live.bastion.revision!==section.bastion.revision||live.bastion.ownerId!==section.bastion.ownerId||!currentMenuRow(live.facilities,facility))return undefined;
      return {now,live};
    };
    if(!current())return;
    const canCancel = !busy && actions?.onCancelOrder && groupBastionCancelRequest(group, section.bastion.id, facility.id);
    openMenu(event,buildGroupBastionFacilityMenu({
      onOpen:openFacility(section,facility)?()=>{const hit=current();if(hit&&hit.now.group.bastions?.filter(b=>b.id===section.bastion.id).length===1)hit.now.actions?.onOpenFacility?.(section.bastion.id,facility.id);}:undefined,
      onUse:action(section,facility,'use')?()=>{const hit=current();if(hit&&hit.live.member&&!pending.current&&hit.now.actions?.onFacilityAction&&canGroupBastionAction(hit.live.bastion,facility,'use',hit.now.isGm))void run(()=>hit.now.actions!.onFacilityAction!({groupId:hit.now.group.id,bastionId:hit.live.bastion.id,ownerId:hit.live.bastion.ownerId!,facilityId:facility.id,expectedRevision:hit.live.bastion.revision!,action:'use'}));}:undefined,
      onCancelOrder:canCancel ? () => {
        const hit = current();
        const cancel = hit?.now.actions?.onCancelOrder;
        if (!hit || !cancel || pending.current) return;
        const request = groupBastionCancelRequest(hit.now.group, hit.live.bastion.id, facility.id);
        if (request) void run(() => cancel(request));
      } : undefined,
    }),theme);
  };
  const renderProgress = (section: BastionSection,facility: TidyGroupBastionFacility) => <Progress facility={facility} decrease={action(section,facility,'decrement')} increase={action(section,facility,'increment')} />;
  const renderFacilityCell = (section: BastionSection,facility: TidyGroupBastionFacility,key: string) => {
    if(key==='order')return <span className="bastion-order truncate">{facility.order?.label ?? '—'}</span>;
    if(key==='progress')return renderProgress(section,facility);
    if(key==='hirelings')return <Occupancy occupancy={facility.hirelings} label="Ajudantes" theme={theme} add={action(section,facility,'add-hireling')} />;
    if(key==='defenders')return <Occupancy occupancy={facility.defenders} label="Defensores" theme={theme} add={action(section,facility,'add-defender')} />;
    return null;
  };
  return <div className="tab-right-column">
    <section className="action-bar" data-tidy-sheet-part="action-bar">
      <button type="button" className={'button button-secondary button-icon-only expand-button button-toggle '+(keys.every(k=>collapsed.has(k))?'collapsed':'expanded')} aria-label="Expandir ou recolher seções" disabled={searching} onClick={()=>setCollapsed(keys.every(k=>collapsed.has(k))?new Set():new Set(keys))}><i className="expand-button-indicator fas fa-angles-down fa-fw" aria-hidden="true" /></button>
      <search className="clearable-input"><span className="icon-and-input"><i className="fa-fw fa-solid fa-magnifying-glass" aria-hidden="true" /><input type="text" aria-label="Buscar bastiões" placeholder="Buscar bastiões…" value={search} onChange={e=>setSearch(e.target.value)} /></span>{search && <button type="button" className="unbutton clear-input" aria-label="Limpar busca" onClick={()=>setSearch('')}><i className="fas fa-xmark fa-fw" /></button>}</search>
      {isGm && actions?.onAdvanceTurn && <button type="button" className="button" disabled={busy || !(group.bastions?.length)} onClick={()=>{confirmThen({ title: 'Avançar o turno dos bastiões deste grupo?', action: 'Avançar turno' }, () => void run(()=>actions.onAdvanceTurn!(group.id)));}}><i className="fa-solid fa-calendar-clock" aria-hidden="true" /> Avançar turno</button>}
    </section>
    <div className="tab-content" ref={ref}>
      {error && <p role="alert" className="color-text-warning">{error}</p>}
      {!sections.length && <div className="empty-state-container empty-state-description">{searching?'Nenhum bastião corresponde à busca.':'Nenhum bastião registrado para este grupo.'}</div>}
      {sections.length>0 && (!searching || orders.length>0) && <BastionTable name="bastion-orders" title="Ordens" count={orders.length} columns={orderColumns} open={isOpen('bastion-orders')} toggle={()=>toggle('bastion-orders')}>
        {!orders.length && <div className="empty-state-container empty-state-description">{sections.some(s=>s.bastion.facilities===undefined)?'Ordens não informadas pelo Host.':'Nenhuma ordem em andamento.'}</div>}
        {orders.map(({section,facility},index)=><div key={JSON.stringify([section.bastion.id,facility.id,index])} className="tidy-table-row bastion-order" data-item-id={facility.id} data-member-uuid={section.bastion.ownerId} data-context-menu="group-bastion-facility" tabIndex={menusEnabled?0:undefined} onContextMenu={event=>facilityMenu(section,facility,event)} onKeyDown={event=>rowMenuKeyboard(event,anchor=>facilityMenu(section,facility,anchor))}>
          <div className="tidy-table-cell primary text-cell item-label"><span className="bastion-order-name truncate">{facility.order?.label}{facility.order?.craftName?' · '+facility.order.craftName:''}</span></div>
          <Cells columns={orderColumns} cell={key=>key==='progress'?renderProgress(section,facility):key==='facility'?(openFacility(section,facility)?<button type="button" className="unbutton truncate" onClick={openFacility(section,facility)}>{facility.name}</button>:<span className="truncate">{facility.name}</span>):key==='player'?<span className="truncate">{section.member?.name??section.bastion.ownerName??'—'}</span>:null}/>
        </div>)}
      </BastionTable>}
      {sections.length>0 && <BastionTable name="bastion-facilities" title="Instalações" count={sections.reduce((n,s)=>n+s.facilities.length,0)} columns={facilityColumns} open={isOpen('bastion-facilities')} toggle={()=>toggle('bastion-facilities')}>
        {sections.map(section=>{
          const b=section.bastion, m=section.member;
          const subtitle = [b.facilities!==undefined ? (b.facilities.filter(f=>f.kind==='special').length+(b.specialCapacity===undefined?'':'/'+b.specialCapacity)+' especiais') : undefined,b.facilities!==undefined ? b.facilities.filter(f=>f.kind==='basic').length+' básicas':undefined,b.level!==undefined?'Nível '+b.level:undefined].filter(Boolean).join(' · ');
          const name=[m?.name??b.ownerName,b.name].filter(Boolean).join(' — ');
          return <div key={b.id} className="tidy-table-bastion-row">
            <div className="tidy-table-row bastion-member" data-member-uuid={b.ownerId}>
              <div className="tidy-table-cell primary text-cell item-label flexrow">
                {m && <SecondaryActorPortrait name={m.name} image={m.image} icon="fas fa-user" />}
                <div className="actor-name-container flexcol"><div className="actor-name"><h4 className="font-label-medium">{onOpenMember&&b.ownerId?<button type="button" className="unbutton" onClick={()=>onOpenMember(b.ownerId!)}>{name}</button>:name}</h4>
                  {subtitle&&<span className="font-default-medium color-text-gold-emphasis">{subtitle}</span>}
                  {b.summary&&<span className="font-default-small color-text-lighter">{b.summary}</span>}
                </div></div>
              </div>
              <Cells columns={facilityColumns} cell={key=>key==='hirelings'?<Occupancy occupancy={b.hirelings} label="Ajudantes" theme={theme}/>:key==='defenders'?<Occupancy occupancy={b.defenders} label="Defensores" theme={theme}/>:null}/>
            </div>
            {section.facilities.map((facility,index)=>{
              const use=action(section,facility,'use'),open=openFacility(section,facility);
              return <div key={JSON.stringify([facility.id,index])} className={'tidy-table-row bastion-facility '+facility.kind+(facility.disabled?' disabled':'')+(facility.building?' building':'')} data-item-id={facility.id} data-facility-id={facility.id} data-member-uuid={b.ownerId} data-context-menu="group-bastion-facility" tabIndex={menusEnabled?0:undefined} onContextMenu={event=>facilityMenu(section,facility,event)} onKeyDown={event=>rowMenuKeyboard(event,anchor=>facilityMenu(section,facility,anchor))}>
                <button type="button" className="tidy-table-row-use-button" disabled={!use&&!open} onClick={use??open} aria-label={(use?'Usar ':'Abrir ')+facility.name}>{facility.image?<img className="item-image" src={facility.image} alt=""/>:<GameIcon name="gear" className="item-image"/>}</button>
                <div className="tidy-table-cell primary text-cell item-label flexcol"><h4 className="font-label-medium facility-name">{open?<button type="button" className="unbutton" onClick={open}>{facility.name}</button>:facility.name}</h4><span className="subtitle font-default-medium color-text-lighter">{facility.subtitle??(facility.kind==='special'?'Especial':'Básica')}{facility.disabled?' · Desativada':''}{facility.building?' · Em construção':''}</span></div>
                <Cells columns={facilityColumns} cell={key=>renderFacilityCell(section,facility,key)}/>
              </div>;
            })}
            {!section.facilities.length && <div className="empty-state-container empty-state-description">{b.facilities===undefined?'Instalações não informadas pelo Host.':searching?'Nenhuma instalação corresponde à busca.':'Nenhuma instalação construída.'}</div>}
          </div>;
        })}
      </BastionTable>}
    </div>
  </div>;
}
