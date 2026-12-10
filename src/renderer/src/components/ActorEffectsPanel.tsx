import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ActiveEffectIcon } from './active-effects-icons';
import type { GroupedActiveEffects, VisualEffectEntry } from './active-effects-model';
import { actorEffectSections, effectFavoriteId, visibleEffectColumns, EFFECT_COLUMNS, defaultEffectPreferences, parseEffectPreferences, isUniqueEffect, type EffectSectionKey, type EffectSectionPreference } from './actor-effect-presentation';

/** Native table presentation of the existing host effect projection.
 * No local effect toggles, attribute writes or speculative expiry. */
export function ActorEffectsPanel({ groups, canEdit, favorites, toggleFavorite, preferenceKey, renderCreate, canOpenSource, renderSource }: {
  groups: GroupedActiveEffects; canEdit: boolean; favorites?: ReadonlySet<string>; toggleFavorite?: (id: string) => void; preferenceKey: string;
  renderCreate?: (onClose: () => void) => ReactNode;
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
  const [menu, setMenu] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [sourceRow, setSourceRow] = useState<{ id: string; instanceId: string } | null>(null);
  const selectedSource = sourceRow && isUniqueEffect(groups, sourceRow.id)
    ? [...groups.temporary, ...groups.passive].find(row => row.id === sourceRow.id && row.sourceInstanceId === sourceRow.instanceId)
    : undefined;
  const sourceAvailable = !!selectedSource && !!canOpenSource?.(selectedSource) && !!renderSource;
  useEffect(() => {
    if (!sourceAvailable) setSourceRow(null);
  }, [sourceAvailable]);
  useEffect(() => {
    if (!renderCreate || !canEdit) setCreating(false);
  }, [renderCreate, canEdit]);
  const openSource = (row: VisualEffectEntry) => {
    if (row.sourceInstanceId && canOpenSource?.(row) && isUniqueEffect(groups, row.id)) {
      setSourceRow({ id: row.id, instanceId: row.sourceInstanceId });
      setMenu(null);
    }
  };
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (menu !== null && (!isUniqueEffect(groups, menu) || !menuRef.current)) setMenu(null);
  }, [groups, menu, preferences]);
  useEffect(() => {
    if (menu !== null) menuRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
  }, [menu]);
  useEffect(() => {
    if (menu === null) return;
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Element && !menuRef.current?.contains(event.target) && !event.target.closest('[data-effect-menu-trigger]')) setMenu(null);
    };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [menu]);
  useEffect(() => {
    const node = tableRef.current;
    if (!node) return;
    const update = () => { setWidth(node.clientWidth); };
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const rootFont = typeof document === 'undefined' ? 16 : parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const hasFavorite = favorites !== undefined && toggleFavorite !== undefined;
  const actionWidth = 2 + (canEdit ? 2 : 0) + (hasFavorite ? 2 : 0);
  const widthStyle = (rems: number) => ({ '--tidy-table-column-width': String(rems) + 'rem' }) as CSSProperties;
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const toggleExpanded = (id: string) => setExpanded(previous => {
    const next = new Set(previous);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);
  const latest = useRef({ groups, canEdit, toggleFavorite });
  latest.current = { groups, canEdit, toggleFavorite };
  const favorite = (row: VisualEffectEntry) => {
    if (isUniqueEffect(latest.current.groups, row.id)) latest.current.toggleFavorite?.(effectFavoriteId(row));
    setMenu(null);
  };
  const trigger = async (expected: VisualEffectEntry, kind: 'action' | 'duplicateAction' = 'action'): Promise<void> => {
    const action = expected[kind];
    if (pending.current || !latest.current.canEdit || !action) return;
    const current = [...latest.current.groups.temporary, ...latest.current.groups.passive].filter(row => row.id === expected.id);
    if (current.length !== 1 || JSON.stringify(current[0]) !== JSON.stringify(expected)) { setError('O efeito mudou. Revise o estado atual.'); return; }
    if (action.confirm && !window.confirm(action.confirm)) return;
    pending.current = true; setBusy(true); setError(null);
    try {
      const result = await window.vtt.sendIntent(action.intent);
      if (!result.ok) setError(result.error.message);
      else if (result.value.status === 'rejected') setError(result.value.message);
      else if (result.value.status === 'pending_gm') setError('Ação pendente de aprovação do mestre.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { pending.current = false; setBusy(false); }
  };
  return <div ref={tableRef} className="tidy-table-container" data-tidy-sheet-part="actor-effect-tables">
    {error && <p className="error" role="alert">{error}</p>}
    {creating && canEdit && renderCreate?.(() => setCreating(false))}
    {sourceAvailable && selectedSource && renderSource?.(selectedSource, () => setSourceRow(null))}
    <details className="tidy-table">
      <summary>Preferências de efeitos</summary>
      {actorEffectSections(groups).map(section => <fieldset key={section.key}>
        <legend>{section.name}</legend>
        <label><input type="checkbox" checked={!preferences[section.key].hidden} onChange={event => {
          const hidden = !event.currentTarget.checked;
          setSectionPreference(section.key, previous => ({ ...previous, hidden }));
          setMenu(null);
        }} /> Exibir seção</label>
        {EFFECT_COLUMNS.map(column => <label key={column.key}><input type="checkbox" checked={preferences[section.key].columns.includes(column.key)} onChange={event => {
          const checked = event.currentTarget.checked;
          setSectionPreference(section.key, previous => ({ ...previous, columns: EFFECT_COLUMNS.filter(c => c.key === column.key ? checked : previous.columns.includes(c.key)).map(c => c.key) }));
        }} /> {column.label}</label>)}
      </fieldset>)}
      <button type="button" className="button" onClick={() => { setPreferences(defaultEffectPreferences()); setMenu(null); }}>Restaurar padrões</button>
    </details>
    {actorEffectSections(groups).filter(section => !preferences[section.key].hidden).map(section => {
      const preference = preferences[section.key];
      const sectionActionWidth = Math.max(actionWidth, section.key === 'passive' && renderCreate && canEdit ? 2 : 0);
      const columns = visibleEffectColumns(width, rootFont, sectionActionWidth, preference.columns);
      return <section key={section.key} className="tidy-table" data-tidy-section-key={'effects-' + section.key}>
      <header className={'tidy-table-header-row theme-dark' + (section.rows.length ? '' : ' diminished')} data-tidy-sheet-part="table-header-row">
        <div className="tidy-table-header-cell header-label-cell primary">
          <button type="button" className={'unbutton expand-button ' + (preference.collapsed ? 'collapsed' : 'expanded')} aria-expanded={!preference.collapsed} aria-label={(preference.collapsed ? 'Expandir ' : 'Recolher ') + section.name}
            onClick={() => { setSectionPreference(section.key, previous => ({ ...previous, collapsed: !previous.collapsed })); setMenu(null); }}>
            <i className="fas fa-angle-right" aria-hidden="true" />
          </button>
          <h3>{section.name}</h3><span className="table-header-count">{section.rows.length}</span>
        </div>
        {columns.map(column => <div key={column.key} className="tidy-table-header-cell" data-tidy-column-key={column.key} style={widthStyle(column.widthRems)}>{column.label}</div>)}
        {actionWidth > 0 && <div className="tidy-table-header-cell header-cell-actions" data-tidy-column-key="row-actions" style={widthStyle(sectionActionWidth)}>{section.key === 'passive' && renderCreate && canEdit && !creating && <button type="button" className="tidy-table-button button button-borderless button-icon-only" aria-label="Criar ajuste" title="Criar ajuste" onClick={() => { setCreating(true); setMenu(null); }}><i className="fas fa-plus" aria-hidden="true" /></button>}</div>}
      </header>
      {!preference.collapsed && <div className="item-table-body">
        {section.rows.length === 0 && <div className="empty-state-container">Nenhum efeito.</div>}
        {section.rows.map(row => {
          const unique = isUniqueEffect(groups, row.id);
          const open = unique && expanded.has(row.id);
          const menuOpen = unique && menu === row.id;
          const hasSource = unique && !!renderSource && !!canOpenSource?.(row);
          const closeMenu = () => {
            menuRef.current?.parentElement?.querySelector<HTMLButtonElement>('[data-effect-menu-trigger]')?.focus();
            setMenu(null);
          };
          return <div key={row.id} className="tidy-table-row-container" data-effect-id={row.id} onContextMenu={event => { if (!unique) return; event.preventDefault(); setMenu(row.id); }}>
            <div className={'tidy-table-row tidy-table-row-v2' + (open ? ' expanded' : '')} data-tidy-table-row="" data-tidy-sheet-part="effect-table-row">
              <div className="highlight" />
              <span className="tidy-table-row-use-button disabled"><ActiveEffectIcon icon={row.icon} color={row.tint} /></span>
              <div className="tidy-table-cell primary item-label text-cell"><button type="button" className="item-name" aria-expanded={open} disabled={!unique} onClick={() => { toggleExpanded(row.id); }}>
                <span className="cell-text"><span className="cell-name">{row.name}</span></span>
                <span className={'row-detail-expand-indicator ' + (open ? 'expanded' : 'collapsed')}><i className="fas fa-angle-right expand-indicator" aria-hidden="true" /></span>
              </button></div>
              {columns.map(column => { const value = column.key === 'source' ? row.sourceLabel : row.durationLabel; return <div key={column.key} className="tidy-table-cell text-cell" data-tidy-column-key={column.key} style={widthStyle(column.widthRems)}>{column.key === 'source' && hasSource ? <button type="button" className="unbutton truncate" title="Ver item de origem" onClick={() => openSource(row)}>{value}</button> : <span className={'truncate' + (value ? '' : ' color-text-disabled')} title={value}>{value ?? '—'}</span>}</div>; })}
              {actionWidth > 0 && <div className="tidy-table-cell tidy-table-actions" style={widthStyle(actionWidth)}>
                {unique && favorites && toggleFavorite && <button type="button" className="button button-borderless button-icon-only" aria-pressed={favorites.has(effectFavoriteId(row))} aria-label={(favorites.has(effectFavoriteId(row)) ? 'Remover dos favoritos: ' : 'Fixar nos favoritos: ') + row.name} onClick={() => { favorite(row); }}><i className={(favorites.has(effectFavoriteId(row)) ? 'fas color-text-gold' : 'far color-text-lightest') + ' fa-star'} aria-hidden="true" /></button>}
                {unique && canEdit && row.action && <button type="button" className="tidy-table-button button button-borderless button-icon-only" disabled={busy} title={row.action.label} aria-label={row.action.label + ': ' + row.name} onClick={() => { void trigger(row); }}><i className="fas fa-times" aria-hidden="true" /></button>}
                {unique && <button type="button" className="button button-borderless button-icon-only" data-effect-menu-trigger="" aria-label={'Ações: ' + row.name} aria-expanded={menuOpen} onClick={() => setMenu(menuOpen ? null : row.id)}><i className="fas fa-ellipsis-v" aria-hidden="true" /></button>}
              </div>}
            </div>
            {menuOpen && <div ref={menuRef} className="tidy-table-actions" role="group" aria-label={'Ações: ' + row.name} onKeyDown={event => {
              if (event.key === 'Escape') {
                event.preventDefault();
                closeMenu();
              }
            }}>
              <button type="button" className="button" onClick={() => { toggleExpanded(row.id); closeMenu(); }}>{open ? 'Recolher detalhes' : 'Ver detalhes'}</button>
              {favorites && toggleFavorite && <button type="button" className="button" onClick={() => { favorite(row); closeMenu(); }}>{favorites.has(effectFavoriteId(row)) ? 'Remover dos favoritos' : 'Fixar nos favoritos'}</button>}
              {hasSource && <button type="button" className="button" onClick={() => { closeMenu(); openSource(row); }}>Ver item de origem</button>}
              {canEdit && row.duplicateAction && <button type="button" className="button" disabled={busy} onClick={() => { closeMenu(); void trigger(row, 'duplicateAction'); }}>{row.duplicateAction.label}</button>}
              {canEdit && row.action && <button type="button" className="button" disabled={busy} onClick={() => { closeMenu(); void trigger(row); }}>{row.action.label}</button>}
            </div>}
            {open && <div className="editor-rendered-content" data-tidy-sheet-part="effect-summary">
              {row.durationLabel && <p>Duração: {row.durationLabel}</p>}
              {row.sourceLabel && <p>Fonte: {hasSource ? <button type="button" className="unbutton" onClick={() => openSource(row)}>{row.sourceLabel}</button> : row.sourceLabel}</p>}
              {row.stateLabel && <p>Estado: {row.stateLabel}</p>}
              {row.description && <p>{row.description}</p>}
              {!row.action && <p className="hint">Encerramento gerenciado pelo Host.</p>}
            </div>}
          </div>;
        })}
      </div>}
    </section>; })}
  </div>;
}
