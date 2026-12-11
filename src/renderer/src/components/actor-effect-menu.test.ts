import { describe, expect, it } from 'vitest';
import type { VisualEffectEntry } from './active-effects-model';
import { buildActorEffectMenu, canRunEffectAction } from './actor-effect-menu';

const row: VisualEffectEntry = { id: 'adjustment:a', name: 'Ajuste', category: 'passive', icon: 'adjustment', tint: '#fff',
  action: { label: 'Remover ajuste', requiresUnlocked: true, intent: { kind: 'adjustment.remove', data: { characterId: 'a', adjustmentId: 'b' } } },
  duplicateAction: { label: 'Duplicar ajuste', requiresUnlocked: true, intent: { kind: 'adjustment.add', data: { characterId: 'a', name: 'Cópia', effects: [{ type: 'flat_bonus', target: 'ac', value: 1 }] } } },
};
const params = { row, expanded: false, favorite: false, canEdit: true, unlocked: true, busy: false, onInspect: () => {}, onFavorite: () => {}, onSource: () => {}, onAction: () => {} };
describe('native actor effect menu', () => {
  it('groups supported operations and requires edit mode for structural changes', () => {
    expect(buildActorEffectMenu(params).map(item => [item.id, item.group])).toEqual([['source', 'common'], ['inspect', 'common'], ['favorite', 'common'], ['duplicate', 'common'], ['effect-action', 'danger']]);
    expect(buildActorEffectMenu({ ...params, unlocked: false }).map(item => item.id)).toEqual(['source', 'inspect', 'favorite']);
    expect(buildActorEffectMenu({ ...params, canEdit: false }).map(item => item.id)).toEqual(['source', 'inspect', 'favorite']);
  });
  it('shows a real editor only for eligible rows in edit mode', () => {
    let opened = false;
    const args = { ...params, row: { ...row, category: 'inactive' as const, editableAdjustmentId: 'a' }, onEdit: () => { opened = true; } };
    const edit = buildActorEffectMenu(args).find(item => item.id === 'edit-adjustment');
    expect(edit?.label).toBe('Editar ajuste');
    edit?.onSelect();
    expect(opened).toBe(true);
    expect(buildActorEffectMenu({ ...args, unlocked: false }).some(item => item.id === 'edit-adjustment')).toBe(false);
    expect(buildActorEffectMenu({ ...args, canEdit: false }).some(item => item.id === 'edit-adjustment')).toBe(false);
    expect(buildActorEffectMenu({ ...args, row }).some(item => item.id === 'edit-adjustment')).toBe(false);
  });
  it('preserves authorized play-mode lifecycle actions', () => {
    const action = { label: 'Encerrar concentração', intent: { kind: 'concentration.end' as const, data: { characterId: 'a' } } };
    expect(canRunEffectAction(action, true, false)).toBe(true);
    expect(buildActorEffectMenu({ ...params, row: { ...row, action }, unlocked: false, busy: true }).find(item => item.id === 'effect-action')).toMatchObject({ group: 'state', disabled: true });
    expect(canRunEffectAction(action, false, true)).toBe(false);
  });
});
