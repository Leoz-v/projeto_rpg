import { describe, expect, it } from 'vitest';
import { liveSheetPins } from './components/SheetPins';
import type { TidyCharacterContext } from './types';
type Context = Parameters<typeof liveSheetPins>[0];
// Minimal fixture for the fields consumed by the presentation adapter.
const context = {
  favorites: new Set(['item:pack', 'spell:light', 'item:removed', 'feature:origin:feat']),
  sheet: {
    attacks: [], inventory: [{ instanceId: 'pack', name: 'Mochila', kind: 'gear', quantity: 3 }],
    features: [{ source: { id: 'origin', name: 'Origem' }, feature: { id: 'feat', name: 'Talento', description: 'Descrição' } }],
    spellcasting: { classes: [], granted: [{ spellId: 'light', source: { name: 'Origem' } }, { spellId: 'light', source: { name: 'Outra' } }], concentration: [], slots: [] },
  }, sheetView: { names: { light: 'Luz' } },
} as unknown as Pick<TidyCharacterContext, 'sheet' | 'sheetView' | 'favorites'>;
describe('native pins use live host data', () => {
  it('keeps stored order, deduplicates spells, and omits stale ids', () => {
    expect(liveSheetPins(context, 'actions', '').map(pin => pin.id)).toEqual(['item:pack', 'spell:light', 'feature:origin:feat']);
  });
  it('filters by tab and search without duplicating persistence', () => {
    expect(liveSheetPins(context, 'inventory', '')[0]?.value).toBe(3);
    expect(liveSheetPins(context, 'features', 'origem').map(pin => pin.name)).toEqual(['Talento']);
    expect(liveSheetPins(context, 'spellbook', 'Mochila')).toEqual([]);
  });
});
