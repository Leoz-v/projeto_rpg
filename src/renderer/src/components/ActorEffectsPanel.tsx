import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { ActiveEffectIcon } from './active-effects-icons';
import type { GroupedActiveEffects, VisualEffectEntry } from './active-effects-model';
import { actorEffectSections, effectFavoriteId, visibleEffectColumns } from './actor-effect-presentation';

/** Native table presentation of the existing host effect projection.
 * No local effect toggles, attribute writes or speculative expiry. */
export function ActorEffectsPanel({ groups, canEdit, favorites, toggleFavorite }: {
  groups: GroupedActiveEffects; canEdit: boolean; favorites?: ReadonlySet<string>; toggleFavorite?: (id: string) => void;
}) {
  const tableRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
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
  const actionWidth = (canEdit ? 2 : 0) + (hasFavorite ? 2 : 0);
  const columns = visibleEffectColumns(width, rootFont, actionWidth);
  const widthStyle = (rems: number) => ({ '--tidy-table-column-width': String(rems) + 'rem' }) as CSSProperties;
  const [expanded, setExpanded] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);
  const latest = useRef({ groups, canEdit });
  latest.current = { groups, canEdit };
  const trigger = async (expected: VisualEffectEntry): Promise<void> => {
    if (pending.current || !latest.current.canEdit || !expected.action) return;
    const current = [...latest.current.groups.temporary, ...latest.current.groups.passive].filter(row => row.id === expected.id);
    if (current.length !== 1 || JSON.stringify(current[0]) !== JSON.stringify(expected)) { setError('O efeito mudou. Revise o estado atual.'); return; }
    if (expected.action.confirm && !window.confirm(expected.action.confirm)) return;
    pending.current = true; setBusy(true); setError(null);
    try {
      const result = await window.vtt.sendIntent(expected.action.intent);
      if (!result.ok) setError(result.error.message);
      else if (result.value.status === 'rejected') setError(result.value.message);
      else if (result.value.status === 'pending_gm') setError('Ação pendente de aprovação do mestre.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { pending.current = false; setBusy(false); }
  };
  return <div ref={tableRef} className="tidy-table-container" data-tidy-sheet-part="actor-effect-tables">
    {error && <p className="error" role="alert">{error}</p>}
    {actorEffectSections(groups).map(section => <section key={section.key} className="tidy-table" data-tidy-section-key={'effects-' + section.key}>
      <header className={'tidy-table-header-row theme-dark' + (section.rows.length ? '' : ' diminished')} data-tidy-sheet-part="table-header-row">
        <div className="tidy-table-header-cell header-label-cell primary">
          <button type="button" className={'unbutton expand-button ' + (collapsed.has(section.key) ? 'collapsed' : 'expanded')} aria-expanded={!collapsed.has(section.key)} aria-label={(collapsed.has(section.key) ? 'Expandir ' : 'Recolher ') + section.name}
            onClick={() => { setCollapsed(previous => { const next = new Set(previous); if (next.has(section.key)) next.delete(section.key); else next.add(section.key); return next; }); }}>
            <i className="fas fa-angle-right" aria-hidden="true" />
          </button>
          <h3>{section.name}</h3><span className="table-header-count">{section.rows.length}</span>
        </div>
        {columns.map(column => <div key={column.key} className="tidy-table-header-cell" data-tidy-column-key={column.key} style={widthStyle(column.widthRems)}>{column.label}</div>)}
        {actionWidth > 0 && <div className="tidy-table-header-cell header-cell-actions" data-tidy-column-key="row-actions" style={widthStyle(actionWidth)} />}
      </header>
      {!collapsed.has(section.key) && <div className="item-table-body">
        {section.rows.length === 0 && <div className="empty-state-container">Nenhum efeito.</div>}
        {section.rows.map(row => {
          const open = expanded === row.id;
          return <div key={row.id} className="tidy-table-row-container" data-effect-id={row.id}>
            <div className={'tidy-table-row tidy-table-row-v2' + (open ? ' expanded' : '')} data-tidy-table-row="" data-tidy-sheet-part="effect-table-row">
              <div className="highlight" />
              <span className="tidy-table-row-use-button disabled"><ActiveEffectIcon icon={row.icon} color={row.tint} /></span>
              <div className="tidy-table-cell primary item-label text-cell"><button type="button" className="item-name" aria-expanded={open} onClick={() => { setExpanded(open ? null : row.id); }}>
                <span className="cell-text"><span className="cell-name">{row.name}</span></span>
                <span className={'row-detail-expand-indicator ' + (open ? 'expanded' : 'collapsed')}><i className="fas fa-angle-right expand-indicator" aria-hidden="true" /></span>
              </button></div>
              {columns.map(column => { const value = column.key === 'source' ? row.sourceLabel : row.durationLabel; return <div key={column.key} className="tidy-table-cell text-cell" data-tidy-column-key={column.key} style={widthStyle(column.widthRems)}><span className={'truncate' + (value ? '' : ' color-text-disabled')} title={value}>{value ?? '—'}</span></div>; })}
              {actionWidth > 0 && <div className="tidy-table-cell tidy-table-actions" style={widthStyle(actionWidth)}>
                {favorites && toggleFavorite && <button type="button" className="button button-borderless button-icon-only" aria-pressed={favorites.has(effectFavoriteId(row))} aria-label={(favorites.has(effectFavoriteId(row)) ? 'Remover dos favoritos: ' : 'Fixar nos favoritos: ') + row.name} onClick={() => { toggleFavorite(effectFavoriteId(row)); }}><i className={(favorites.has(effectFavoriteId(row)) ? 'fas color-text-gold' : 'far color-text-lightest') + ' fa-star'} aria-hidden="true" /></button>}
                {canEdit && row.action && <button type="button" className="tidy-table-button button button-borderless button-icon-only" disabled={busy} title={row.action.label} aria-label={row.action.label + ': ' + row.name} onClick={() => { void trigger(row); }}><i className="fas fa-times" aria-hidden="true" /></button>}
              </div>}
            </div>
            {open && <div className="editor-rendered-content" data-tidy-sheet-part="effect-summary">
              {row.durationLabel && <p>Duração: {row.durationLabel}</p>}
              {row.sourceLabel && <p>Fonte: {row.sourceLabel}</p>}
              {row.stateLabel && <p>Estado: {row.stateLabel}</p>}
              {row.description && <p>{row.description}</p>}
              {!row.action && <p className="hint">Encerramento gerenciado pelo Host.</p>}
            </div>}
          </div>;
        })}
      </div>}
    </section>)}
  </div>;
}
