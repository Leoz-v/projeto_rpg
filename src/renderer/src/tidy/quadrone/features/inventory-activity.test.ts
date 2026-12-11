import { describe, expect, it } from 'vitest';
import type { InventoryLine } from '../host-api';
import { inventoryActivityRoute, visibleInventoryRow } from './inventory-activity';

describe('native inventory activity routing', () => {
  const line: InventoryLine = { instanceId: 'item', name: 'Item', kind: 'magic_item', quantity: 1, equipped: false, attuned: false, requiresAttunement: false };
  const capabilities = { canEdit: true, useForm: true, chargesForm: true, itemSheet: true };
  it('routes only to supported native controls', () => {
    expect(inventoryActivityRoute({...line, summon: {}}, capabilities)).toBe('sheet');
    expect(inventoryActivityRoute({...line, summon: {}, charges: {}}, capabilities)).toBe('sheet');
    expect(inventoryActivityRoute({...line, scroll: { spell: 'Light' }, charges: {}}, capabilities)).toBe('scroll');
    expect(inventoryActivityRoute({...line, charges: {}}, capabilities)).toBe('inline');
    expect(inventoryActivityRoute({...line, spells: []}, capabilities)).toBe('inline');
    expect(inventoryActivityRoute({...line, use: {}}, capabilities)).toBe('inline');
    expect(inventoryActivityRoute(line, capabilities)).toBeUndefined();
    expect(inventoryActivityRoute({...line, summon: {}}, {...capabilities, itemSheet: false})).toBeUndefined();
    expect(inventoryActivityRoute({...line, charges: {}}, {...capabilities, chargesForm: false})).toBeUndefined();
    expect(inventoryActivityRoute({...line, use: {}}, {...capabilities, canEdit: false})).toBeUndefined();
  });
  it('rejects removed, hidden and collapsed rows', () => {
    const sections = [{ key: 'inventory:magic_item', rows: [line] }];
    expect(visibleInventoryRow('item', sections, [], new Set())).toBe(true);
    expect(visibleInventoryRow('item', sections, ['inventory:magic_item'], new Set())).toBe(false);
    expect(visibleInventoryRow('item', sections, [], new Set(['inventory:magic_item']))).toBe(false);
    expect(visibleInventoryRow('item', [], [], new Set())).toBe(false);
  });
});
