import { TooltipButton } from '../tooltips/TooltipButton';
import { TidyTooltip } from '../tooltips/TooltipPortal';
import {globalEmptySectionNames,knownGlobalSectionNames} from '../features/custom-item-sections';
import {useDragCancellation} from '../features/use-drag-cancellation';
import {staysInDropTarget} from '../features/drag-lifecycle';
import { SECTION_ASSIGNMENT_MIME, liveSectionDrag, sectionAssignmentChange, type SectionAssignmentDrag } from '../features/section-assignment-drag';
import { rowMenuKeyboard } from '../context-menu/secondary-row-menu';
import { useTidyContextMenu } from '../context-menu/FloatingContextMenu';
import { TidyMenuButton } from '../context-menu/TidyMenuButton';
import { buildSectionContextMenu } from '../context-menu/builders';
import { useTidySetting } from '../settings/store';
import { useTabPanelActive } from './TidyPersistentTab';
import { SectionSelectorDialog } from '../applications/Dialogs';
import type { TidyTheme } from '../types';
import { useCustomSections } from '../features/sections-and-columns';
import { createPortal } from 'react-dom';
import { useTableLayout, orderedEntries, sectionDomain, actionPartition, type LayoutEntry, type TableDomain } from '../features/table-layout';
import { TableOptions } from './TableOptions';
import { Fragment, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode, type DragEventHandler, type MouseEventHandler } from 'react';
import { useResizeWidth } from './QuadronePrimitives';
import { GameIcon } from './GameIcon';
import { SectionCommandScope } from '../extensions/section-command-scope';
import { buildSectionExtensionItems, characterSectionContext } from '../extensions/section-commands';

/** Port of TidyItemTable, TidyTable, TidyItemTableRow, TidyTableRow and
 * ItemsActionBar at kgar/foundry-vtt-tidy-5e-sheets@f4e01c7.
 * Host data/actions are supplied as props rather than Foundry documents. */
export interface ItemColumn {
  key: string;
  label: ReactNode;
  tooltip?: string;
  widthRems: number;
  priority: number;
}
export function visibleItemColumns(columns: readonly ItemColumn[], widthPx: number, rootFontPx: number, actionsWidthRems: number, minPrimaryRems = 12.5): ItemColumn[] {
  if (widthPx <= 0 || rootFontPx <= 0) return [...columns];
  let availableRems = widthPx / rootFontPx - actionsWidthRems;
  const hidden = new Set<string>();
  for (const column of [...columns].sort((a, b) => b.priority - a.priority)) {
    if (availableRems - column.widthRems < minPrimaryRems) hidden.add(column.key);
    else availableRems -= column.widthRems;
  }
  return columns.filter(column => !hidden.has(column.key));
}

export type ItemSort = 'original' | 'name';
export function useItemTableControls(documentId: string, tab: string, sheetType?:string, canConfigure=true) {
  const [globalSections]=useTidySetting('globalCustomSections');
  const globalSectionNames=knownGlobalSectionNames(globalSections);
  const emptyGlobalSections=sheetType?globalEmptySectionNames(globalSections,sheetType,tab):[];
  const [layout, updateLayout] = useTableLayout(documentId, tab);
  const customSections = useCustomSections(JSON.stringify([documentId,tab]));
  const sectionDrag=useRef<SectionAssignmentDrag|null>(null);
  useDragCancellation(()=>{sectionDrag.current=null;});
  useEffect(()=>{sectionDrag.current=null;return ()=>{sectionDrag.current=null;};},[customSections.scopeKey]);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<ItemSort>('original');
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const toggle = (key: string) => setCollapsed(previous => {
    const next = new Set(previous);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });
  const allCollapsed = (keys: readonly string[]) => keys.length > 0 && keys.every(key => collapsed.has(key));
  const toggleAll = (keys: readonly string[]) => setCollapsed(previous => {
    const next = new Set(previous);
    const open = keys.every(key => previous.has(key));
    for (const key of keys) { if (open) next.delete(key); else next.add(key); }
    return next;
  });
  return { search, setSearch, sort, setSort, collapsed, toggle, allCollapsed, toggleAll, tab, canConfigure, layout, updateLayout, customSections, sectionDrag, globalSectionNames, emptyGlobalSections,
    orderSections: <T extends {key:string}>(entries: readonly T[]) => orderedEntries(entries, layout.sections),
    actionKeys: (domain: TableDomain, keys: readonly string[]) => actionPartition(canConfigure ? keys : keys.filter(key => key !== 'section' && !(domain === 'inventory' && key === 'remove')), layout.actions[domain]),
  };
}
export type ItemTableControls = ReturnType<typeof useItemTableControls>;

