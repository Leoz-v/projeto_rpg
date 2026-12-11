import { TooltipButton } from '../tooltips/TooltipButton';
import type { SpellSlotPool } from '../spell-slots';

/** Port of SpellSlotTracker.svelte at upstream f4e01c7.
 * The standalone host supports one-slot deltas, not arbitrary value edits.
 * Free Font Awesome circle icons replace the upstream Pro hexagon icons. */
export function SpellSlotTracker({ pool, canEdit, busy, onChange }: {
  pool: SpellSlotPool;
  canEdit: boolean;
  busy: boolean;
  onChange: (change: 'spend' | 'restore') => void;
}) {
  const count = pool.available + '/' + pool.total;
  return <div className="spell-slot-tracker flexrow flexshrink" role="group" aria-label={pool.label}
    aria-busy={busy} title={pool.label + ': ' + count + (pool.created ? ' (' + pool.created + ' criado(s))' : '')}>
    <TooltipButton type="button" className="spell-slot-tracker-button button button-borderless button-icon-only flexshrink"
      disabled={!canEdit || busy || pool.available <= 0} aria-label={'Gastar espaço: ' + pool.label}
      onClick={() => onChange('spend')}><i className="fa-solid fa-circle-minus" aria-hidden="true" /></TooltipButton>
    <span className={'value' + (pool.available <= 0 ? ' color-text-lightest' : '')} aria-live="polite">{pool.available}</span>
    <span className="separator color-text-lightest">/</span>
    <span className="max color-text-lighter">{pool.total}</span>
    <TooltipButton type="button" className="spell-slot-tracker-button button button-borderless button-icon-only flexshrink"
      disabled={!canEdit || busy || pool.available >= pool.total} aria-label={'Recuperar espaço: ' + pool.label}
      onClick={() => onChange('restore')}><i className="fa-solid fa-circle-plus" aria-hidden="true" /></TooltipButton>
  </div>;
}
