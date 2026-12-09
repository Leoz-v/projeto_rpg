import { describe, expect, it } from 'vitest';
import type { InventoryLine } from 'rules-engine';
import { inventoryActivities, resolveInventoryActivity } from './tidy-item-activities';

const base: InventoryLine = { instanceId: 'one', itemId: 'wand', name: 'Wand', kind: 'magic_item', quantity: 1, equipped: true, attuned: true, requiresAttunement: true, active: true };
const withSpell: InventoryLine = { ...base, spells: [{ spellId: 'light', name: 'Light', level: 0, costs: [{ level: 0, charges: 0 }] }] };

describe('inventory activity routing', () => {
  it('rejects missing and stale activities', () => {
    expect(resolveInventoryActivity(withSpell, undefined, 'spell:light')).toEqual({ kind: 'spell', spellId: 'light' });
    expect(resolveInventoryActivity(base, undefined, 'spell:light')).toBeUndefined();
    expect(resolveInventoryActivity(base, undefined, 'attack')).toBeUndefined();
    expect(resolveInventoryActivity(base, undefined, 'use')).toBeUndefined();
  });
  it('keeps IDs stable across cost changes', () => {
    expect(inventoryActivities(withSpell, undefined).map(a => a.id)).toEqual(['spell:light']);
    expect(inventoryActivities({ ...withSpell, charges: { max: 3, available: 0, spells: withSpell.spells ?? [] } }, undefined).map(a => a.id)).toEqual(['spell:light']);
  });
});