/** Only the local assignment handle in this mounted table controller can originate a drop. */
function useSectionAssignmentDrop(controls:ItemTableControls,targetKey:string|null,enabled:boolean) {
  const [over,setOver]=useState(false);
  const active=useTabPanelActive();
  const latest=useRef({controls,targetKey,enabled,active});
  latest.current={controls,targetKey,enabled,active};
  useDragCancellation(()=>setOver(false));
  useEffect(()=>{setOver(false);},[enabled,active,targetKey,controls.customSections.scopeKey]);
  const eligible=(event:import('react').DragEvent<HTMLElement>)=>{
    const now=latest.current;
    return now.active&&now.enabled&&event.dataTransfer.types.includes(SECTION_ASSIGNMENT_MIME)&&
      liveSectionDrag(now.controls.sectionDrag.current,now.controls.customSections.scopeKey,now.controls.customSections.assignments,now.targetKey);
  };
  return {over,handlers:{
    onDragOver:(event:import('react').DragEvent<HTMLElement>)=>{
      if(!eligible(event)){setOver(false);return;}
      event.preventDefault();event.stopPropagation();event.dataTransfer.dropEffect='move';setOver(true);
    },
    onDragLeave:(event:import('react').DragEvent<HTMLElement>)=>{
      if(staysInDropTarget(event.currentTarget,event.relatedTarget))return;
      setOver(false);
    },
    onDrop:(event:import('react').DragEvent<HTMLElement>)=>{
      setOver(false);
      if(!eligible(event))return;
      const now=latest.current,drag=now.controls.sectionDrag.current;
      if(!drag||event.dataTransfer.getData(SECTION_ASSIGNMENT_MIME)!==drag.id)return;
      const target=sectionAssignmentChange(now.controls.customSections.assignments,drag.id,drag.previous,now.targetKey);
      if(!target)return;
      event.preventDefault();event.stopPropagation();now.controls.sectionDrag.current=null;
      now.controls.customSections.assignIfCurrent(drag.id,drag.previous,target.name);
    },
  }};
}

export function sortItems<T>(items: readonly T[], sort: ItemSort, name: (item: T) => string): T[] {
  return sort === 'name' ? [...items].sort((a,b) => name(a).localeCompare(name(b), 'pt-BR')) : [...items];
}
export function matchesItem(search: string, ...values: string[]): boolean {
  const query = search.trim().toLocaleLowerCase('pt-BR');
  return !query || values.some(value => value.toLocaleLowerCase('pt-BR').includes(query));
}

