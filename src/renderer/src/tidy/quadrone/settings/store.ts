import {validTabPinList} from '../features/tab-pin-preferences';
import { createContext, createElement, useContext, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { scopedStorageKey, type PersistenceScope } from '../persistence-scope';
import type {
  TidySettingKey,
  TidySettingsState,
  TidySettingsStorage,
} from './types';

const SETTINGS_STORAGE_KEY = 'tidy5e:projeto-rpg:settings:v1';

export const DEFAULT_TIDY_SETTINGS: TidySettingsState = {
  colorScheme: 'theme-dark',
  useContextMenu: true,
  defaultCharacterSheetTabs: [
    'actions',
    'inventory',
    'spellbook',
    'features',
    'effects',
    'biography',
  ],
  defaultNpcSheetTabs: ['statblock', 'inventory', 'spellbook', 'effects', 'biography'],
  defaultGroupSheetTabs: ['members', 'inventory', 'bastions', 'description'],
  defaultEncounterSheetTabs: ['members', 'combat', 'inventory', 'description'],
  tabConfiguration: {},
  documentTabConfiguration: {},
  headerControlConfiguration: {},
  documentHeaderControlConfiguration: {},
  useGroupSheetMemberSecurity: false,
  defaultDeathSaveRoll: 'normal',
  actionListLimitActionsToCantrips: false,
  actionListIncludeMinuteLongSpellsAsActions: true,
  actionListIncludeSpellsWithActiveEffects: true,
  actionListIncludeConsumables: true,
  itemIdentificationPermission: 'gm',
  includeFlagsInSpellScrollCreation: true,
  applyThemeToEmbeddedDocuments: true,
  globalCustomSections: [],
  inlineActivitiesPosition: 'top',
  enableBankedInspiration: false,
  bankedInspirationGmOnly: false,
  swapAbilityScoreAndBonus: false,
  characterSidebarTabs: {},
  tabPinPreferences: {},
  characterSidebarSelection: {},
  characterSkillsExpanded: {},
  npcSkillsExpanded: {},
  sidebarExpansionState: {},
  sectionExpansionState: {},
  characterSheetTabOrganization: 'default',
  characterSheetTabAutomaticallyIncludeUsableItems: true,
  referenceTooltipCondition: true,
  referenceTooltipCreatureType: true,
  referenceTooltipFavorite: true,
  referenceTooltipSkill: true,
  referenceTooltipTool: true,
  referenceTooltipMastery: true,
  referenceTooltipProperty: true,
  performanceMode: 2,
  debug: false,
  truesight: false,
};

type Listener = () => void;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string');
}
function isMapOf(value: unknown, validate: (entry: unknown) => boolean): boolean {
  return isRecord(value) && Object.values(value).every(validate);
}
function validSetting(key: TidySettingKey, value: unknown): boolean {
  switch (key) {
    case 'colorScheme': return value === 'theme-light' || value === 'theme-dark';
    case 'defaultDeathSaveRoll': return value === 'normal' || value === 'advantage' || value === 'disadvantage';
    case 'itemIdentificationPermission': return value === 'gm' || value === 'owner' || value === 'all';
    case 'inlineActivitiesPosition': return value === 'top' || value === 'bottom';
    case 'characterSheetTabOrganization': return value === 'default' || value === 'compact';
    case 'performanceMode': return typeof value === 'number' && Number.isSafeInteger(value);
    case 'characterSidebarTabs': return isMapOf(value, isStringList);
    case 'tabPinPreferences': return isMapOf(value, validTabPinList);
    case 'characterSidebarSelection': return isMapOf(value, (entry) => typeof entry === 'string');
    case 'npcSkillsExpanded':
    case 'characterSkillsExpanded': return isMapOf(value, (entry) => typeof entry === 'boolean');
    case 'sidebarExpansionState':
    case 'sectionExpansionState':
      return isMapOf(value, (scope) => isMapOf(scope, (entry) => typeof entry === 'boolean'));
    case 'documentHeaderControlConfiguration':
      return isMapOf(value, (entry) => isRecord(entry) && isStringList(entry.header) && isStringList(entry.menu));
    case 'headerControlConfiguration':
      return isMapOf(value, (doc) => isMapOf(doc, (entry) =>
        isRecord(entry) && isStringList(entry.header) && isStringList(entry.menu)));
    case 'documentTabConfiguration':
      return isMapOf(value, (entry) => isRecord(entry) && isMapOf(entry.tabs, (tab) =>
        isRecord(tab) && typeof tab.key === 'string' && typeof tab.order === 'number' && Number.isFinite(tab.order) &&
        typeof tab.show === 'boolean' && typeof tab.visibilityLevel === 'number' && Number.isFinite(tab.visibilityLevel)));
    case 'tabConfiguration':
      return isMapOf(value, (doc) => isMapOf(doc, (entry) =>
        isRecord(entry) && isMapOf(entry.tabs, (tab) =>
          isRecord(tab) && typeof tab.key === 'string' && typeof tab.order === 'number' && Number.isFinite(tab.order) &&
          typeof tab.show === 'boolean' && typeof tab.visibilityLevel === 'number' && Number.isFinite(tab.visibilityLevel))));
    case 'globalCustomSections':
      return Array.isArray(value) && value.every((entry) =>
        isRecord(entry) && typeof entry.section === 'string' &&
        typeof entry.showWhenEmpty === 'boolean' && isMapOf(entry.showWhenEmptyFilters, isStringList));
    default:
      return Array.isArray(DEFAULT_TIDY_SETTINGS[key]) ? isStringList(value) : typeof value === 'boolean';
  }
}

