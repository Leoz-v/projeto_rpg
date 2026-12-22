import { confirmAction } from '../../../../store/confirm';
import { ReorderList, ReorderRow } from '../../features/list-reorder';
import { rowMenuKeyboard } from '../../context-menu/secondary-row-menu';
import { useDefinitionReorder } from './use-definition-reorder';
import { advancementOrderGroup } from './definition-order';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { AdvancementEditor } from './DefinitionEditors';
import { advancementConfigurationLabels, hitDieLabels, advancementValueLabel } from './advancement-configuration';
import { advancementSections, changeAdvancement, saveAdvancement } from './advancement-management';
import { useTabPanelActive } from '../../components/TidyPersistentTab';
import { useResizeWidth } from '../../components/QuadronePrimitives';
import { visibleItemColumns, type ItemColumn } from '../../components/TidyItemTable';
import { GameIcon } from '../../components/GameIcon';
import { calculateRowActionWidthRems } from '../../features/row-actions';
import { useTidyContextMenu, type ContextMenuItem } from '../../context-menu/FloatingContextMenu';
import { TidyMenuButton } from '../../context-menu/TidyMenuButton';
import { useTidySettings } from '../../settings/store';
import { advancementTypeChoices, advancementTypeLabel } from './definition-editing';
import type { TidyItemAdvancement, TidyItemSheetData, TidyItemSubtype } from '../../host-api';
import type { TidyTheme } from '../../types';

const COLUMNS: readonly ItemColumn[] = [{ key: 'value', label: 'Valor', widthRems: 4, priority: 250 }];
const widthStyle = (width: number): CSSProperties => ({ '--tidy-table-column-width': width + 'rem' } as CSSProperties);
interface Props {
  itemId: string;
  entries: readonly TidyItemAdvancement[];
  subtype: TidyItemSubtype;
  hitDie?: string | number | boolean | undefined;
  unlocked: boolean;
  theme: TidyTheme;
  onChange?: ((patch: Partial<TidyItemSheetData>) => void) | undefined;
}

/** ItemAdvancementTab.svelte / TidyAdvancementTableRow.svelte. The host's
 * separate progression panel owns all actual character changes. */