export function ItemsActionBar({ controls, sectionKeys, configSections, children, placeholder = 'Buscar…', disableCollapse = false, disableSort = false, configTab }: {
  controls: ItemTableControls; sectionKeys: readonly string[]; configSections?: readonly LayoutEntry[]; children?: ReactNode; placeholder?: string; disableCollapse?: boolean; disableSort?: boolean; configTab?: string;
}) {
  const [configOpen, setConfigOpen] = useState(false);
  if (configOpen && !controls.canConfigure) setConfigOpen(false);
  const visibleKeys = sectionKeys.filter(key => !controls.layout.sections.hidden.includes(key));
  const collapsed = controls.allCollapsed(visibleKeys);
  const resetDrop=useSectionAssignmentDrop(controls,null,controls.canConfigure && Object.keys(controls.customSections.assignments).length>0);
  return <section className="action-bar tidy-shared-action-bar" data-tidy-sheet-part="action-bar">
    <TooltipButton type="button" className={`button button-secondary button-icon-only expand-button button-toggle ${collapsed ? 'collapsed' : 'expanded'}`}
      aria-label={collapsed ? 'Expandir todas as seções' : 'Recolher todas as seções'} title={collapsed ? 'Expandir todas as seções' : 'Recolher todas as seções'}
      disabled={disableCollapse || visibleKeys.length === 0} onClick={() => controls.toggleAll(visibleKeys)}>
      <i className="expand-button-indicator fas fa-angles-down fa-fw" aria-hidden="true" />
    </TooltipButton>
    <search className="clearable-input">
      <span className="icon-and-input">
        <i className="fa-fw fa-solid fa-magnifying-glass" aria-hidden="true" />
        <input type="text" aria-label={placeholder} placeholder={placeholder} value={controls.search} onChange={e => controls.setSearch(e.target.value)} />
      </span>
      {controls.search && <TooltipButton type="button" className="unbutton clear-input" aria-label="Limpar busca" onClick={() => controls.setSearch('')}><i className="fas fa-xmark fa-fw" /></TooltipButton>}
    </search>
    {children}
    {controls.canConfigure && Object.keys(controls.customSections.assignments).length>0&&<span className="button button-tertiary" title="Arraste o controle de seção para restaurar a seção original" data-tidy-section-reset-drop="" {...resetDrop.handlers} style={resetDrop.over?{outline:'2px dashed currentColor'}:undefined}><i className="fa-solid fa-folder-tree" aria-hidden="true"/> Seção original</span>}
    {!disableSort&&<TooltipButton type="button" className="button button-secondary button-icon-only" aria-label={controls.sort === 'name' ? 'Restaurar ordem original' : 'Ordenar por nome'}
      title={controls.sort === 'name' ? 'Restaurar ordem original' : 'Ordenar por nome'} onClick={() => controls.setSort(value => value === 'name' ? 'original' : 'name')}>
      <i className={`fas ${controls.sort === 'name' ? 'fa-arrow-down-a-z' : 'fa-arrow-down-1-9'}`} aria-hidden="true" />
    </TooltipButton>}
    {controls.canConfigure && configSections && <TooltipButton type="button" className="button button-icon-only" aria-label="Configurar aba" title="Configurar aba" onClick={() => setConfigOpen(true)}><i className="fas fa-gear" /></TooltipButton>}
    {controls.canConfigure && configOpen && configSections && typeof document !== 'undefined' && createPortal(<TableOptions tab={configTab ?? controls.tab} sections={configSections} layout={controls.layout} onSave={value => controls.updateLayout(() => value)} onClose={() => setConfigOpen(false)} />, document.body)}
  </section>;
}
function widthStyle(widthRems: number): CSSProperties {
  return { '--tidy-table-column-width': widthRems + 'rem' } as CSSProperties;
}
export function TidyItemTable<T>({ sectionKey, title, rows, columns = [], actionWidthRems = 0, minPrimaryRems, controls, renderRow, className = '', empty, headerEnd, headerActions, forceOpen = false }: {
  sectionKey: string; title: ReactNode; rows: readonly T[]; columns?: readonly ItemColumn[]; actionWidthRems?: number; minPrimaryRems?: number; controls: ItemTableControls;
  renderRow: (row: T, columns: readonly ItemColumn[], index: number) => ReactNode; className?: string; empty?: ReactNode; headerEnd?: ReactNode; headerActions?: ReactNode; forceOpen?: boolean;
}) {
  const ref = useRef<HTMLElement>(null);
  const width = useResizeWidth(ref);
  const rootFont = typeof document === 'undefined' ? 16 : parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const visible = visibleItemColumns(orderedEntries(columns, controls.layout.columns[sectionDomain(sectionKey)]), width, rootFont, actionWidthRems, minPrimaryRems);
  const open = forceOpen || !controls.collapsed.has(sectionKey);
  const panelActive=useTabPanelActive();
  const [menusEnabled]=useTidySetting('useContextMenu');
  const {openMenu}=useTidyContextMenu();
  const [renameTheme,setRenameTheme]=useState<TidyTheme|null>(null);
  const commandScope = useContext(SectionCommandScope);
  const commandContext = commandScope && characterSectionContext(
    commandScope.documentId, commandScope.canEdit, controls.tab, sectionKey, rows.length, !open,
  );
  const commandSource = commandScope && commandContext ? { ...commandScope, context: commandContext } : undefined;
  const latest=useRef({controls,sectionKey,forceOpen,panelActive,menusEnabled,commandSource});
  latest.current={controls,sectionKey,forceOpen,panelActive,menusEnabled,commandSource};
  useEffect(()=>{if(!panelActive||!menusEnabled||!controls.canConfigure)setRenameTheme(null);},[panelActive,menusEnabled,controls.canConfigure]);
  const customTitle=/^custom:(?:inventory|spell|feature|attack|member):(.+)$/.exec(sectionKey)?.[1];
  const assignmentDrop=useSectionAssignmentDrop(controls,sectionKey,controls.canConfigure && !!customTitle&&!controls.layout.sections.hidden.includes(sectionKey));
  const current=()=>latest.current.panelActive && latest.current.menusEnabled && latest.current.sectionKey===sectionKey && !latest.current.controls.layout.sections.hidden.includes(sectionKey);
  const extensionItems = commandSource && panelActive && menusEnabled && !controls.layout.sections.hidden.includes(sectionKey)
    ? buildSectionExtensionItems(commandSource, () => ref.current?.isConnected && current() ? latest.current.commandSource : undefined)
    : [];
  const menu=(event:Parameters<typeof openMenu>[0])=>{
    if(!menusEnabled||!current())return;
    const theme=ref.current?.closest('.tidy5e-sheet')?.classList.contains('theme-light')?'theme-light':'theme-dark';
    openMenu(event,[...buildSectionContextMenu({canEdit:true,collapsed:!open,
      onToggleCollapse:forceOpen?undefined:()=>{if(current()&&!latest.current.forceOpen&&latest.current.controls.collapsed.has(sectionKey)===!open)latest.current.controls.toggle(sectionKey);},
      onRename:controls.canConfigure && customTitle?()=>{if(current() && latest.current.controls.canConfigure)setRenameTheme(theme);}:undefined,
    }),...extensionItems],theme);
  };
  if (controls.layout.sections.hidden.includes(sectionKey)) return null;
  return <section ref={ref} className={`tidy-table ${className}`} data-tidy-sheet-part="item-table" data-tidy-section-key={sectionKey}>
    <header className="tidy-table-header-row toggleable theme-dark" data-tidy-sheet-part="table-header-row" data-context-menu="section" onContextMenu={menu} {...assignmentDrop.handlers}
      style={assignmentDrop.over?{outline:'2px dashed currentColor',outlineOffset:'-2px'}:undefined}
      onKeyDown={event=>{if(menusEnabled)rowMenuKeyboard(event,menu);}}>
      <div className="tidy-table-header-cell header-label-cell primary">
        <TooltipButton type="button" className={`button button-borderless button-icon-only expand-button${open ? ' expanded' : ''}`}
          aria-label={open ? 'Recolher seção' : 'Expandir seção'} aria-expanded={open} disabled={forceOpen} onClick={() => controls.toggle(sectionKey)}>
          <i className="fas fa-angle-right" aria-hidden="true" />
        </TooltipButton>
        <h3>{title}</h3><span className="table-header-count">{rows.length}</span>
        {headerEnd}
        {menusEnabled && panelActive && (controls.canConfigure && (!forceOpen || customTitle) || extensionItems.length > 0) && <TidyMenuButton tooltip className="tidy-table-button button button-borderless button-icon-only" aria-label="Opções da seção" onClick={menu}><i className="fa-solid fa-ellipsis-vertical" aria-hidden="true"/></TidyMenuButton>}
      </div>
      {visible.map(column => column.tooltip ? <TidyTooltip key={column.key} content={column.tooltip} accessibleDescription={column.tooltip}
        renderTrigger={trigger => <div {...trigger} tabIndex={0} className="tidy-table-header-cell" data-tidy-column-key={column.key} style={widthStyle(column.widthRems)}>{column.label}</div>}/>
        : <div key={column.key} className="tidy-table-header-cell" data-tidy-column-key={column.key} style={widthStyle(column.widthRems)}>{column.label}</div>)}
      {actionWidthRems > 0 && <div className="tidy-table-header-cell header-cell-actions" data-tidy-column-key="row-actions" style={widthStyle(actionWidthRems)}>{headerActions}</div>}
    </header>
    {open && <div className="item-table-body">{rows.length ? rows.map((row, index) => renderRow(row, visible, index)) : empty}</div>}
    {controls.canConfigure && panelActive && renameTheme && customTitle && typeof document!=='undefined' && createPortal(<SectionSelectorDialog itemName={customTitle} currentSection={customTitle} availableSections={[...new Set(Object.values(controls.customSections.assignments))]} initialTheme={renameTheme} onSelectSection={name=>{if(current() && latest.current.controls.canConfigure)latest.current.controls.customSections.renameSection(sectionKey,name);}} onClose={()=>setRenameTheme(null)}/>,document.body)}
  </section>;
}
export function TidyItemRow({ id, kind, name, icon, image, artwork: customArtwork, subtitle, expandLabel, equipped, expanded, onExpand, onUse, iconExpands = true, useLabel, useIcon, useExpanded, onOpen, onDragStart, onContextMenu, state, columns = [], cell, actions, actionWidthRems = 0, summary, afterRow, className = '' }: {
  id: string; kind: string; name: string; icon: string; image?: string; artwork?: ReactNode; subtitle?: ReactNode; expandLabel?: string; equipped?: boolean;
  expanded?: boolean; onExpand?: () => void; onUse?: () => void; iconExpands?: boolean; useLabel?: string; useIcon?: string; useExpanded?: boolean; onOpen?: () => void; onDragStart?: DragEventHandler<HTMLButtonElement>; onContextMenu?: MouseEventHandler<HTMLDivElement>; state?: ReactNode;
  columns?: readonly ItemColumn[]; cell?: (key: string) => ReactNode; actions?: ReactNode; actionWidthRems?: number;
  summary?: ReactNode; afterRow?: ReactNode; className?: string;
}) {
  const [inlineActivitiesPosition]=useTidySetting('inlineActivitiesPosition');
  const iconAction = onUse ?? onOpen ?? (iconExpands ? onExpand : undefined);
  const artwork = customArtwork ?? (image ? <img className="item-image" src={image} alt="" /> : <GameIcon name={icon} className="item-image" />);
  return <div className="tidy-table-row-container" data-item-id={id}>
    <div className={`tidy-table-row tidy-table-row-v2${expanded ? ' expanded' : ''}${equipped ? ' equipped' : ''} ${className}`}
      data-tidy-table-row="" data-tidy-sheet-part="item-table-row" data-tidy-item-type={kind} onContextMenu={onContextMenu}
      onKeyDown={onContextMenu ? event => {
        if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
        if (!(event.target instanceof HTMLElement)) return;
        const rect=event.target.getBoundingClientRect();
        const handled=!event.target.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:rect.left,clientY:rect.bottom}));
        if(handled){event.preventDefault();event.stopPropagation();}
      } : undefined}>
      <div className="highlight" />
      {!iconExpands && !iconAction ? <span className="tidy-table-row-use-button" aria-hidden="true">{artwork}</span> :
      <TooltipButton type="button" className="tidy-table-row-use-button" aria-label={onUse ? (useLabel ?? `Usar ${name}`) : onOpen ? `Abrir ficha: ${name}` : `Ver ${name}`}
        aria-expanded={onUse ? useExpanded : undefined} title={onUse ? (useLabel ?? `Usar ${name}`) : onOpen ? `Abrir ficha: ${name}` : `Ver ${name}`}
        disabled={!iconAction} onClick={iconAction}>
        {artwork}
        <span className="roll-prompt"><i className={onUse ? (useIcon ?? 'fa-solid fa-dice-d20') : 'fa-solid fa-book-open'} aria-hidden="true" /></span>
      </TooltipButton>}
      <div className="tidy-table-cell primary item-label text-cell">
        {onExpand ? <TooltipButton type="button" className="unbutton item-name" title={name} aria-label={expandLabel} aria-description={expandLabel&&typeof subtitle==='string'?subtitle:undefined} aria-expanded={expanded} draggable={!!onDragStart} onDragStart={onDragStart} onClick={onExpand}>
          <span className="cell-text"><span className="cell-name">{name}</span>{subtitle && <span className="cell-context">{subtitle}</span>}</span>
          <span className={`row-detail-expand-indicator ${expanded ? 'expanded' : 'collapsed'}`}><i className="fa-solid fa-angle-right expand-indicator" /></span>
        </TooltipButton> : <span className="item-name"><span className="cell-text"><span className="cell-name">{name}</span>{subtitle && <span className="cell-context">{subtitle}</span>}</span></span>}
      </div>
      {state}
      {columns.map(column => <div key={column.key} className="tidy-table-cell" data-tidy-column-key={column.key} style={widthStyle(column.widthRems)}>{cell?.(column.key)}</div>)}
      {actionWidthRems > 0 && <div className="tidy-table-cell tidy-table-actions" data-tidy-column-key="row-actions" style={widthStyle(actionWidthRems)}>{actions}</div>}
    </div>
    {[...(inlineActivitiesPosition==='top'?['activities','summary']:['summary','activities'])].map(part=>part==='activities'?<Fragment key="activities">{afterRow}</Fragment>:expanded&&summary!=null?<div key="summary" className="editor-rendered-content" data-tidy-sheet-part="item-summary"><div className="user-select-text" style={{ whiteSpace: 'pre-wrap' }}>{summary}</div></div>:null)}
  </div>;
}
export function FavoriteAction({ active, toggle }: { active: boolean; toggle: () => void }) {
  return <TooltipButton type="button" className="button button-borderless button-icon-only" aria-pressed={active} aria-label={active ? 'Remover dos favoritos' : 'Fixar nos favoritos'}
    onClick={toggle}><i className={`${active ? 'fas color-text-gold' : 'far color-text-lightest'} fa-star`} /></TooltipButton>;
}
