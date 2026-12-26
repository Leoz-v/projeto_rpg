import { effectChangeCondition, effectTargetLabel, effectTypeLabel } from '../../../../components/effect-presentation';
import { confirmAction } from '../../../../store/confirm';
import { rowMenuKeyboard } from '../../context-menu/secondary-row-menu';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useResizeWidth } from '../../components/QuadronePrimitives';
import { GameIcon } from '../../components/GameIcon';
import { visibleItemColumns, type ItemColumn } from '../../components/TidyItemTable';
import { calculateRowActionWidthRems } from '../../features/row-actions';
import { useTabPanelActive } from '../../components/TidyPersistentTab';
import type { TidyItemEffect, TidyItemSheetData } from '../../host-api';
import type { TidyTheme } from '../../types';
import { useTidyContextMenu } from '../../context-menu/FloatingContextMenu';
import { TidyMenuButton } from '../../context-menu/TidyMenuButton';
import { buildEffectContextMenu } from '../../context-menu/builders';
import { useTidySettings } from '../../settings/store';
import { ItemEffectEditor } from './ItemEffectEditor';
import { itemEffectSections, itemEffectRiderRows, itemEffectTags } from './effect-table-presentation';
import { changeEffect, currentEffect, effectActivityLinked, effectReferenced, effectDurationLabel, saveEffect, EFFECT_KINDS } from './effect-configuration';

// Upstream duration column is 6rem; source documents are not projected by the host.
const COLUMNS: readonly ItemColumn[] = [{ key: 'duration', label: 'Duração', widthRems: 6, priority: 500 }];
const widthStyle = (width: number): CSSProperties => ({ '--tidy-table-column-width': width + 'rem' } as CSSProperties);

