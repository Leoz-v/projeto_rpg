import { assignedSection, renameCustomSection } from './custom-item-sections';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { useTidySetting, useTidySettingsStore } from '../settings/store';
import { scopedStorageKey, type PersistenceScope } from '../persistence-scope';

// --- Configurable Responsive Column Loadouts ---

export interface ColumnSpec {
  key: string;
  label: string;
  widthPx: number;
  /** Higher priority columns remain visible longer as the sheet narrows. */
  priority: number;
  required?: boolean;
}

/**
 * Resolves which table columns remain visible for a given container width,
 * preserving primary label space and hiding lowest-priority columns first
 * (matching Tidy 5e Quadrone's responsive column loadout algorithm).
 */
export function resolveVisibleColumns(
  columns: readonly ColumnSpec[],
  containerWidthPx: number,
  minPrimaryWidthPx = 220,
): ColumnSpec[] {
  if (containerWidthPx <= 0) return [...columns];
  const budget = Math.max(0, containerWidthPx - minPrimaryWidthPx);

  const required = columns.filter((c) => c.required);
  const optional = columns.filter((c) => !c.required).sort((a, b) => b.priority - a.priority);

  let used = required.reduce((sum, c) => sum + c.widthPx, 0);
  const visibleKeys = new Set(required.map((c) => c.key));

  for (const col of optional) {
    if (used + col.widthPx <= budget) {
      visibleKeys.add(col.key);
      used += col.widthPx;
    }
  }

  return columns.filter((c) => visibleKeys.has(c.key));
}

// --- Document-scoped preferences ---

function documentKey(namespace: string, docId: string, scope?: PersistenceScope): string {
  return scope ? scopedStorageKey(namespace, scope, docId) : `${namespace}:${docId}`;
}

function readJson(key: string): unknown {
  try {
    const raw = globalThis.localStorage?.getItem(key);
    return raw ? JSON.parse(raw) : undefined;
  } catch {
    return undefined;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify(value));
  } catch {
    // Storage is optional.
  }
}

/** Never publish a previous document's state under the current key. */
export function useDocumentState<T>(key: string, load: (key: string) => T) {
  const [stored, setStored] = useState(() => ({ key, value: load(key), dirty: false }));
  const current = stored.key === key ? stored : { key, value: load(key), dirty: false };
  if (current !== stored) setStored(current);

  useEffect(() => {
    if (stored.key === key && stored.dirty) writeJson(key, stored.value);
  }, [key, stored]);

  const update = useCallback((transform: (value: T) => T) => {
    setStored((prev) => prev.key === key
      ? { key, value: transform(prev.value), dirty: true }
      : prev);
  }, [key]);
  return [current.value, update] as const;
}

const CUSTOM_SECTION_PREFIX = 'tidy5e:projeto-rpg:custom-sections';

export interface CustomSectionMap {
  assignments: Record<string, string>;
  sectionOrder: string[];
}

function readSections(key: string): CustomSectionMap {
  const value = readJson(key);
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { assignments: {}, sectionOrder: [] };
  }
  const parsed = value as Partial<CustomSectionMap>;
  const assignments = parsed.assignments && typeof parsed.assignments === 'object' && !Array.isArray(parsed.assignments)
    ? Object.fromEntries(Object.entries(parsed.assignments).filter(([, v]) => typeof v === 'string'))
    : {};
  return {
    assignments,
    sectionOrder: Array.isArray(parsed.sectionOrder) ? parsed.sectionOrder.filter((v) => typeof v === 'string') : [],
  };
}

// The table and the standalone item sheet can be open at the same time.
const customSectionSnapshots = new Map<string, CustomSectionMap>();
const customSectionEvents = new EventTarget();
function sectionSnapshot(key: string): CustomSectionMap {
  const previous = customSectionSnapshots.get(key);
  if (previous) return previous;
  const loaded = readSections(key);
  customSectionSnapshots.set(key, loaded);
  return loaded;
}
function publishSections(key: string, next: CustomSectionMap): void {
  if (customSectionSnapshots.get(key) === next) return;
  writeJson(key, next);
  customSectionSnapshots.set(key, next);
  customSectionEvents.dispatchEvent(new Event(key));
}

export function loadCustomSections(docId: string, scope?: PersistenceScope): CustomSectionMap {
  return readSections(documentKey(CUSTOM_SECTION_PREFIX, docId, scope));
}

export function saveCustomSections(docId: string, data: CustomSectionMap, scope?: PersistenceScope): void {
  publishSections(documentKey(CUSTOM_SECTION_PREFIX, docId, scope), data);
}

