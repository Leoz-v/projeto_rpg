import type { ContextMenuItem } from 'tidy5e-sheet';
import type { VisualEffectAction, VisualEffectEntry } from './active-effects-model';

export function canRunEffectAction(action: VisualEffectAction | undefined, canEdit: boolean, unlocked: boolean): boolean {
  return !!action && canEdit && (!action.requiresUnlocked || unlocked);
}

export function buildActorEffectMenu(params: {
  row: VisualEffectEntry; expanded: boolean; favorite?: boolean; canEdit: boolean; unlocked: boolean; busy: boolean;
  onInspect: () => void; onFavorite?: () => void; onSource?: () => void; onEdit?: () => void;
  onAction: (kind: 'action' | 'duplicateAction' | 'toggleAction') => void;
}): ContextMenuItem[] {
  const { row, expanded, favorite, canEdit, unlocked, busy, onInspect, onFavorite, onSource, onEdit, onAction } = params;
  const items: ContextMenuItem[] = [];
  if (onSource) items.push({ id: 'source', label: 'Ver item de origem', icon: 'fas fa-eye', group: 'common', onSelect: onSource });
  items.push({ id: 'inspect', label: expanded ? 'Recolher detalhes' : 'Ver detalhes', icon: 'fas fa-book-open', group: 'common', onSelect: onInspect });
  if (row.editableAdjustmentId && canEdit && unlocked && onEdit) {
    items.push({ id: 'edit-adjustment', label: 'Editar ajuste', icon: 'fas fa-edit', group: 'common', disabled: busy, onSelect: onEdit });
  }
  if (onFavorite) items.push({ id: 'favorite', label: favorite ? 'Remover dos favoritos' : 'Fixar nos favoritos', icon: favorite ? 'fas fa-star' : 'far fa-star', group: 'common', onSelect: onFavorite });
  if (row.toggleAction && canRunEffectAction(row.toggleAction, canEdit, unlocked)) {
    items.push({ id: 'toggle', label: row.toggleAction.label, icon: row.category === 'inactive' ? 'fas fa-toggle-off' : 'fas fa-toggle-on',
      group: 'state', disabled: busy, onSelect: () => { onAction('toggleAction'); } });
  }
  if (row.duplicateAction && canRunEffectAction(row.duplicateAction, canEdit, unlocked)) items.push({ id: 'duplicate', label: row.duplicateAction.label, icon: 'fas fa-copy', group: 'common', disabled: busy, onSelect: () => { onAction('duplicateAction'); } });
  if (row.action && canRunEffectAction(row.action, canEdit, unlocked)) {
    const structural = row.action.requiresUnlocked === true;
    items.push({ id: 'effect-action', label: row.action.label, icon: structural ? 'fas fa-trash' : 'fas fa-times', group: structural ? 'danger' : 'state', danger: structural, disabled: busy, onSelect: () => { onAction('action'); } });
  }
  return items;
}
