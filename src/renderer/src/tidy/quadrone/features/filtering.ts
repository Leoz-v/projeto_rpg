import { useCallback, useMemo, useState } from 'react';

/** Tri-state filter matching Tidy 5e Quadrone filter pills: `null` (inactive), `true` (include), `false` (exclude). */
export type TriStateFilter = boolean | null;

export interface FilterDefinition<T> {
  id: string;
  label: string;
  icon?: string;
  predicate: (item: T) => boolean;
}

export type SortMode = 'manual' | 'alpha-asc' | 'alpha-desc' | 'equipped-first' | 'quantity-desc' | 'level-asc';

export interface SortOption<T> {
  id: SortMode;
  label: string;
  compare: (a: T, b: T) => number;
}

export function cycleTriState(current: TriStateFilter): TriStateFilter {
  if (current === null) return true;
  if (current === true) return false;
  return null;
}

/**
 * Applies search text, tri-state facet filters, and sorting to any sheet item list.
 */
export function applyTableFiltersAndSort<T>(params: {
  items: readonly T[];
  search: string;
  getSearchText: (item: T) => string;
  filters: readonly FilterDefinition<T>[];
  filterStates: Readonly<Record<string, TriStateFilter>>;
  sortMode: SortMode;
  sortOptions: readonly SortOption<T>[];
  manualOrder?: readonly string[];
  getId?: (item: T) => string;
}): T[] {
  const query = params.search.trim().toLowerCase();

  const filtered = params.items.filter((item) => {
    if (query !== '' && !params.getSearchText(item).toLowerCase().includes(query)) {
      return false;
    }
    for (const def of params.filters) {
      const state = params.filterStates[def.id] ?? null;
      if (state === null) continue;
      const matches = def.predicate(item);
      if (state === true && !matches) return false;
      if (state === false && matches) return false;
    }
    return true;
  });

  if (params.sortMode === 'manual') {
    if (params.manualOrder && params.manualOrder.length > 0 && params.getId) {
      const rank = new Map(params.manualOrder.map((id, idx) => [id, idx]));
      const getId = params.getId;
      return [...filtered].sort((a, b) => {
        const ra = rank.get(getId(a)) ?? Number.MAX_SAFE_INTEGER;
        const rb = rank.get(getId(b)) ?? Number.MAX_SAFE_INTEGER;
        return ra - rb;
      });
    }
    return filtered;
  }

  const sorter = params.sortOptions.find((s) => s.id === params.sortMode);
  if (!sorter) return filtered;
  return [...filtered].sort(sorter.compare);
}

/** React hook managing search, tri-state facet filters, and sort mode for a Quadrone table. */
export function useTableFilterSort<T>(params: {
  items: readonly T[];
  getSearchText: (item: T) => string;
  filters: readonly FilterDefinition<T>[];
  sortOptions: readonly SortOption<T>[];
  initialSort?: SortMode;
  manualOrder?: readonly string[];
  getId?: (item: T) => string;
}) {
  const [search, setSearch] = useState('');
  const [filterStates, setFilterStates] = useState<Record<string, TriStateFilter>>({});
  const [sortMode, setSortMode] = useState<SortMode>(params.initialSort ?? 'manual');

  const toggleFilter = useCallback((filterId: string) => {
    setFilterStates((prev) => ({
      ...prev,
      [filterId]: cycleTriState(prev[filterId] ?? null),
    }));
  }, []);

  const clearFilters = useCallback(() => {
    setSearch('');
    setFilterStates({});
  }, []);

  const activeFilterCount = useMemo(
    () => Object.values(filterStates).filter((v) => v !== null).length,
    [filterStates],
  );

  const visibleItems = useMemo(
    () =>
      applyTableFiltersAndSort({
        items: params.items,
        search,
        getSearchText: params.getSearchText,
        filters: params.filters,
        filterStates,
        sortMode,
        sortOptions: params.sortOptions,
        manualOrder: params.manualOrder,
        getId: params.getId,
      }),
    [
      params.items,
      params.getSearchText,
      params.filters,
      params.sortOptions,
      params.manualOrder,
      params.getId,
      search,
      filterStates,
      sortMode,
    ],
  );

  return {
    search,
    setSearch,
    filterStates,
    toggleFilter,
    clearFilters,
    activeFilterCount,
    sortMode,
    setSortMode,
    visibleItems,
  };
}
