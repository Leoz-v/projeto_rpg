import type { ContextMenuItem } from '../context-menu/FloatingContextMenu';

export function RowExtensionActions({ actions }: { actions: readonly ContextMenuItem[] }) {
  return <>{actions.map(action => (
    <button key={action.id} type="button" className="tidy-table-button button button-borderless button-icon-only"
      title={action.label} aria-label={action.label} disabled={action.disabled}
      onClick={event => { if (event.currentTarget.isConnected) action.onSelect(); }}>
      <i className={action.icon ?? 'fas fa-puzzle-piece'} aria-hidden="true" />
    </button>
  ))}</>;
}
