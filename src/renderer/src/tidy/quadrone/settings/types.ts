import type { TabPinPreference } from '../features/tab-pin-preferences';
import type { TidyTheme } from '../types';

export interface GlobalCustomSectionSheetFilters {
  [sheetType: string]: string[];
}

export interface GlobalCustomSectionSetting {
  section: string;
  showWhenEmpty: boolean;
  showWhenEmptyFilters: GlobalCustomSectionSheetFilters;
}

export type SheetTabConfigEntry = {
  key: string;
  order: number;
  show: boolean;
  visibilityLevel: number;
};

export type SheetTabsConfiguration = {
  tabs: Record<string, SheetTabConfigEntry>;
};

export type TabConfiguration = {
  [documentName: string]: {
    [documentType: string]: SheetTabsConfiguration;
  };
};

export type SheetHeaderControlConfiguration = {
  header: string[];
  menu: string[];
};

export type HeaderControlConfiguration = {
  [documentName: string]: {
    [documentType: string]: SheetHeaderControlConfiguration;
  };
};

export type InlineActivitiesPosition = 'top' | 'bottom';
export type CharacterSheetTabOrganization = 'default' | 'compact';

export interface TidySettingsState {
  colorScheme: TidyTheme;
  useContextMenu: boolean;
  defaultCharacterSheetTabs: string[];
  defaultNpcSheetTabs: string[];
  defaultGroupSheetTabs: string[];
  defaultEncounterSheetTabs: string[];
  tabConfiguration: TabConfiguration;
  /** Per-document presentation override, keyed by category, subtype and ID. */
  documentTabConfiguration: Record<string, SheetTabsConfiguration>;
  headerControlConfiguration: HeaderControlConfiguration;
  documentHeaderControlConfiguration: Record<string, SheetHeaderControlConfiguration>;
  useGroupSheetMemberSecurity: boolean;
  defaultDeathSaveRoll: 'normal' | 'advantage' | 'disadvantage';
  actionListLimitActionsToCantrips: boolean;
  actionListIncludeMinuteLongSpellsAsActions: boolean;
  actionListIncludeSpellsWithActiveEffects: boolean;
  actionListIncludeConsumables: boolean;
  itemIdentificationPermission: 'gm' | 'owner' | 'all';
  includeFlagsInSpellScrollCreation: boolean;
  applyThemeToEmbeddedDocuments: boolean;
  globalCustomSections: GlobalCustomSectionSetting[];
  inlineActivitiesPosition: InlineActivitiesPosition;
  enableBankedInspiration: boolean;
  bankedInspirationGmOnly: boolean;
  swapAbilityScoreAndBonus: boolean;
  /** Per-viewer, per-actor-type and primary-tab sidebar state. */
  /** Character sidebar choices, ordered enabled tabs, and last selection by actor. */
  characterSidebarTabs: Record<string, string[]>;
  /** Explicit per-character/tab pin overrides. Missing entries inherit favorites. */
  tabPinPreferences: Record<string, TabPinPreference[]>;
  characterSidebarSelection: Record<string, string>;
  characterSkillsExpanded: Record<string, boolean>;
  npcSkillsExpanded: Record<string, boolean>;
  sidebarExpansionState: Record<string, Record<string, boolean>>;
  sectionExpansionState: Record<string, Record<string, boolean>>;
  characterSheetTabOrganization: CharacterSheetTabOrganization;
  characterSheetTabAutomaticallyIncludeUsableItems: boolean;
  referenceTooltipCondition: boolean;
  referenceTooltipCreatureType: boolean;
  referenceTooltipFavorite: boolean;
  referenceTooltipSkill: boolean;
  referenceTooltipTool: boolean;
  referenceTooltipMastery: boolean;
  referenceTooltipProperty: boolean;
  performanceMode: number;
  debug: boolean;
  truesight: boolean;
}

export type TidySettingKey = keyof TidySettingsState;

export interface TidySettingsStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}
