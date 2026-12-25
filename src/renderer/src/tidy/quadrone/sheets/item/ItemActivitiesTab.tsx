import { confirmAction } from '../../../../store/confirm';
import { ReorderList, ReorderRow } from '../../features/list-reorder';
import { useDefinitionReorder } from './use-definition-reorder';
import { activityOrderGroup } from './definition-order';
import { rowMenuKeyboard } from '../../context-menu/secondary-row-menu';
import { useTabPanelAttributes, useTabPanelActive } from '../../components/TidyPersistentTab';
import { useEffect, useRef, useState, type ReactNode, type CSSProperties } from 'react';
import { ActivityEditor } from './DefinitionEditors';
import { activityIcon, activityEffectRows } from './activity-table-presentation';
import { changeActivity, saveActivity } from './activity-management';
import { useResizeWidth } from '../../components/QuadronePrimitives';
import { visibleItemColumns, type ItemColumn } from '../../components/TidyItemTable';
import { GameIcon } from '../../components/GameIcon';
import { useTidyContextMenu } from '../../context-menu/FloatingContextMenu';
import { TidyMenuButton } from '../../context-menu/TidyMenuButton';
import { buildActivityContextMenu } from '../../context-menu/builders';
import { useTidySettings } from '../../settings/store';
import { calculateRowActionWidthRems } from '../../features/row-actions';
import { activityTypeLabel } from './definition-editing';
import { activityUsesLabel } from './activity-uses';
import { activityConfigurationLabels } from './activity-configuration';
import { activityRiderReferenced } from './effect-dependencies';
import { resolveForwardTarget, hasForwardReferences } from './activity-forward-links';
import type { TidyItemActivity, TidyItemSheetData, TidyItemEffect } from '../../host-api';
import type { TidyTheme } from '../../types';

// Upstream activity column registry: uses/time/formulas, 5rem each,
// descending priority 500/400/300, 10rem minimum primary width.
const COLUMNS: readonly ItemColumn[] = [
  { key: 'uses', label: 'Usos', widthRems: 5, priority: 500 },
  { key: 'time', label: 'Tempo', widthRems: 5, priority: 400 },
  { key: 'formulas', label: 'Fórmula', widthRems: 5, priority: 300 },
];
const widthStyle = (width: number): CSSProperties => ({ '--tidy-table-column-width': width + 'rem' } as CSSProperties);

interface Props {
  itemId: string;
  compactSpell?: boolean;
  entries: readonly TidyItemActivity[];
  effects?: readonly TidyItemEffect[];
  unlocked: boolean;
  theme: TidyTheme;
  onChange?: ((patch: Partial<TidyItemSheetData>) => void) | undefined;
  onUseActivity?: ((id: string) => void) | undefined;
  renderActivityControls?: ((activity: TidyItemActivity) => ReactNode) | undefined;
}

/** Quadrone ItemActivitiesTab / TidyActivityTableRow. The host supplies
 * executable controls and display strings, not Foundry Activity documents. */