export function validatedSettings(value: unknown): Partial<TidySettingsState> {
  if (!isRecord(value)) return {};
  const entries = (Object.keys(DEFAULT_TIDY_SETTINGS) as TidySettingKey[])
    .filter((key) => Object.hasOwn(value, key) && validSetting(key, value[key]))
    .map((key) => [key, value[key]]);
  // Copy accepted JSON-shaped values so caller-owned drafts cannot mutate live state.
  return structuredClone(Object.fromEntries(entries)) as Partial<TidySettingsState>;
}

/**
 * Reactive, Foundry-free 1-to-1 port of Tidy 5e's SettingsProvider (`settings.svelte.ts`).
 * Uses `useSyncExternalStore` for zero-overhead React subscriptions and supports
 * custom storage backends (defaults to `localStorage`).
 */
export class TidySettingsStore {
  private static _instance: TidySettingsStore | undefined;
  private storage: TidySettingsStorage | undefined;
  private state: TidySettingsState;
  private readonly listeners = new Set<Listener>();

  private readonly storageKey: string;
  readonly scope: PersistenceScope | undefined;

  constructor(storage?: TidySettingsStorage, scope?: PersistenceScope) {
    this.scope = scope ? { ...scope } : undefined;
    this.storageKey = scope ? scopedStorageKey(SETTINGS_STORAGE_KEY, scope) : SETTINGS_STORAGE_KEY;
    try {
      this.storage = storage ?? globalThis.localStorage;
    } catch {
      this.storage = storage;
    }
    this.state = this.load();
  }

  static getInstance(): TidySettingsStore {
    TidySettingsStore._instance ??= new TidySettingsStore();
    return TidySettingsStore._instance;
  }

  setStorage(storage: TidySettingsStorage): void {
    this.storage = storage;
    this.state = this.load();
    this.notify();
  }

  getSnapshot = (): TidySettingsState => {
    return this.state;
  };

  get<K extends TidySettingKey>(key: K): TidySettingsState[K] {
    return this.state[key];
  }

  set<K extends TidySettingKey>(key: K, value: TidySettingsState[K]): void {
    this.update({ [key]: value } as Partial<TidySettingsState>);
  }

  update(patch: Partial<TidySettingsState>): void {
    const accepted = validatedSettings(patch);
    const changed = (Object.keys(accepted) as TidySettingKey[]).some(key => JSON.stringify(this.state[key]) !== JSON.stringify(accepted[key]));
    if (!changed) return;
    this.state = { ...this.state, ...accepted };
    this.persist();
    this.notify();
  }

  reset(): void {
    this.state = structuredClone(DEFAULT_TIDY_SETTINGS);
    this.persist();
    this.notify();
  }

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private load(): TidySettingsState {
    try {
      const raw = this.storage?.getItem(this.storageKey);
      if (!raw) return structuredClone(DEFAULT_TIDY_SETTINGS);
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed !== 'object' || parsed === null) {
        return structuredClone(DEFAULT_TIDY_SETTINGS);
      }
      return {
        ...structuredClone(DEFAULT_TIDY_SETTINGS),
        ...validatedSettings(parsed),
      };
    } catch {
      return structuredClone(DEFAULT_TIDY_SETTINGS);
    }
  }

  private persist(): void {
    try {
      this.storage?.setItem(this.storageKey, JSON.stringify(this.state));
    } catch {
      // Ignore storage quota errors
    }
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}

export const tidySettingsStore = TidySettingsStore.getInstance();

const SettingsContext = createContext(tidySettingsStore);
const scopedStores = new Map<string, TidySettingsStore>();

export function TidySettingsScope({ scope, children }: { scope: PersistenceScope; children: ReactNode }) {
  const { campaignId, playerId } = scope;
  const store = useMemo(() => {
    const key = scopedStorageKey(SETTINGS_STORAGE_KEY, { campaignId, playerId });
    let existing = scopedStores.get(key);
    if (!existing) {
      existing = new TidySettingsStore(undefined, { campaignId, playerId });
      scopedStores.set(key, existing);
    }
    return existing;
  }, [campaignId, playerId]);
  return createElement(SettingsContext.Provider, { value: store }, children);
}

export function useTidySettingsStore(): TidySettingsStore {
  return useContext(SettingsContext);
}

export function useTidySettings(): TidySettingsState {
  const store = useTidySettingsStore();
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
}

export function useTidySetting<K extends TidySettingKey>(
  key: K,
): [TidySettingsState[K], (value: TidySettingsState[K]) => void] {
  const store = useTidySettingsStore();
  const all = useTidySettings();
  return [
    all[key],
    (value) => {
      store.set(key, value);
    },
  ];
}