interface Props { item: TidyItemSheetData; unlocked: boolean; theme: TidyTheme; onChange?: ((patch: Partial<TidyItemSheetData>) => void) | undefined }
export function ItemEffectsTab(props: Props) {
  const { item, unlocked, theme, onChange } = props;
  const panelActive = useTabPanelActive();
  const editable = unlocked && onChange !== undefined && panelActive;
  const activeRef = useRef(panelActive);
  activeRef.current = panelActive;
  const ref = useRef<HTMLDivElement>(null);
  const width = useResizeWidth(ref);
  const entries = item.effects ?? [];
  const sections = itemEffectSections(entries);
  const latest = useRef(props);
  latest.current = props;
  const mounted = useRef(true);
  const { openMenu, closeMenu } = useTidyContextMenu();
  const { useContextMenu } = useTidySettings();
  const actionCount = editable ? entries.reduce((max, entry) => Math.max(max,
    useContextMenu ? 2 : 2 + Number(!effectActivityLinked(item, entry.id)) + Number(!effectReferenced(item, entry.id))), 1) : panelActive && useContextMenu && entries.length ? 1 : 0;
  const actionWidth = actionCount ? calculateRowActionWidthRems(actionCount) : 0;
  const rootFont = typeof document === 'undefined' ? 16 : parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const columns = visibleItemColumns(COLUMNS, width, rootFont, actionWidth, 10);
  const [editing, setEditing] = useState<{ itemId: string; entry?: TidyItemEffect } | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; closeMenu(); }; }, [closeMenu]);
  useEffect(() => { if (!editable) setEditing(null); }, [editable]);
  useEffect(() => { setEditing(previous => previous?.itemId === item.id ? previous : null); setExpanded(null); }, [item.id]);
  const edit = (entry?: TidyItemEffect) => {
    const current = latest.current;
    if (!mounted.current || !activeRef.current || !current.unlocked || !current.onChange) return;
    if (entry && !currentEffect(current.item, entry)) { setError('O efeito mudou. Abra novamente.'); return; }
    if (current.item.id !== item.id) return;
    setError(''); setExpanded(null); setEditing(entry ? { itemId: item.id, entry } : { itemId: item.id });
  };
  const mutate = async (entry: TidyItemEffect, action: 'toggle' | 'delete' | 'duplicate') => {
    if (!mounted.current || !activeRef.current || !latest.current.unlocked || !latest.current.onChange) return;
    if (latest.current.item.id !== item.id) return;
    if (!currentEffect(latest.current.item, entry) ||
      (action === 'delete' && effectReferenced(latest.current.item, entry.id)) ||
      (action === 'toggle' && effectActivityLinked(latest.current.item, entry.id))) {
      setError('O efeito mudou ou está vinculado. Revise os vínculos.'); return;
    }
    if (action === 'delete' && !(await confirmAction({ title: 'Remover este efeito?', action: 'Remover', danger: true }))) return;
    const current = latest.current;
    if (!mounted.current || !activeRef.current || current.item.id !== item.id || !current.onChange) return;
    const next = changeEffect(current.item, entry, action, current.unlocked, action === 'duplicate' ? crypto.randomUUID() : undefined);
    if (!next) { setError('O efeito mudou ou está vinculado. Revise os vínculos.'); return; }
    setError(''); setEditing(previous => previous?.entry?.id === entry.id ? null : previous);
    current.onChange?.({ effects: next });
  };
  const editor = editable && editing && editing.itemId === item.id && <ItemEffectEditor key={JSON.stringify([item.id, editing.entry?.id ?? 'new'])} item={item} entry={editing.entry}
    linked={editing.entry !== undefined && effectActivityLinked(item, editing.entry.id)} onCancel={() => setEditing(null)}
    onSave={next => {
      const current = latest.current;
      if (!mounted.current || !activeRef.current || !current.onChange || current.item.id !== editing.itemId) return false;
      const effects = saveEffect(current.item, editing.entry, next, current.unlocked);
      if (!effects) return false;
      current.onChange({ effects }); setEditing(null); return true;
    }} />;
  return <div ref={ref} className="tidy-table-container" data-tidy-sheet-part="item-effect-tables">
    {error && <p role="alert">{error}</p>}
    {sections.map(section => <section className="tidy-table" key={section.key} data-tidy-section-key={section.key}>
      <header className={'tidy-table-header-row theme-dark' + (!section.rows.length ? ' diminished' : '')} data-tidy-sheet-part="table-header-row">
        <div className="tidy-table-header-cell header-label-cell primary"><h3>{section.label}</h3><span className="table-header-count">{section.rows.length}</span></div>
        {columns.map(column => <div key={column.key} className="tidy-table-header-cell" data-tidy-column-key={column.key} style={widthStyle(column.widthRems)}>{column.label}</div>)}
        {actionWidth > 0 && <div className="tidy-table-header-cell header-cell-actions" data-tidy-column-key="row-actions" style={widthStyle(actionWidth)}>{editable && <button type="button" className="tidy-table-button button button-borderless button-icon-only" aria-label="Criar efeito" onClick={() => edit()} disabled={section.key !== 'base'} hidden={section.key !== 'base'}><i className="fas fa-plus" aria-hidden="true" /></button>}</div>}
      </header>
      <div className="item-table-body">
        {!entries.length && <div className="empty-state-container">{item.subtype === 'spell' ? 'Nenhum efeito estruturado nesta magia.' : 'Nenhum efeito associado a este item.'}</div>}
        {section.key === 'base' && editing && !editing.entry && editor}
        {section.rows.map((entry,index) => {
          const unique = !!currentEffect(item,entry);
          const rowEditable = editable && unique;
          const linked = effectActivityLinked(item, entry.id), referenced = effectReferenced(item, entry.id);
          const config = entry.configuration, duration = entry.durationText ?? effectDurationLabel(config), open = unique && expanded === entry.id;
          const riders = open ? itemEffectRiderRows(item, entry) : [];
          const tags = open ? itemEffectTags(entry) : [];
          const inspect = () => {
            if (!mounted.current || !activeRef.current || latest.current.item.id !== item.id || !currentEffect(latest.current.item,entry)) return;
            setExpanded(entry.id);
          };
          const actions = unique ? buildEffectContextMenu({
            canEdit: rowEditable, disabled:entry.disabled, onInspect:inspect,
            onEdit:()=>edit(entry), onDuplicate:()=>mutate(entry,'duplicate'),
            onToggle:linked?undefined:()=>mutate(entry,'toggle'),
            onDelete:referenced?undefined:()=>mutate(entry,'delete'),
          }) : [];
          const menu = (event: Parameters<typeof openMenu>[0]) => {
            if (useContextMenu && mounted.current && activeRef.current && latest.current.item.id===item.id && currentEffect(latest.current.item,entry) && actions.length) openMenu(event,actions,theme);
          };
          return <div key={unique ? entry.id : entry.id+':'+index} className="tidy-table-row-container" data-effect-id={entry.id} data-parent-id={item.id}>
            <div className={'tidy-table-row tidy-table-row-v2' + (open ? ' expanded' : '')} data-tidy-table-row="" data-tidy-sheet-part="effect-table-row" data-context-menu="effects" onContextMenu={menu} onKeyDown={event=>{if(useContextMenu&&actions.length)rowMenuKeyboard(event,menu);}}>
              <div className="highlight" />
              <span className="tidy-table-row-use-button disabled effect-row-icon"><GameIcon name={entry.iconName ?? "enchantment"} className={entry.disabled ? "color-text-lightest" : "color-text-gold"}/></span>
              <div className="tidy-table-cell primary item-label text-cell"><button type="button" className="item-name" aria-expanded={open} disabled={!unique} onClick={() => setExpanded(open ? null : entry.id)}>
                <span className="cell-text"><span className="cell-name">{entry.name}</span>{entry.sourceText && <span className="font-default-small color-text-lighter truncate" title={entry.sourceText}>{entry.sourceText}</span>}</span>
                <span className={'row-detail-expand-indicator ' + (open ? 'expanded' : 'collapsed')}><i className="fas fa-angle-right expand-indicator" /></span>
              </button></div>
              {!unique && <span className="pill pill-small color-text-disabled">Identificador indisponível</span>}
              {entry.disabled && <span className="pill pill-small">Desativado</span>}
              {linked && <span className="pill pill-small">Atividade</span>}
              {columns.map(column => <div key={column.key} className="tidy-table-cell" data-tidy-column-key={column.key} style={widthStyle(column.widthRems)}>
                <span className={duration ? 'truncate' : 'color-text-disabled'} title={duration ? 'Duração declarada: ' + duration : 'Duração não informada'}>{duration ?? '—'}</span>
              </div>)}
              {actionWidth > 0 && <div className="tidy-table-cell tidy-table-actions" data-tidy-column-key="row-actions" style={widthStyle(actionWidth)}>
                {rowEditable && <button type="button" className="tidy-table-button button button-borderless button-icon-only" aria-label={'Editar ' + entry.name} onClick={() => edit(entry)}><i className="fas fa-pen-to-square" /></button>}
                {useContextMenu ? <TidyMenuButton className="tidy-table-button button button-borderless button-icon-only" aria-label={'Opções de ' + entry.name} disabled={!actions.length} onClick={menu}><i className="fas fa-ellipsis-vertical" /></TidyMenuButton> : rowEditable ? <>
                  <button type="button" className="tidy-table-button button button-borderless button-icon-only" aria-label={'Duplicar ' + entry.name} onClick={() => mutate(entry, 'duplicate')}><i className="fas fa-copy" /></button>
                  {!linked && <button type="button" className="tidy-table-button button button-borderless button-icon-only" aria-label={(entry.disabled ? 'Ativar ' : 'Desativar ') + entry.name} onClick={() => mutate(entry, 'toggle')}><i className={entry.disabled?'fas fa-check':'fas fa-times'} /></button>}
                  {!referenced && <button type="button" className="tidy-table-button button button-borderless button-icon-only" aria-label={'Remover ' + entry.name} onClick={() => mutate(entry, 'delete')}><i className="fas fa-trash" /></button>}
                </> : null}
              </div>}
            </div>
            {open && <div className="editor-rendered-content" data-tidy-sheet-part="effect-summary">
              {entry.summary && <p style={{ whiteSpace: 'pre-line' }}>{entry.summary}</p>}
              {!config && duration && <p>Duração: {duration}</p>}
              {config && <>
                <p>Tipo: {EFFECT_KINDS[config.kind] ?? config.kind}</p>
                {config.description && <p className="user-select-text">{config.description}</p>}
                {duration && <p>Duração declarada: {duration}</p>}
                {config.statuses?.length ? <p>Estados: {config.statuses.join(', ')}</p> : null}
                {config.condition && <p>Condição: {config.condition.type}{config.condition.level === undefined ? '' : ' · nível ' + config.condition.level}</p>}
                {config.changes.length > 0 && <table className="effect-summary-changes-table">
                  <colgroup><col style={{width:'50%'}}/><col style={{width:'20%'}}/><col style={{width:'30%'}}/></colgroup>
                  <thead><tr><th scope="col">Atributo</th><th scope="col">Tipo</th><th scope="col">Valor</th></tr></thead>
                  <tbody>{config.changes.map((row,index) => <tr key={row.id+':'+index}>
                    <td className="break-word"><span className="effect-label flexcol"><span className="effect-change-name font-label-small color-text-gold-emphasis">{effectTargetLabel(row.key)}</span></span></td>
                    <td><span className="effect-change-mode-label font-label-medium">{effectTypeLabel(row.type)}</span></td>
                    <td className="break-word">{row.value === 'true' ? 'Sim' : row.value === 'false' ? 'Não' : row.value}
                      {row.priority !== undefined && <div className="font-default-small">Prioridade: {row.priority}</div>}
                      {row.replacement && <div className="font-default-small">Substituição: {row.replacement}</div>}
                      {row.conditions && <div className="font-default-small">Condições: {effectChangeCondition(row.conditions)}</div>}
                    </td>
                  </tr>)}</tbody>
                </table>}
                {riders.length > 0 && <div className="flexcol" data-tidy-sheet-part="enchantment-riders">
                  <strong>Referências vinculadas</strong>
                  {riders.map(rider => <div key={rider.key} className="flexrow">
                    <span className="inline-activity-arrow"><i className="fa-solid fa-turn-up fa-fw fa-rotate-90 color-text-disabled" aria-hidden="true"/></span>
                    <span className="break-word">{rider.kind === 'activities' ? 'Atividade' : rider.kind === 'effects' ? 'Efeito' : 'Item'}: {rider.name}{rider.unavailable ? ' (indisponível)' : ''}</span>
                  </div>)}
                </div>}
              </>}
              {tags.length > 0 && <div className="inline-wrapped-elements" data-tidy-sheet-part="item-property-list">{tags.map(tag => <span key={tag} className="tag">{tag}</span>)}</div>}
              {referenced && <p className="color-text-lighter">Referenciado por outra definição deste item.</p>}
            </div>}
            {unique && editing?.entry?.id === entry.id && editor}
          </div>;
        })}
      </div>
    </section>)}
  </div>;
}