export function ItemActivitiesTab(props: Props) {
  const panel = useTabPanelAttributes('activities');
  const { itemId, entries, effects = [], unlocked, theme, onChange, onUseActivity, renderActivityControls, compactSpell=false } = props;
  const panelActive = useTabPanelActive();
  const activeRef = useRef(panelActive);
  activeRef.current = panelActive;
  const editable = unlocked && onChange !== undefined && panelActive;
  const { openMenu, closeMenu } = useTidyContextMenu();
  const { useContextMenu } = useTidySettings();
  const ref = useRef<HTMLDivElement>(null);
  const width = useResizeWidth(ref);
  const [editing, setEditing] = useState<{ itemId: string; entry?: TidyItemActivity } | null>(null);
  const [activeSelection, setActiveSelection] = useState<{ itemId: string; id: string } | undefined>();
  const active = activeSelection?.itemId === itemId ? activeSelection.id : undefined;
  const [error, setError] = useState('');
  const [spellTableOpen,setSpellTableOpen]=useState(true);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const toggleSummary = (id: string) => setExpanded(previous => {
    const next = new Set(previous);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  // Context menus keep callbacks from the opening render. Read the latest
  // props before applying any definition mutation or opening a stale editor.
  const latest = useRef(props);
  latest.current = props;
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; closeMenu(); };
  }, [closeMenu]);
  useEffect(() => { if (!editable) setEditing(null); }, [editable]);
  useEffect(() => { if (!panelActive) setActiveSelection(undefined); }, [panelActive]);
  useEffect(() => { setEditing(null); setActiveSelection(undefined); setExpanded(new Set()); setError(''); }, [itemId]);
  const reorder=useDefinitionReorder({scope:itemId,rows:entries,enabled:editable&&!editing&&!active,group:activityOrderGroup,onChange:activities=>{
    const current=latest.current;
    if(mounted.current&&activeRef.current&&current.itemId===itemId&&current.unlocked)current.onChange?.({activities});
  }});
  const actionCount = !panelActive ? 0 : editable ? (entries.some(entry => entry.type !== 'order') ? 3 : 1) : useContextMenu && (entries.some(entry => entry.type !== 'order') || onUseActivity || renderActivityControls) ? 1 : 0;
  const actionWidth = actionCount ? calculateRowActionWidthRems(actionCount) : 0;
  const rootFont = typeof document === 'undefined' ? 16 : parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const columns = visibleItemColumns(COLUMNS, width, rootFont, actionWidth, 10);
  const currentEntry = (entry: TidyItemActivity) => {
    if (latest.current.itemId !== itemId || !entry.id.trim()) return undefined;
    const matches = latest.current.entries.filter(act => act.id === entry.id);
    const current = matches[0];
    return matches.length === 1 && current && JSON.stringify(current) === JSON.stringify(entry) ? current : undefined;
  };
  const edit = (entry?: TidyItemActivity) => {
    if (!mounted.current || !activeRef.current || !latest.current.unlocked || !latest.current.onChange) return;
    if (latest.current.itemId !== itemId || entry?.type === 'order') return;
    if (entry && !currentEntry(entry)) { setError('A atividade mudou. Abra novamente.'); return; }
    setError(''); setActiveSelection(undefined); setEditing(entry ? { itemId, entry } : { itemId });
  };
  const mutate = async (entry: TidyItemActivity, operation: 'duplicate' | 'delete') => {
    if (!mounted.current || !activeRef.current || !latest.current.unlocked || !latest.current.onChange) return;
    if (latest.current.itemId !== itemId || entry.type === 'order') return;
    if (!currentEntry(entry)) { setError('A atividade mudou. Abra novamente.'); return; }
    if (operation === 'delete' && (hasForwardReferences(latest.current.entries, entry.id) || activityRiderReferenced(latest.current.effects ?? [], entry.id))) { setError('Remova os vínculos de encaminhamento ou encantamento antes de excluir a atividade.'); return; }
    if (operation === 'delete' && !(await confirmAction({ title: 'Remover esta atividade?', action: 'Remover', danger: true }))) return;
    const current = latest.current;
    if (!mounted.current || !activeRef.current || current.itemId !== itemId || !current.onChange || !currentEntry(entry)) return;
    const next = changeActivity(current.entries, entry, operation, current.unlocked, operation === 'duplicate' ? crypto.randomUUID() : undefined, current.effects ?? []);
    if (!next) { setError('A atividade mudou. Abra novamente.'); return; }
    setError('');
    if (editing?.entry?.id === entry.id) setEditing(null);
    if (active === entry.id) setActiveSelection(undefined);
    current.onChange?.({ activities: next });
  };
  const editor = editable && editing && editing.itemId === itemId && <ActivityEditor key={JSON.stringify([itemId, editing.entry?.id ?? 'new'])} entries={entries} entry={editing.entry} effects={effects}
    onSave={next => {
      const current = latest.current;
      if (!mounted.current || !activeRef.current || current.itemId !== editing.itemId || !current.onChange) return false;
      const activities = saveActivity(current.entries, editing.entry, next, current.unlocked, current.effects ?? []);
      if (!activities) return false;
      current.onChange({ activities }); setEditing(null); return true;
    }} onCancel={() => setEditing(null)} />;
  const add = <button type="button" className="button button-primary" onClick={() => edit()}><i className="fas fa-plus" aria-hidden="true" /> Criar atividade</button>;
  return <ReorderList {...reorder.list}><div {...panel}>
    <div ref={ref} className="tab-content">
      {error && <p role="alert">{error}</p>}
      {!entries.length ? <>
        {editable ? add : <div className="empty-state-container">Nenhuma atividade configurada neste item.</div>}
        {editor}
      </> : <section className={`tidy-table${compactSpell?" spell-native-activities":""}`} data-tidy-sheet-part="activity-table">
        <header className="tidy-table-header-row theme-dark" data-tidy-sheet-part="table-header-row">
          <div className="tidy-table-header-cell header-label-cell primary"><h3>{compactSpell?<button type="button" className="unbutton spell-activity-heading" aria-expanded={spellTableOpen} onClick={()=>setSpellTableOpen(v=>!v)}><i className={'fas fa-chevron-'+(spellTableOpen?'down':'right')} aria-hidden="true"/> Atividades <span className="table-header-count">{entries.length}</span></button>:<>Atividades</>}</h3></div>
          {(!compactSpell?columns:[]).map(column => <div key={column.key} className="tidy-table-header-cell" data-tidy-column-key={column.key} style={widthStyle(column.widthRems)}>{column.label}</div>)}
          {actionWidth > 0 && <div className="tidy-table-header-cell header-cell-actions" data-tidy-column-key="row-actions" style={widthStyle(actionWidth)}>
            {editable && <button type="button" className="tidy-table-button button button-borderless button-icon-only" title="Criar atividade" aria-label="Criar atividade" onClick={() => edit()}><i className="fas fa-plus" aria-hidden="true" /></button>}
          </div>}
        </header>
        <div className="item-table-body" hidden={compactSpell&&!spellTableOpen}>
          {editing && !editing.entry && editor}
          {entries.map((entry,index) => {
            // Host render callbacks must return React elements, not invoke hooks.
            // A read-only definition can still have executable instance controls.
            const target = resolveForwardTarget(entries, entry);
            const unique = !!entry.id.trim() && entries.filter(candidate => candidate.id === entry.id).length === 1;
            const configurable = unique && entry.type !== 'order';
            const valid = unique && (entry.type !== 'forward' || target !== undefined);
            const hostControls = valid && panelActive ? renderActivityControls?.(entry) : undefined;
            const hasControls = hostControls != null && hostControls !== false;
            const currentUsable = () => mounted.current && activeRef.current && currentEntry(entry) &&
              (entry.type !== 'forward' || resolveForwardTarget(latest.current.entries, entry) !== undefined);
            const use = hasControls ? () => { if (currentUsable() && latest.current.renderActivityControls === renderActivityControls) { setEditing(null); setActiveSelection(previous => previous?.itemId === itemId && previous.id === entry.id ? undefined : { itemId, id: entry.id }); } } :
              valid && !renderActivityControls && onUseActivity ? () => { if (currentUsable() && !latest.current.renderActivityControls) latest.current.onUseActivity?.(entry.id); } : undefined;
            const openTarget = () => {
              if (!mounted.current || !activeRef.current || !currentEntry(entry)) return;
              const current = resolveForwardTarget(latest.current.entries, entry);
              if (!current || !target || current.id !== target.id) { setError('O vínculo mudou. Abra novamente.'); return; }
              const row = Array.from(ref.current?.querySelectorAll<HTMLElement>('[data-activity-id]') ?? []).find(node => node.dataset.activityId === current.id);
              if (!row) return;
              row.scrollIntoView({ block: 'nearest' });
              row.focus();
            };
            const rowEditable = editable && configurable;
            const inspect = () => {
              if (!mounted.current || !activeRef.current || !currentEntry(entry) || entry.type === 'order') return;
              setExpanded(previous => new Set([...previous, entry.id]));
            };
            const referenced = hasForwardReferences(entries, entry.id) || activityRiderReferenced(effects, entry.id);
            const menuItems = [...buildActivityContextMenu({ canEdit: rowEditable, configurable, onUse: use, onInspect: inspect, onEdit: () => edit(entry), onDuplicate: () => mutate(entry, 'duplicate'), ...(referenced ? {} : { onDelete: () => mutate(entry, 'delete') }) }),...reorder.menu(entry.id)];
            const menu = (event: Parameters<typeof openMenu>[0]) => { if (panelActive && activeRef.current && useContextMenu && menuItems.length && currentEntry(entry)) openMenu(event, menuItems, theme); };
            const usage = activityUsesLabel(entry.uses);
            const configurationLabels = activityConfigurationLabels(entry.configuration ? {...entry.configuration, appliedEffects: []} : undefined, effects);
            const linkedEffects = activityEffectRows(entry, effects);
            const hiddenUses = !!usage && (compactSpell || !columns.some(col => col.key === 'uses'));
            const hiddenTime = !!entry.activation && (compactSpell || !columns.some(col => col.key === 'time'));
            const hiddenFormula = !!entry.damage && (compactSpell || !columns.some(col => col.key === 'formulas'));
            const hasDetails = configurable || !!(entry.description || entry.save || configurationLabels.length || linkedEffects.length || hiddenUses || hiddenTime || hiddenFormula || entry.type === 'forward' || referenced);
            const open = hasDetails && expanded.has(entry.id);
            const data: Record<string, string | undefined> = { time: entry.activation, formulas: entry.damage, uses: usage?.text };
            const rowEditing = unique && editing?.entry?.id === entry.id;
            return <div key={unique ? entry.id : entry.id + ':' + index} className="tidy-table-row-container activity" data-item-id={itemId} data-activity-id={entry.id} data-configurable={configurable} tabIndex={-1}>
              <ReorderRow className={'tidy-table-row tidy-table-row-v2' + (open ? ' expanded' : '')} data-tidy-table-row="" data-tidy-sheet-part="activity-table-row" data-context-menu="activities" {...reorder.handlers(entry.id,entry.name)} onContextMenu={menu} onKeyDown={event=>{
                if(useContextMenu&&menuItems.length&&currentEntry(entry)&&(event.key==='ContextMenu'||(event.shiftKey&&event.key==='F10'))){rowMenuKeyboard(event,menu);return;}
                reorder.keyboard(event,entry.id);
              }}>
                <div className="highlight" />
                {compactSpell&&!use?<span className="spell-activity-icon">{entry.type==='heal'?<i className="fas fa-heart" aria-hidden="true"/>:<GameIcon name={activityIcon(entry.type)}/>}</span>:<button type="button" className="tidy-table-row-use-button" aria-label={'Usar ' + entry.name} disabled={!use} onClick={use}
                  aria-expanded={hasControls ? active === entry.id : undefined}>
                  <GameIcon name={activityIcon(entry.type)} className="item-image" />
                  <span className="roll-prompt"><i className="fas fa-dice-d20" aria-hidden="true" /></span>
                </button>}
                <div className="tidy-table-cell primary item-label text-cell">
                  {hasDetails ? <button type="button" className="item-name" aria-expanded={open} onClick={() => toggleSummary(entry.id)}>
                    <span className="cell-text"><span className="cell-name">{entry.name}</span>{!compactSpell&&<span className="cell-context">{activityTypeLabel(entry.type)}</span>}</span>
                    <span className={'row-detail-expand-indicator ' + (open ? 'expanded' : 'collapsed')}><i className="fas fa-angle-right expand-indicator" aria-hidden="true"/></span>
                  </button> : <span className="item-name"><span className="cell-text"><span className="cell-name">{entry.name}</span>{!compactSpell&&<span className="cell-context">{activityTypeLabel(entry.type)}</span>}</span></span>}
                  {!unique && <span className="color-text-disabled" title="Identificador ausente ou duplicado">Identificador indisponível</span>}
                  {entry.type === 'forward' && !valid && <span title="Atividade vinculada indisponível." className="color-text-disabled"><i className="fas fa-unlink" aria-hidden="true"/><span className="sr-only">Atividade vinculada indisponível.</span></span>}
                </div>
                {(!compactSpell?columns:[]).map(column => <div key={column.key} className={'tidy-table-cell' + (column.key === 'uses' ? ' inline-uses' : '')} data-tidy-column-key={column.key} style={widthStyle(column.widthRems)}>
                  <span className={data[column.key] ? 'truncate' : 'color-text-disabled'} title={column.key === 'uses' ? usage?.title : data[column.key]}>{data[column.key] || '—'}</span>
                </div>)}
                {actionWidth > 0 && <div className="tidy-table-cell tidy-table-actions" data-tidy-column-key="row-actions" style={widthStyle(actionWidth)}>
                  {rowEditable && <>
                    <button type="button" className="tidy-table-button button button-borderless button-icon-only" aria-label={'Editar ' + entry.name} title="Editar atividade" onClick={() => edit(entry)}><i className="fas fa-pen-to-square" aria-hidden="true" /></button>
                    <button type="button" className="tidy-table-button button button-borderless button-icon-only" aria-label={'Remover ' + entry.name} title={referenced ? 'Remova os vínculos antes de excluir' : 'Remover atividade'} disabled={referenced} onClick={() => mutate(entry, 'delete')}><i className="fas fa-trash" aria-hidden="true" /></button>
                    {!useContextMenu && <button type="button" className="tidy-table-button button button-borderless button-icon-only" aria-label={'Duplicar ' + entry.name} title="Duplicar atividade" onClick={() => mutate(entry, 'duplicate')}><i className="fas fa-copy" aria-hidden="true" /></button>}
                  </>}
                  {useContextMenu && <TidyMenuButton className="tidy-table-button button button-borderless button-icon-only" aria-label={'Opções de ' + entry.name} disabled={!menuItems.length} onClick={menu}><i className="fas fa-ellipsis-vertical" aria-hidden="true" /></TidyMenuButton>}
                </div>}
              </ReorderRow>
              {/* Preserve supplied information even when the matching column is hidden. */}
              {open && <div className="editor-rendered-content" data-tidy-sheet-part="activity-details">
                <div className="inline-wrapped-elements">
                  {configurable && <span className="tag">{activityTypeLabel(entry.type)}</span>}
                  {hiddenUses && usage && <span className="tag" title={usage.title}>Usos: {usage.text}</span>}
                  {hiddenTime && <span className="tag">Tempo: {entry.activation}</span>}
                  {hiddenFormula && <span className="tag">Fórmula: {entry.damage}</span>}
                  {entry.save && <span className="tag">Salvaguarda: {entry.save}</span>}
                </div>
                {entry.description && <p className="user-select-text">{entry.description}</p>}
                {configurationLabels.length > 0 && <div data-tidy-sheet-part="activity-configuration"><span className="color-text-lighter">Configuração declarada (Host valida)</span>{configurationLabels.map((label, index) => <p key={index}>{label}</p>)}</div>}
                {linkedEffects.length > 0 && <div className="flexcol" data-tidy-sheet-part="activity-linked-effects">
                  <strong>Efeitos declarados</strong>
                  {linkedEffects.map(effect => <div key={effect.key} className="flexrow">
                    <span className="inline-activity-arrow"><i className="fa-solid fa-turn-up fa-fw fa-rotate-90 color-text-disabled" aria-hidden="true"/></span>
                    <span className="break-word">{effect.name}{effect.unavailable ? ' (indisponível)' : effect.disabled ? ' (desativado)' : ''}{effect.levels === undefined ? '' : ' · Nível: ' + effect.levels}</span>
                  </div>)}
                </div>}
                {entry.type === 'forward' && <div data-tidy-sheet-part="activity-forward-link">
                  {target ? <button type="button" className="button button-borderless" onClick={openTarget}>Abrir atividade vinculada: {target.name}</button> : <span className="color-text-disabled">Atividade vinculada indisponível.</span>}
                </div>}
                {referenced && <p className="color-text-lighter">Referenciada por outra definição deste item.</p>}
              </div>}
              {rowEditing && editor}
              {active === entry.id && hasControls && <div className="tidy5e-embedded-panel" data-tidy-sheet-part="activity-use">
                <button type="button" className="button button-borderless button-icon-only" aria-label={'Fechar uso de ' + entry.name} onClick={() => setActiveSelection(undefined)}><i className="fas fa-times" aria-hidden="true" /></button>
                {hostControls}
              </div>}
            </div>;
          })}
        </div>
      </section>}
    </div>
  </div></ReorderList>;
}