export function ItemAdvancementTab(props: Props) {
  const { itemId, entries, subtype, hitDie, unlocked, theme, onChange } = props;
  const panelActive = useTabPanelActive();
  const activeRef = useRef(panelActive);
  activeRef.current = panelActive;
  const editable = unlocked && onChange !== undefined && panelActive;
  const canCreate = editable && advancementTypeChoices(subtype).length > 0;
  const { openMenu, closeMenu } = useTidyContextMenu();
  const { useContextMenu } = useTidySettings();
  const ref = useRef<HTMLDivElement>(null);
  const width = useResizeWidth(ref);
  const [editing, setEditing] = useState<{ itemId: string; subtype: TidyItemSubtype; entry?: TidyItemAdvancement; level?: number } | null>(null);
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const toggleSummary = (id: string) => setExpanded(previous => {
    const next = new Set(previous);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const latest = useRef(props);
  latest.current = props;
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; closeMenu(); };
  }, [closeMenu]);
  useEffect(() => { if (!editable) setEditing(null); }, [editable]);
  useEffect(() => { setEditing(previous => previous?.itemId === itemId && previous.subtype === subtype ? previous : null); setExpanded(new Set()); setError(''); }, [itemId, subtype]);
  const reorder=useDefinitionReorder({scope:JSON.stringify([itemId,subtype]),rows:entries,enabled:editable&&!editing,group:advancementOrderGroup,onChange:advancements=>{
    const current=latest.current;
    if(mounted.current&&activeRef.current&&current.itemId===itemId&&current.subtype===subtype&&current.unlocked)current.onChange?.({advancements});
  }});
  const sections = advancementSections(entries);
  const actionWidth = editable ? calculateRowActionWidthRems(3) : 0;
  const rootFont = typeof document === 'undefined' ? 16 : parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const columns = visibleItemColumns(COLUMNS, width, rootFont, actionWidth);
  const edit = (entry?: TidyItemAdvancement, level = 1) => {
    const current = latest.current;
    if (!mounted.current || !activeRef.current || current.itemId !== itemId || current.subtype !== subtype || !current.unlocked || !current.onChange || (!entry && !advancementTypeChoices(current.subtype).length)) return;
    if (entry && (current.entries.filter(row => row.id === entry.id).length !== 1 || !current.entries.some(row => row.id === entry.id && JSON.stringify(row) === JSON.stringify(entry)))) {
      setError('A progressão mudou. Abra novamente.'); return;
    }
    setError(''); setEditing(entry ? { itemId, subtype, entry } : { itemId, subtype, level });
  };
  const mutate = async (entry: TidyItemAdvancement, operation: 'duplicate' | 'delete') => {
    if (!mounted.current || !activeRef.current || latest.current.itemId !== itemId || latest.current.subtype !== subtype || !latest.current.unlocked || !latest.current.onChange) return;
    if (operation === 'delete' && !(await confirmAction({ title: 'Remover esta progressão?', action: 'Remover', danger: true }))) return;
    const current = latest.current;
    if (!mounted.current || !activeRef.current || current.itemId !== itemId || current.subtype !== subtype || !current.onChange) return;
    const next = changeAdvancement(current.entries, entry, operation, current.unlocked, operation === 'duplicate' ? crypto.randomUUID() : undefined);
    if (!next) { setError('A progressão mudou. Abra novamente.'); return; }
    setError(''); setEditing(previous => previous?.entry?.id === entry.id ? null : previous);
    current.onChange?.({ advancements: next });
  };
  const editor = editable && editing && editing.itemId === itemId && editing.subtype === subtype && <AdvancementEditor key={JSON.stringify([itemId, subtype, editing.entry?.id ?? 'new:' + editing.level])} entry={editing.entry}
    subtype={subtype} hitDie={hitDie} initialLevel={editing.level ?? 1} onSave={next => {
      const current = latest.current;
      if (!mounted.current || !activeRef.current || current.itemId !== editing.itemId || current.subtype !== editing.subtype || !current.onChange) return false;
      const advancements = saveAdvancement(current.entries, editing.entry, next, current.subtype, current.unlocked);
      if (!advancements) return false;
      current.onChange({ advancements }); setEditing(null); return true;
    }} onCancel={() => setEditing(null)} />;
  return <ReorderList {...reorder.list}><div ref={ref} className="tidy-table-container" data-tidy-sheet-part="advancement-tables">
    {error && <p role="alert">{error}</p>}
    {canCreate && !sections.length && <button type="button" className="button button-primary" onClick={() => edit()}><i className="fas fa-plus" aria-hidden="true" /> Criar progressão</button>}
    {!canCreate && !sections.length && <div className="empty-state-container">Nenhuma etapa de progressão listada.</div>}
    {editing && !editing.entry && !sections.some(section => section.level === editing.level) && editor}
    {sections.map(section => <section className="tidy-table" key={section.key} data-tidy-section-key={section.key}>
      <header className="tidy-table-header-row theme-dark" data-tidy-sheet-part="table-header-row">
        <div className="tidy-table-header-cell header-label-cell primary"><h3>{section.label}</h3></div>
        {columns.map(column => <div key={column.key} className="tidy-table-header-cell" data-tidy-column-key={column.key} style={widthStyle(column.widthRems)}>{column.label}</div>)}
        {editable && <div className="tidy-table-header-cell header-cell-actions" data-tidy-column-key="row-actions" style={widthStyle(actionWidth)}>
          {canCreate && <button type="button" className="tidy-table-button button button-borderless button-icon-only" title="Criar progressão" aria-label={'Criar progressão: ' + section.label} onClick={() => edit(undefined, section.level ?? 1)}><i className="fas fa-plus" aria-hidden="true" /></button>}
        </div>}
      </header>
      <div className="item-table-body">
      {editing && !editing.entry && section.level === editing.level && editor}
      {section.rows.map(entry => {
        const value = advancementValueLabel(entry);
        const summary = entry.type === 'HitPoints' ? hitDieLabels(hitDie) : advancementConfigurationLabels(entry.configuration);
        const hasDetails = value !== undefined || summary.length > 0;
        const open = expanded.has(entry.id);
        const items: ContextMenuItem[] = editable ? [
          { id: 'edit', label: 'Editar progressão', icon: 'fas fa-pen-to-square', onSelect: () => edit(entry) },
          { id: 'duplicate', label: 'Duplicar progressão', icon: 'fas fa-copy', onSelect: () => mutate(entry, 'duplicate') },
          ...reorder.menu(entry.id),
          { id: 'delete', label: 'Remover progressão', icon: 'fas fa-trash', group: 'danger', danger: true, onSelect: () => mutate(entry, 'delete') },
        ] : [];
        const menu = (event: Parameters<typeof openMenu>[0]) => { if (editable && activeRef.current) openMenu(event, items, theme); };
        return <div className="tidy-table-row-container activity" data-id={entry.id} key={entry.id}>
          <ReorderRow className={'tidy-table-row tidy-table-row-v2 advancement-item' + (open ? ' expanded' : '')} data-tidy-table-row="" data-tidy-sheet-part="advancement-table-row" {...reorder.handlers(entry.id,entry.title)} onContextMenu={useContextMenu?menu:undefined} onKeyDown={event=>{
            if(useContextMenu&&(event.key==='ContextMenu'||(event.shiftKey&&event.key==='F10'))){rowMenuKeyboard(event,menu);return;}
            reorder.keyboard(event,entry.id);
          }}>
            <div className="highlight" />
            <button type="button" className="tidy-table-row-use-button" disabled={!editable} aria-label={'Editar ' + entry.title} onClick={() => edit(entry)}>
              <GameIcon name="feature" className="item-image" /><span className="roll-prompt"><i className="fas fa-pen-to-square" aria-hidden="true" /></span>
            </button>
            <div className="tidy-table-cell primary item-label text-cell">
              {hasDetails ? <button type="button" className="item-name" aria-expanded={open} onClick={() => toggleSummary(entry.id)}>
                <span className="cell-text"><span className="cell-name">{entry.title}</span><span className="advancement-cell-context">{advancementTypeLabel(entry.type)}{entry.summary && <> · {entry.summary}</>}</span></span>
                <span className={'row-detail-expand-indicator ' + (open ? 'expanded' : 'collapsed')}><i className="fas fa-angle-right expand-indicator" aria-hidden="true"/></span>
              </button> : <div className="item-name"><div className="cell-text">
                <div className="cell-name">{entry.title}</div>
                <div className="advancement-cell-context">{advancementTypeLabel(entry.type)}{entry.summary && <> · {entry.summary}</>}</div>
              </div></div>}
            </div>
            {columns.map(column => <div key={column.key} className="tidy-table-cell" data-tidy-column-key={column.key} style={widthStyle(column.widthRems)}>
              {value === undefined ? <span className="color-text-disabled">—</span> : <span className="truncate" title={value}>{value}</span>}
            </div>)}
            {editable && <div className="tidy-table-cell tidy-table-actions" data-tidy-column-key="row-actions" style={widthStyle(actionWidth)}>
              <button type="button" className="tidy-table-button button button-borderless button-icon-only" aria-label={'Editar ' + entry.title} onClick={() => edit(entry)}><i className="fas fa-pen-to-square" aria-hidden="true" /></button>
              <button type="button" className="tidy-table-button button button-borderless button-icon-only" aria-label={'Remover ' + entry.title} onClick={() => mutate(entry, 'delete')}><i className="fas fa-trash" aria-hidden="true" /></button>
              {useContextMenu ? <TidyMenuButton className="tidy-table-button button button-borderless button-icon-only" aria-label={'Opções de ' + entry.title} onClick={menu}><i className="fas fa-ellipsis-vertical" aria-hidden="true" /></TidyMenuButton> :
                <button type="button" className="tidy-table-button button button-borderless button-icon-only" aria-label={'Duplicar ' + entry.title} onClick={() => mutate(entry, 'duplicate')}><i className="fas fa-copy" aria-hidden="true" /></button>}
            </div>}
          </ReorderRow>
          {open && hasDetails && <div className="editor-rendered-content" data-tidy-sheet-part="advancement-configuration">
            {value !== undefined && <p>Valor informado pelo Host: {value}</p>}
            {summary.map((label, i) => <p key={i}>{label}</p>)}
          </div>}
          {editing?.entry?.id === entry.id && editor}
        </div>;
      })}</div>
    </section>)}
  </div></ReorderList>;
}
