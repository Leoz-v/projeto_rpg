import { describe, expect, it } from 'vitest';
import type { InventoryLine } from 'rules-engine';
import { toTidyItemSheetData } from './tidy-item';

const line: InventoryLine = {
  instanceId: 'one', itemId: 'sword', name: 'Sword', kind: 'weapon',
  quantity: 2, equipped: true, attuned: false, requiresAttunement: true, active: false,
};

describe('Tidy inventory item inspection', () => {
  it('uses per-character, per-instance identity and current inventory state', () => {
    const item = toTidyItemSheetData('a', line, undefined, undefined);
    expect(item).toMatchObject({ name: 'Sword', subtype: 'weapon', quantity: 2, equipped: true, attunement: 'required' });
    expect(item.id).not.toBe(toTidyItemSheetData('b', line, undefined, undefined).id);
    expect(item.id).not.toBe(toTidyItemSheetData('a', { ...line, instanceId: 'two' }, undefined, undefined).id);
    expect(item.description).toContain('indisponíveis');
    expect(item.weight).toBeUndefined();
  });
  it('uses the actual scroll and charges when present', () => {
    const item = toTidyItemSheetData('a', { ...line, kind: 'magic_item', scroll: { spell: 'Shield' }, charges: { max: 5, available: 2, spells: [] } }, undefined, undefined);
    expect(item.subtype).toBe('consumable');
    expect(item.details).toMatchObject({ consumableType: 'scroll', usesValue: 2, usesMax: 5 });
    expect(item.description).toContain('Shield');
  });
});
