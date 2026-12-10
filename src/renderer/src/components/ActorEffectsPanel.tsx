import { useRef, useState } from 'react';
import { ActiveEffectIcon } from './active-effects-icons';
import type { GroupedActiveEffects, VisualEffectEntry } from './active-effects-model';

/** Native table presentation of the existing host effect projection.
 * No local effect toggles, attribute writes or speculative expiry. */
export function ActorEffectsPanel({ groups, canEdit }: { groups: GroupedActiveEffects; canEdit: boolean }) {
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
  // Ordinary conditions/exhaustion are already represented by native tiles.
  // Keep timed conditions so duration is visible, along with other effects.
  const passive = groups.passive.filter(row => !row.id.startsWith('condition:') && row.id !== 'exhaustion');
  return <div className="tidy-table-container" data-tidy-sheet-part="actor-effect-tables">
    {error && <p className="error" role="alert">{error}</p>}
    {([{ key: 'temporary', name: 'Efeitos temporários', rows: groups.temporary }, { key: 'passive', name: 'Efeitos passivos', rows: passive }]).map(section => <section key={section.key} className="tidy-table" data-tidy-section-key={'effects-' + section.key}>
      <header className="tidy-table-header-row theme-dark" data-tidy-sheet-part="table-header-row">
        <div className="tidy-table-header-cell header-label-cell primary"><h3>{section.name}</h3><span className="table-header-count">{section.rows.length}</span></div>
      </header>
      <div className="item-table-body">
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
              {canEdit && row.action && <div className="tidy-table-cell tidy-table-actions"><button type="button" className="tidy-table-button button button-borderless button-icon-only" disabled={busy} title={row.action.label} aria-label={row.action.label + ': ' + row.name} onClick={() => { void trigger(row); }}><i className="fas fa-times" aria-hidden="true" /></button></div>}
            </div>
            {open && <div className="editor-rendered-content" data-tidy-sheet-part="effect-summary">
              {row.durationLabel && <p>Duração: {row.durationLabel}</p>}
              {row.sourceLabel && <p>Fonte: {row.sourceLabel}</p>}
              {row.description && <p>{row.description}</p>}
              {!row.action && <p className="hint">Encerramento gerenciado pelo Host.</p>}
            </div>}
          </div>;
        })}
      </div>
    </section>)}
  </div>;
}