export function useCustomSections(docId: string) {
  const { scope } = useTidySettingsStore();
  const scopeKey=documentKey(CUSTOM_SECTION_PREFIX, docId, scope);
  const subscribe = useCallback((changed: () => void) => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== null && event.key !== scopeKey) return;
      const next = readSections(scopeKey);
      if (JSON.stringify(next) !== JSON.stringify(sectionSnapshot(scopeKey))) customSectionSnapshots.set(scopeKey, next);
      changed();
    };
    customSectionEvents.addEventListener(scopeKey, changed);
    globalThis.addEventListener?.('storage', onStorage);
    return () => {
      customSectionEvents.removeEventListener(scopeKey, changed);
      globalThis.removeEventListener?.('storage', onStorage);
    };
  }, [scopeKey]);
  const snapshot = useCallback(() => sectionSnapshot(scopeKey), [scopeKey]);
  const data = useSyncExternalStore(subscribe, snapshot, snapshot);
  const update = useCallback((transform: (value: CustomSectionMap) => CustomSectionMap) => {
    publishSections(scopeKey, transform(sectionSnapshot(scopeKey)));
  }, [scopeKey]);
  const assignSection = useCallback((entryId: string, sectionName: string | null) => {
    update((prev) => {
      const assignments = { ...prev.assignments };
      if (sectionName === null || sectionName.trim() === '') delete assignments[entryId];
      else Object.defineProperty(assignments, entryId, { value: sectionName.trim(), enumerable: true, configurable: true, writable: true });
      return { ...prev, assignments };
    });
  }, [update]);
  const assignIfCurrent=useCallback((entryId:string,previous:string|undefined,sectionName:string|null)=>{
    update(prev=>{
      if(assignedSection(prev.assignments,entryId)!==previous)return prev;
      const assignments={...prev.assignments};
      if(sectionName===null)delete assignments[entryId];
      else Object.defineProperty(assignments,entryId,{value:sectionName,enumerable:true,configurable:true,writable:true});
      return {...prev,assignments};
    });
  },[update]);
  const setSectionOrder = useCallback((order: string[]) => {
    update((prev) => ({ ...prev, sectionOrder: [...order] }));
  }, [update]);
  const renameSection = useCallback((key:string, name:string|null) => {
    update(previous=>({...previous,assignments:renameCustomSection(previous.assignments,key,name)}));
  },[update]);
  return { scopeKey, assignments: data.assignments, sectionOrder: data.sectionOrder, assignSection, assignIfCurrent, setSectionOrder, renameSection };
}

const PINS_STORAGE_PREFIX = 'tidy5e:projeto-rpg:pins';

export interface SheetPin {
  id: string;
  kind: 'attack' | 'item' | 'spell' | 'feature' | 'custom';
  label: string;
  subtitle?: string;
  badge?: string;
}

function isPin(value: unknown): value is SheetPin {
  if (!value || typeof value !== 'object') return false;
  const pin = value as Partial<SheetPin>;
  return typeof pin.id === 'string' && typeof pin.label === 'string' &&
    ['attack', 'item', 'spell', 'feature', 'custom'].includes(pin.kind ?? '') &&
    (pin.subtitle === undefined || typeof pin.subtitle === 'string') &&
    (pin.badge === undefined || typeof pin.badge === 'string');
}

function readPins(key: string): SheetPin[] {
  const value = readJson(key);
  return Array.isArray(value) ? value.filter(isPin) : [];
}

export function loadSheetPins(docId: string, scope?: PersistenceScope): SheetPin[] {
  return readPins(documentKey(PINS_STORAGE_PREFIX, docId, scope));
}

export function useSheetPins(docId: string) {
  const { scope } = useTidySettingsStore();
  const [pins, update] = useDocumentState(documentKey(PINS_STORAGE_PREFIX, docId, scope), readPins);
  const togglePin = useCallback((pin: SheetPin) => {
    update((prev) => prev.some((p) => p.id === pin.id) ? prev.filter((p) => p.id !== pin.id) : [...prev, pin]);
  }, [update]);
  const reorderPins = useCallback((order: SheetPin[]) => {
    update(() => [...order]);
  }, [update]);
  const isPinned = useCallback((id: string) => pins.some((p) => p.id === id), [pins]);
  return { pins, togglePin, reorderPins, isPinned };
}

export function useExpansionTracker(scopeKey: string) {
  const store = useTidySettingsStore();
  const [all] = useTidySetting('sectionExpansionState');
  const expanded = Object.hasOwn(all, scopeKey) ? all[scopeKey] ?? {} : {};
  const isExpanded = useCallback((key: string, defaultOpen = true) =>
    Object.hasOwn(expanded, key) ? expanded[key] ?? defaultOpen : defaultOpen, [expanded]);
  const update = useCallback((transform: (prev: Record<string, boolean>) => Record<string, boolean>) => {
    const current = store.get('sectionExpansionState');
    const prev = Object.hasOwn(current, scopeKey) ? current[scopeKey] ?? {} : {};
    store.set('sectionExpansionState', { ...current, [scopeKey]: transform(prev) });
  }, [store, scopeKey]);
  const toggle = useCallback((key: string, defaultOpen = true) => {
    update((prev) => ({ ...prev, [key]: !(Object.hasOwn(prev, key) ? prev[key] ?? defaultOpen : defaultOpen) }));
  }, [update]);
  const expandAll = useCallback((keys: readonly string[]) => {
    update((prev) => ({ ...prev, ...Object.fromEntries(keys.map((key) => [key, true])) }));
  }, [update]);
  const collapseAll = useCallback((keys: readonly string[]) => {
    update((prev) => ({ ...prev, ...Object.fromEntries(keys.map((key) => [key, false])) }));
  }, [update]);
  return { isExpanded, toggle, expandAll, collapseAll };
}
