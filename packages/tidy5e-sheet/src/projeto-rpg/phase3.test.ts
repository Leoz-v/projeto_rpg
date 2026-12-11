import { describe, expect, it } from 'vitest';
import {
  parseDragPayload,
  reorderArray,
  serializeDragPayload,
} from './features/drag-and-drop';
import {
  applyTableFiltersAndSort,
  cycleTriState,
  type FilterDefinition,
  type SortOption,
} from './features/filtering';
import { resolveVisibleColumns, type ColumnSpec } from './features/sections-and-columns';

describe('Phase 3 — Filtering, Sorting, Column Loadouts & Drag-and-Drop', () => {
  it('cycles tri-state filters and filters + sorts items accurately', () => {
    expect(cycleTriState(null)).toBe(true);
    expect(cycleTriState(true)).toBe(false);
    expect(cycleTriState(false)).toBeNull();

    type Item = { id: string; name: string; equipped: boolean; qty: number };
    const items: Item[] = [
      { id: '1', name: 'Longsword', equipped: true, qty: 1 },
      { id: '2', name: 'Torch', equipped: false, qty: 10 },
      { id: '3', name: 'Shield', equipped: true, qty: 1 },
    ];
    const filters: FilterDefinition<Item>[] = [
      { id: 'equipped', label: 'Equipado', predicate: (i) => i.equipped },
    ];
    const sorts: SortOption<Item>[] = [
      { id: 'alpha-asc', label: 'A–Z', compare: (a, b) => a.name.localeCompare(b.name) },
    ];

    const included = applyTableFiltersAndSort({
      items,
      search: '',
      getSearchText: (i) => i.name,
      filters,
      filterStates: { equipped: true },
      sortMode: 'alpha-asc',
      sortOptions: sorts,
    });
    expect(included.map((i) => i.name)).toEqual(['Longsword', 'Shield']);

    const excluded = applyTableFiltersAndSort({
      items,
      search: '',
      getSearchText: (i) => i.name,
      filters,
      filterStates: { equipped: false },
      sortMode: 'manual',
      sortOptions: sorts,
    });
    expect(excluded.map((i) => i.name)).toEqual(['Torch']);
  });

  it('hides lowest-priority columns first when container narrows', () => {
    const columns: ColumnSpec[] = [
      { key: 'actions', label: 'Ações', widthPx: 100, priority: 100, required: true },
      { key: 'damage', label: 'Dano', widthPx: 120, priority: 80 },
      { key: 'range', label: 'Alcance', widthPx: 80, priority: 50 },
      { key: 'weight', label: 'Peso', widthPx: 70, priority: 20 },
    ];

    // Wide container: all columns fit
    expect(resolveVisibleColumns(columns, 700, 220).map((c) => c.key)).toEqual([
      'actions',
      'damage',
      'range',
      'weight',
    ]);

    // Narrow container (450 - 220 = 230px budget): actions (100) + damage (120) = 220px fit
    expect(resolveVisibleColumns(columns, 450, 220).map((c) => c.key)).toEqual([
      'actions',
      'damage',
    ]);
  });

  it('serializes/parses drag payloads and reorders arrays immutably', () => {
    const raw = serializeDragPayload({ kind: 'item', docId: 'pc-1', itemId: 'sword-1' });
    expect(parseDragPayload(raw)).toEqual({ kind: 'item', docId: 'pc-1', itemId: 'sword-1' });
    expect(parseDragPayload('not-json')).toBeNull();
    expect(reorderArray(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
  });
});
