import { describe, expect, it, vi } from 'vitest';
import {
  buildActivityContextMenu,
  buildEffectContextMenu,
  buildEncounterMemberContextMenu,
  buildFacilityContextMenu,
  buildFavoriteContextMenu,
  buildGroupMemberContextMenu,
  buildItemContextMenu,
  buildJournalContextMenu,
  buildSectionContextMenu,
  buildSkillRollContextMenu,
  buildVehicleMemberContextMenu,
  buildWorldThemeContextMenu,
} from './context-menu/builders';

describe('Phase 2 — Context Menu builders (1-to-1 port)', () => {
  it('builds item context menu actions respecting canEdit and attunement', () => {
    const onUse = vi.fn();
    const onDelete = vi.fn();
    const readOnly = buildItemContextMenu({
      canEdit: false,
      requiresAttunement: true,
      onUse,
      onToggleEquip: vi.fn(),
      onToggleAttune: vi.fn(),
      onDelete,
    });
    expect(readOnly.map((i) => i.id)).toEqual(['use']);

    const editable = buildItemContextMenu({
      canEdit: true,
      equipped: true,
      requiresAttunement: true,
      attuned: false,
      isFavorite: false,
      isPinned: false,
      onUse,
      onInspect: vi.fn(),
      onToggleEquip: vi.fn(),
      onToggleAttune: vi.fn(),
      onToggleFavorite: vi.fn(),
      onTogglePin: vi.fn(),
      onChooseSection: vi.fn(),
      onDelete,
    });
    expect(editable.map(({ id, group }) => [id, group])).toEqual([
      ['inspect', 'common'],
      ['attune', 'common'],
      ['equip', 'common'],
      ['favorite', 'common'],
      ['use', 'action'],
      ['section', 'customize'],
      ['pin', 'customize'],
      ['delete', 'be-careful'],
    ]);
    expect(editable.find(item => item.id === 'attune')?.label).toBe('Sintonizar');
    editable.find(item => item.id === 'use')?.onSelect();
    expect(onUse).toHaveBeenCalledOnce();
    expect(onDelete).not.toHaveBeenCalled();
  });

  it('builds all specialized entity context menus cleanly', () => {
    expect(buildEffectContextMenu({ canEdit: true, onToggle: vi.fn(), onDelete: vi.fn() })).toHaveLength(2);
    expect(buildActivityContextMenu({ canEdit: true, onUse: vi.fn(), onEdit: vi.fn() })).toHaveLength(2);
    expect(
      buildSkillRollContextMenu({
        label: 'Percepção',
        canRoll: true,
        onRollNormal: vi.fn(),
        onRollAdvantage: vi.fn(),
        onRollDisadvantage: vi.fn(),
        onInspect: vi.fn(),
      }),
    ).toHaveLength(4);
    expect(buildFavoriteContextMenu({ onUse: vi.fn(), onRemoveFavorite: vi.fn() })).toHaveLength(2);
    expect(buildSectionContextMenu({ canEdit: true, collapsed: false, onToggleCollapse: vi.fn(), onMoveUp: vi.fn() })).toHaveLength(2);
    expect(buildJournalContextMenu({ canEdit: true, onOpen: vi.fn(), onEdit: vi.fn(), onDelete: vi.fn() })).toHaveLength(3);
    expect(buildFacilityContextMenu({ canEdit: true, onIssueOrder: vi.fn(), onDelete: vi.fn() })).toHaveLength(2);
    expect(buildGroupMemberContextMenu({ canEdit: true, onOpenSheet: vi.fn(), onRemoveMember: vi.fn() })).toHaveLength(2);
    expect(buildEncounterMemberContextMenu({ canEdit: true, onOpenSheet: vi.fn(), onRollInitiative: vi.fn() })).toHaveLength(2);
    expect(buildVehicleMemberContextMenu({ canEdit: true, role: 'crew', onSwitchRole: vi.fn(), onRemove: vi.fn() })).toHaveLength(2);
    expect(
      buildWorldThemeContextMenu({
        isWorldDefault: false,
        onEdit: vi.fn(),
        onExport: vi.fn(),
        onSetDefault: vi.fn(),
        onDelete: vi.fn(),
      }),
    ).toHaveLength(4);
  });
});
