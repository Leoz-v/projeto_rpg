import { confirmAction } from '../store/confirm';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type MouseEvent } from 'react';
import { TidyMenuButton, useTidyContextMenu, useTidySetting } from '../tidy';
import { buildActorEffectMenu, canRunEffectAction } from './actor-effect-menu';
import { ActorEffectSummary } from './ActorEffectSummary';
import { ActiveEffectIcon } from './active-effects-icons';
import type { GroupedActiveEffects, VisualEffectEntry } from './active-effects-model';
import { actorEffectSections, effectFavoriteId, visibleEffectColumns, EFFECT_COLUMNS, defaultEffectPreferences, parseEffectPreferences, isUniqueEffect, type EffectSectionKey, type EffectSectionPreference } from './actor-effect-presentation';

/** Native table presentation of the existing host effect projection.
 * No local effect toggles, attribute writes or speculative expiry. */
export function ActorEffectsPanel({ groups, canEdit, favorites, toggleFavorite, preferenceKey, renderCreate, renderEdit, canOpenSource, renderSource, unlocked = false, characterLayout = false }: {
  groups: GroupedActiveEffects; canEdit: boolean; favorites?: ReadonlySet<string>; toggleFavorite?: (id: string) => void; preferenceKey: string;
  unlocked?: boolean;
  characterLayout?: boolean;
  renderCreate?: (onClose: () => void) => ReactNode;
  renderEdit?: (adjustmentId: string, onClose: () => void) => ReactNode;
  canOpenSource?: (row: VisualEffectEntry) => boolean;
  renderSource?: (row: VisualEffectEntry, onClose: () => void) => ReactNode;
}) {
  const tableRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [preferences, setPreferences] = useState(() => {
    try { return parseEffectPreferences(localStorage.getItem(preferenceKey)); }
    catch { return defaultEffectPreferences(); }
  });
  useEffect(() => {
    try { localStorage.setItem(preferenceKey, JSON.stringify(preferences)); }
    catch { /* Storage is optional. */ }
  }, [preferenceKey, preferences]);
  const setSectionPreference = (key: EffectSectionKey, update: (previous: EffectSectionPreference) => EffectSectionPreference) => {
    setPreferences(previous => ({ ...previous, [key]: update(previous[key]) }));
  };
  const [menusEnabled] = useTidySetting('useContextMenu');
  const { openMenu, closeMenu } = useTidyContextMenu();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<{ rowId: string; adjustmentId: string } | null>(null);
  const editAvailable = !!editing && !!renderEdit && canEdit && unlocked && isUniqueEffect(groups, editing.rowId)
    && [...groups.passive, ...(groups.inactive ?? [])].some(row => row.id === editing.rowId && row.editableAdjustmentId === editing.adjustmentId);
  if (editing && !editAvailable) setEditing(null);
  const [configure, setConfigure] = useState(false);
  const [sourceRow, setSourceRow] = useState<{ id: string; instanceId: string } | null>(null);
  const selectedSource = sourceRow && isUniqueEffect(groups, sourceRow.id)
    ? [...groups.temporary, ...groups.passive].find(row => row.id === sourceRow.id && row.sourceInstanceId === sourceRow.instanceId)
    : undefined;
  const sourceAvailable = !!selectedSource && !!canOpenSource?.(selectedSource) && !!renderSource;
  if (sourceRow && !sourceAvailable) setSourceRow(null);
  if (creating && (!renderCreate || !canEdit || !unlocked)) setCreating(false);
  if (characterLayout && configure && (!canEdit || !unlocked)) setConfigure(false);
  useEffect(() => {
    const node = tableRef.current;
    if (!node) return;
    const update = () => { setWidth(node.clientWidth); };
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => { observer.disconnect(); };
  }, []);
  const rootFont = typeof document === 'undefined' ? 16 : parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const hasFavorite = favorites !== undefined && toggleFavorite !== undefined;
  const hasToggle = characterLayout && canEdit && unlocked && [...groups.passive, ...(groups.inactive ?? [])].some(row => row.toggleAction);
  const actionWidth = (menusEnabled ? 1.5 : 0) + (canEdit ? 1.5 : 0) + (hasFavorite && (!characterLayout || !menusEnabled) ? 1.5 : 0) + (!menusEnabled && canEdit && unlocked ? 1.5 : 0) + (hasToggle ? 1.5 : 0) + (!menusEnabled && renderEdit && hasToggle ? 1.5 : 0);
  const widthStyle = (rems: number) => ({ '--tidy-table-column-width': String(rems) + 'rem' }) as CSSProperties;
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const toggleExpanded = (id: string) => {
    setExpanded(previous => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);
  const latest = useRef({ groups, canEdit, unlocked, toggleFavorite, canOpenSource, preferences });
  useLayoutEffect(() => {
    latest.current = { groups, canEdit, unlocked, toggleFavorite, canOpenSource, preferences };
  }, [groups, canEdit, unlocked, toggleFavorite, canOpenSource, preferences]);
  const resolveCurrent = (expected: VisualEffectEntry): VisualEffectEntry | undefined => {
    const root = tableRef.current;
    if (!root?.isConnected || root.closest('[hidden], [inert]') || root.getClientRects().length === 0) return undefined;
    const state = latest.current;
    if (!isUniqueEffect(state.groups, expected.id)) return undefined;
    const section = actorEffectSections(state.groups, characterLayout).find(section => section.rows.some(row => row.id === expected.id));
    if (!section || state.preferences[section.key].hidden || state.preferences[section.key].collapsed) return undefined;
    return section.rows.find(row => row.id === expected.id);
  };
  const favorite = (row: VisualEffectEntry) => {
    const current = resolveCurrent(row);
    if (current && JSON.stringify(current) === JSON.stringify(row)) latest.current.toggleFavorite?.(effectFavoriteId(current));
  };
  const openSource = (row: VisualEffectEntry) => {
    const current = resolveCurrent(row);
    if (current?.sourceInstanceId && current.sourceInstanceId === row.sourceInstanceId && latest.current.canOpenSource?.(current)) {
      setSourceRow({ id: current.id, instanceId: current.sourceInstanceId });
    }
  };
  const openEdit = (expected: VisualEffectEntry) => {
    if (!latest.current.canEdit || !latest.current.unlocked || pending.current) return;
    const current = resolveCurrent(expected);
    if (!current?.editableAdjustmentId || current.editableAdjustmentId !== expected.editableAdjustmentId) return;
    setCreating(false);
    setEditing({ rowId: current.id, adjustmentId: current.editableAdjustmentId });
  };
  const trigger = async (expected: VisualEffectEntry, kind: 'action' | 'duplicateAction' | 'toggleAction' = 'action'): Promise<void> => {
    const action = expected[kind];
    if (pending.current || !action || !canRunEffectAction(action, latest.current.canEdit, latest.current.unlocked)) return;
    const current = resolveCurrent(expected);
    if (!current || JSON.stringify(current) !== JSON.stringify(expected)) { setError('O efeito mudou. Revise o estado atual.'); return; }
    pending.current = true; setBusy(true); setError(null);
    try {
      if (action.confirm && !(await confirmAction({ title: action.confirm, action: action.label }))) return;
      // Confirmation is asynchronous. Recheck the active sheet, row identity
      // and permission after it returns, not just when the menu was opened.
      const confirmed = resolveCurrent(expected);
      if (!confirmed || JSON.stringify(confirmed) !== JSON.stringify(expected) ||
          !canRunEffectAction(confirmed[kind], latest.current.canEdit, latest.current.unlocked)) {
        setError('O efeito mudou ou deixou de estar disponível. Revise o estado atual.'); return;
      }
      const result = await window.vtt.sendIntent(action.intent);
      if (!result.ok) setError(result.error.message);
      else if (result.value.status === 'rejected') setError(result.value.message);
      else if (result.value.status === 'pending_gm') setError('Ação pendente de aprovação do mestre.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { pending.current = false; setBusy(false); }
  };
  const sections = actorEffectSections(groups, characterLayout);
  const displayed = sections.filter(section => !preferences[section.key].hidden);
  return <div ref={tableRef} className={`tidy-table-container${characterLayout ? ' tidy-actor-effects-compact' : ''}`} data-tidy-sheet-part="actor-effect-tables">
    {error && <p className="error" role="alert">{error}</p>}
    {creating && canEdit && unlocked && renderCreate?.(() => { setCreating(false); })}
    {editAvailable && renderEdit(editing.adjustmentId, () => { setEditing(null); })}
    {sourceAvailable && renderSource(selectedSource, () => { setSourceRow(null); })}
    {displayed.map((section, index) => {
      const preference = preferences[section.key];
      const sectionActionWidth = Math.max(actionWidth, characterLayout && groups.passive.some(row => row.rulesReference) && menusEnabled ? 3 : 0, characterLayout ? (configure || renderCreate && canEdit && unlocked ? 3 : 1.5) :
        section.key === 'passive' && renderCreate && canEdit && unlocked ? 2 : 0);
      const columns = visibleEffectColumns(width, rootFont, sectionActionWidth, preference.columns);
      return <section key={section.key} className="tidy-table" data-tidy-section-key={'effects-' + section.key}>
      <header className={'tidy-table-header-row theme-dark' + (section.rows.length || characterLayout ? '' : ' diminished')} data-tidy-sheet-part="table-header-row">
        <div className="tidy-table-header-cell header-label-cell primary">
          <button type="button" className={'button button-borderless expand-button ' + (preference.collapsed ? 'collapsed' : 'expanded')} aria-expanded={!preference.collapsed} aria-label={(preference.collapsed ? 'Expandir ' : 'Recolher ') + section.name}
            onClick={() => { setSectionPreference(section.key, previous => ({ ...previous, collapsed: !previous.collapsed })); closeMenu(); }}>
            <i className="fas fa-angle-right" aria-hidden="true" />
          </button>
          <h3>{section.name}</h3><span className="table-header-count">{section.rows.length}</span>
        </div>
        {columns.map(column => <div key={column.key} className="tidy-table-header-cell" data-tidy-column-key={column.key} style={widthStyle(column.widthRems)}>{column.label}</div>)}
        {sectionActionWidth > 0 && <div className="tidy-table-header-cell header-cell-actions" data-tidy-column-key="row-actions" style={widthStyle(sectionActionWidth)}>
          {characterLayout && canEdit && unlocked && index === 0 && <button type="button" className="tidy-table-button button button-borderless button-icon-only"
            aria-label="Preferências de efeitos" aria-expanded={configure} title="Preferências de efeitos" onClick={() => { setConfigure(value => !value); }}><i className="fas fa-cog" aria-hidden="true" /></button>}
          {section.key === 'passive' && renderCreate && canEdit && unlocked && !creating && !editing && <button type="button" className="tidy-table-button button button-borderless button-icon-only" aria-label="Criar ajuste" title="Criar ajuste" onClick={() => { setCreating(true); closeMenu(); }}><i className="fas fa-plus" aria-hidden="true" /></button>}</div>}
      </header>
      {!preference.collapsed && <div className="item-table-body">
        {!characterLayout && section.rows.length === 0 && <div className="empty-state-container">Nenhum efeito.</div>}
        {section.rows.map(row => {
          const unique = isUniqueEffect(groups, row.id);
          const open = unique && expanded.has(row.id);
          const hasSource = unique && !!renderSource && !!canOpenSource?.(row);
          const canEditRow = unique && !!renderEdit && !!row.editableAdjustmentId && canEdit && unlocked;
          const showMenu = (event: MouseEvent<HTMLElement>) => {
            if (!menusEnabled || !unique) return;
            const items = buildActorEffectMenu({
              row, expanded: open, canEdit, unlocked, busy,
              ...(favorites && toggleFavorite ? { favorite: favorites.has(effectFavoriteId(row)), onFavorite: () => { favorite(row); } } : {}),
              ...(hasSource ? { onSource: () => { openSource(row); } } : {}),
              ...(canEditRow ? { onEdit: () => { openEdit(row); } } : {}),
              onInspect: () => { if (resolveCurrent(row)) toggleExpanded(row.id); },
              onAction: kind => { void trigger(row, kind); },
            });
            const theme = tableRef.current?.closest('.tidy5e-sheet')?.classList.contains('theme-light') ? 'theme-light' : 'theme-dark';
            openMenu(event, items, theme);
          };
          return <div key={row.id} className="tidy-table-row-container" data-effect-id={row.id} onContextMenu={showMenu}>
            <div className={'tidy-table-row tidy-table-row-v2' + (open ? ' expanded' : '') + (row.category === 'inactive' ? ' inactive-effect-row' : '')} data-tidy-table-row="" data-tidy-sheet-part="effect-table-row">
              <div className="highlight" />
              <span className="tidy-table-row-use-button disabled"><ActiveEffectIcon icon={row.icon} color={row.tint} /></span>
              <div className="tidy-table-cell primary item-label text-cell"><button type="button" className="unbutton item-name" aria-expanded={open} disabled={!unique} onClick={() => { toggleExpanded(row.id); }}>
                <span className="cell-text"><span className="cell-name">{row.name}</span></span>
                <span className={'row-detail-expand-indicator ' + (open ? 'expanded' : 'collapsed')}><i className="fas fa-angle-right expand-indicator" aria-hidden="true" /></span>
              </button></div>
              {columns.map(column => { const value = column.key === 'source' ? row.sourceLabel : row.durationLabel; return <div key={column.key} className="tidy-table-cell text-cell" data-tidy-column-key={column.key} style={widthStyle(column.widthRems)}>{column.key === 'source' && hasSource ? <button type="button" className="unbutton truncate" title="Ver item de origem" onClick={() => { openSource(row); }}>{value}</button> : <span className={'truncate' + (value ? '' : ' color-text-disabled')} title={value}>{value ?? '—'}</span>}</div>; })}
              {sectionActionWidth > 0 && <div className="tidy-table-cell tidy-table-actions" style={widthStyle(sectionActionWidth)}>
                {unique && favorites && toggleFavorite && (!characterLayout || !menusEnabled) && <button type="button" className="button button-borderless button-icon-only" aria-pressed={favorites.has(effectFavoriteId(row))} aria-label={(favorites.has(effectFavoriteId(row)) ? 'Remover dos favoritos: ' : 'Fixar nos favoritos: ') + row.name} onClick={() => { favorite(row); }}><i className={(favorites.has(effectFavoriteId(row)) ? 'fas color-text-gold' : 'far color-text-lightest') + ' fa-star'} aria-hidden="true" /></button>}
                {unique && row.action && (!menusEnabled || !row.toggleAction) && canRunEffectAction(row.action, canEdit, unlocked) && <button type="button" className="tidy-table-button button button-borderless button-icon-only" disabled={busy} title={row.action.label} aria-label={row.action.label + ': ' + row.name} onClick={() => { void trigger(row); }}><i className="fas fa-times" aria-hidden="true" /></button>}
                {!menusEnabled && unique && row.duplicateAction && canRunEffectAction(row.duplicateAction, canEdit, unlocked) && <button type="button" className="button button-borderless button-icon-only" disabled={busy} aria-label={row.duplicateAction.label + ': ' + row.name} title={row.duplicateAction.label} onClick={() => { void trigger(row, 'duplicateAction'); }}><i className="fas fa-copy" aria-hidden="true" /></button>}
                {!menusEnabled && canEditRow && <button type="button" className="button button-borderless button-icon-only" disabled={busy} title="Editar ajuste" aria-label={'Editar ajuste: ' + row.name} onClick={() => { openEdit(row); }}><i className="fas fa-edit" aria-hidden="true" /></button>}
                {unique && row.toggleAction && canRunEffectAction(row.toggleAction, canEdit, unlocked) &&
                  <button type="button" role="switch" aria-checked={row.category !== 'inactive'} disabled={busy}
                    className="tidy-table-button button button-borderless button-icon-only"
                    aria-label={row.toggleAction.label + ': ' + row.name} title={row.toggleAction.label}
                    onClick={() => { void trigger(row, 'toggleAction'); }}>
                    <i className={row.category === 'inactive' ? 'fas fa-toggle-off' : 'fas fa-toggle-on'} aria-hidden="true" />
                  </button>}
                {characterLayout && row.rulesReference && <i className="fas fa-lock tidy-effect-rule-lock" title="Regra da ficha (somente leitura)" aria-label="Regra da ficha (somente leitura)" role="img" />}
                {menusEnabled && unique && <TidyMenuButton className="button button-borderless button-icon-only" data-effect-menu-trigger="" aria-label={'Ações: ' + row.name} onClick={showMenu}><i className="fas fa-ellipsis-v" aria-hidden="true" /></TidyMenuButton>}
              </div>}
            </div>
            {open && <ActorEffectSummary row={row}
              showSource={!characterLayout || !columns.some(column => column.key === 'source')}
              showDuration={!characterLayout || !columns.some(column => column.key === 'duration')} {...(hasSource ? { openSource: () => { openSource(row); } } : {})} />}
          </div>;
        })}
      </div>}
    </section>; })}
    {characterLayout && canEdit && unlocked && displayed.length === 0 && <button type="button" className="button button-borderless" onClick={() => { setConfigure(value => !value); }}>Preferências de efeitos</button>}
    {(!characterLayout || (canEdit && unlocked && configure)) && <details className="tidy-table" open={characterLayout || undefined}>
      <summary>Preferências de efeitos</summary>
      {sections.map(section => <fieldset key={section.key}>
        <legend>{section.name}</legend>
        <label><input type="checkbox" checked={!preferences[section.key].hidden} onChange={event => {
          const hidden = !event.currentTarget.checked;
          setSectionPreference(section.key, previous => ({ ...previous, hidden }));
          closeMenu();
        }} /> Exibir seção</label>
        {EFFECT_COLUMNS.map(column => <label key={column.key}><input type="checkbox" checked={preferences[section.key].columns.includes(column.key)} onChange={event => {
          const checked = event.currentTarget.checked;
          setSectionPreference(section.key, previous => ({ ...previous, columns: EFFECT_COLUMNS.filter(c => c.key === column.key ? checked : previous.columns.includes(c.key)).map(c => c.key) }));
        }} /> {column.label}</label>)}
      </fieldset>)}
      <button type="button" className="button" onClick={() => { setPreferences(defaultEffectPreferences()); closeMenu(); }}>Restaurar padrões</button>
    </details>}
  </div>;
}
