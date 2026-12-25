/**
 * Standalone entry point for the `projeto_rpg` adaptation of Tidy 5e Sheets (Quadrone).
 *
 * Exports all ported Quadrone React sheets:
 * - `TidyCharacterSheet` (+ `TidyHeader`, `TidySidebar`, 6 tabs)
 * - `TidyNpcSheet`
 * - `TidyItemSheet` (all 13 Quadrone item subtypes)
 * - `TidyContainerSheet`
 * - `TidyGroupSheet`
 * - `TidyEncounterSheet`
 * - `TidyVehicleSheet`
 * - `TidyFactionSheet`
 * - `TidyActorLimitedSheet`
 * - `SheetWindow` (shared Quadrone ApplicationV2 shell)
 *
 * Plus the Foundry-free API & bridge layer:
 * - `ProjetoRpgTidyApi` / `tidy5eProjetoRpgApi` (replacement for `Tidy5eSheetsApi`)
 * - `FoundryBridgeAdapter` (replacement for `FoundryAdapter`)
 * - `ProjetoRpgHostBridge` & `createWindowVttBridge` (`window.vtt` IPC contract)
 * - Pure adapter & pt-BR label helpers (`adapter.ts`, `labels.ts`)
 */

export {
  TidyCharacterSheet,
  type TidyCharacterSheetProps,
} from './TidyCharacterSheet';
export { TidyHeader } from './TidyHeader';
export { TidySidebar } from './TidySidebar';
export { itemDescriptionChatMessage, itemSheetChatMessage } from './features/item-description-chat';
export { ToolCheckDialog } from './components/ToolCheckDialog';
export { ActionsTab } from './tabs/ActionsTab';
export { AttributesTab } from './tabs/AttributesTab';
export { BastionTab, type BastionFacility } from './tabs/BastionTab';
export { BiographyTab } from './tabs/BiographyTab';
export { EffectsTab } from './tabs/EffectsTab';
export { FeaturesTab } from './tabs/FeaturesTab';
export { InventoryTab } from './tabs/InventoryTab';
export { JournalTab, type JournalEntry } from './tabs/JournalTab';
export { SpellbookTab } from './tabs/SpellbookTab';

export { SheetWindow, type SheetWindowProps } from './sheets/SheetWindow';
export { TidyNpcSheet, type TidyNpcSheetProps } from './sheets/TidyNpcSheet';
export type { NpcCombatActions, NpcCombatActionRequest } from './components/NpcStatblockTables';
export type { NpcFormControls, NpcFormControlRequest } from './components/NpcFormControl';
export { TidyItemSheet, type TidyItemSheetProps } from './sheets/TidyItemSheet';
export type { TidyItemDefinitionCommit, TidyItemDefinitionRevision, TidyItemDefinitionSaveRequest, TidyItemDefinitionSaveResult } from './sheets/item-definition-save';
export {
  ITEM_SUBTYPE_FIELDS,
  ItemSubtypeDetails,
  type ItemDetailFieldSpec,
  type ItemSubtypeDetailsProps,
} from './sheets/item/ItemSubtypeDetails';
export { TidyContainerSheet, type TidyContainerSheetProps } from './sheets/TidyContainerSheet';
export { TidyGroupSheet, type TidyGroupSheetProps } from './sheets/TidyGroupSheet';
export { TidyEncounterSheet, type TidyEncounterSheetProps } from './sheets/TidyEncounterSheet';
export { TidyVehicleSheet, type TidyVehicleSheetProps } from './sheets/TidyVehicleSheet';
export { TidyFactionSheet, type TidyFactionSheetProps } from './sheets/TidyFactionSheet';
export { TidyActorLimitedSheet, type TidyActorLimitedSheetProps } from './sheets/TidyActorLimitedSheet';

export {
  DocumentSheetDialog,
  JournalEntryDialog,
  MaxPreparedSpellsDialog,
  SectionSelectorDialog,
  type DocumentSheetDialogProps,
} from './applications/Dialogs';
export { ChooseOneDialog, ChooseMultipleDialog, type ChoiceOption } from './applications/ChoiceDialogs';
export {
  TidySheetSettingsDialog,
  TidyWorldSettingsDialog,
  type TidySheetSettingsDialogProps,
  type WorldSettingsProps,
} from './applications/SettingsDialogs';

export {
  ProjetoRpgTidyApi,
  tidy5eProjetoRpgApi,
  useTidyExtensions,
  type ProjetoRpgContentDefinition,
  type ProjetoRpgHeaderControl,
  type ProjetoRpgSheetConfig,
  type ProjetoRpgTabDefinition,
} from './ProjetoRpgTidyApi';

export { FoundryBridgeAdapter } from './FoundryBridgeAdapter';

export {
  TidyThemeEngine,
  tidyThemeEngine,
  useTidyTheme,
} from './theme/engine';
export { ThemeStylesProvider } from './theme/styles-provider';
export { ThemeImportService } from './theme/import-service';
export {
  BASE_CARD_COLOR,
  BASE_THEME_FOREGROUNDS,
  TEXT_COLOR_DARK,
  TEXT_COLOR_LIGHT,
  THEME_CLASS_DARK,
  THEME_CLASS_LIGHT,
  checkContrastBoth,
  deriveDarkerAccent,
  getColorWithContrast,
  getForegroundAtContrast,
  type ContrastLevel,
  type ContrastOptions,
  type ContrastResult,
  type ThemeVariant,
} from './theme/color-functions';
export type {
  ThemeBundle,
  ThemeColorSetting,
  ThemeData,
  ThemeDataV1,
  ThemeDataV2,
  ThemeDataV3,
  ThemeDocumentTarget,
  ThemeQuadroneStyleDeclaration,
  ThemeQuadroneStyleRule,
  ThemeSettings,
  ThemeSettingsConfigurationOptions,
  WorldThemeSetting,
  WorldThemesSetting,
} from './theme/types';

export {
  DEFAULT_TIDY_SETTINGS,
  TidySettingsStore,
  tidySettingsStore,
  TidySettingsScope,
  useTidySettingsStore,
  useTidySetting,
  useTidySettings,
} from './settings/store';
export type {
  CharacterSheetTabOrganization,
  GlobalCustomSectionSetting,
  GlobalCustomSectionSheetFilters,
  HeaderControlConfiguration,
  InlineActivitiesPosition,
  SheetHeaderControlConfiguration,
  SheetTabConfigEntry,
  SheetTabsConfiguration,
  TabConfiguration,
  TidySettingKey,
  TidySettingsState,
  TidySettingsStorage,
} from './settings/types';

export {
  TidyContextMenuProvider,
  useTidyContextMenu,
  type ContextMenuItem,
} from './context-menu/FloatingContextMenu';
export { TidyMenuButton } from './context-menu/TidyMenuButton';
export {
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

export { TidyTooltip, type TidyTooltipProps } from './tooltips/TooltipPortal';
export {
  AttunementSummaryTooltip,
  ContainerCapacityTooltip,
  GroupAbilityTooltip,
  GroupMemberHpTooltip,
  GroupSkillTooltip,
  GroupToolTooltip,
  GroupTraitTooltip,
  ListItemsTooltip,
  OccupantSummaryTooltip,
  WeightDistributionTooltip,
} from './tooltips/QuadroneTooltips';

export {
  CollapsibleSection,
  FiligreeDivider,
  InlineDrawer,
  MeterBar,
  PillList,
  PinCard,
  PipTracker,
  SearchActionBar,
  TidyToggle,
  useResizeWidth,
} from './components/QuadronePrimitives';

export {
  applyTableFiltersAndSort,
  cycleTriState,
  useTableFilterSort,
  type FilterDefinition,
  type SortMode,
  type SortOption,
  type TriStateFilter,
} from './features/filtering';
export {
  loadCustomSections,
  loadSheetPins,
  resolveVisibleColumns,
  saveCustomSections,
  useCustomSections,
  useExpansionTracker,
  useSheetPins,
  type ColumnSpec,
  type CustomSectionMap,
  type SheetPin,
} from './features/sections-and-columns';
export {
  TIDY_DRAG_MIME,
  createDragHandlers,
  createDropZoneHandlers,
  parseDragPayload,
  reorderArray,
  serializeDragPayload,
  type TidyDragPayload,
} from './features/drag-and-drop';

export {
  EMPTY_BIO_STUB,
  buildAbilities,
  buildSenses,
  buildSkills,
  buildSpeeds,
  buildSubtitleClasses,
  computeHitDiceSummary,
  computeHpSummary,
  createDefaultRoller,
  createTidyActions,
  resolveCharacterPortrait,
  resolveHeaderMetadata,
  splitModifier,
} from './adapter';

export {
  ABILITIES,
  ABILITY_LABEL,
  CONDITION_LABEL,
  DAMAGE_LABEL,
  MAX_EXHAUSTION_LEVEL,
  SENSE_LABEL,
  SIZE_LABEL,
  SKILL_LABEL,
  SKILLS,
  TABLE_CONDITIONS,
  availableHitDice,
  combatantOptions,
  conditionLabel,
  currentHitPoints,
  damageLabel,
  formatVisionSummary,
  humanizeId,
  isTableCondition,
  nameOf,
  senseLabel,
  signed,
  sizeLabel,
} from './labels';

export type {
  ModifierParts,
  PortraitShape,
  SheetDetail,
  TidyAbilityEntry,
  TidyBiographyStub,
  TidyBuiltInTabId,
  TidyCharacterContext,
  TidyClassSubtitleEntry,
  TidyHostSlots,
  TidySheetActions,
  TidySidebarTabId,
  TidySkillEntry,
  TidySpeedSenseEntry,
  TidyTabId,
  TidyTheme,
} from './types';

export {
  createWindowVttBridge,
  type Ability,
  type ActiveCondition,
  type CharacterSheetView,
  type Condition,
  type ConditionState,
  type CreatureAction,
  type CreatureData,
  type CreatureSpeed,
  type CreatureTrait,
  type Currency,
  type DamageType,
  type DeathSaves,
  type HeldInspirationState,
  type InventoryLine,
  type InventoryLoad,
  type InventoryContainerView,
  type InventoryLocation,
  type IpcError,
  type IpcResult,
  type MonsterBlockView,
  type MonsterSpellEntry,
  type MonsterUseLimit,
  type ProjetoRpgDerivedSheet,
  type ProjetoRpgHostBridge,
  type ProjetoRpgIntent,
  type Role,
  type RollState,
  type Roller,
  type Sense,
  type SessionCharacter,
  type BiographyField,
  type BiographyEdit,
  type CharacterBiography,
  type BastionRecord,
  type BastionOrder,
  type BastionFacilityRecord,
  type BastionFacilityDetails,
  type BastionTemplate,
  type BastionTemplateDetails,
  type BastionReward,
  type CharacterJournalEntry,
  type JournalDraft,
  type JournalVisibility,
  type SessionState,
  type SessionToken,
  type SheetRollTarget,
  type NpcRollTarget,
  type NpcRollRequest,
  type NpcRollPreview,
  type Size,
  type Skill,
  type Stat,
  type StatPart,
  type TableCondition,
  type TableView,
  type TidyActorLimitedData,
  type TidyContainerItem,
  type TidyContainerSheetData,
  type TidyEncounterMember,
  type TidyEncounterSheetData,
  type TidyFactionMember,
  type TidyFactionSheetData,
  type TidyGroupAbility,
  type TidyGroupSkill,
  type TidyGroupTrait,
  type TidyGroupTraitKind,
  type TidyGroupTravel,
  type TidyGroupBastion,
  type TidyGroupBastionFacility,
  type TidyBastionOccupancy,
  type TidyGroupMember,
  type TidyGroupSheetData,
  type TidyItemActivity,
  type TidyActivityUses,
  type TidyActivityConfiguration,
  type TidyActivityRollConfiguration,
  type TidySpecialActivityConfiguration,
  type TidyCreatureProfile,
  type TidyActivityRollPart,
  type TidyActivityDC,
  type TidyItemAdvancement,
  type TidyAdvancementConfiguration,
  type TidyAdvancementSpellConfiguration,
  type TidyItemEffect,
  type TidyEffectConfiguration,
  type TidyEffectChange,
  type TidyItemSheetData,
  type TidyItemSubtype,
  type TidyVehiclePassenger,
  type TidyVehicleSheetData,
  type TidyVehicleStation,
  type VisionProfile,
  type WeaponAttack,
} from './host-api';

export { scopedStorageKey, type PersistenceScope } from './persistence-scope';

export { CompendiumBrowser } from './components/CompendiumBrowser';
export { AdjustmentPanel } from './components/AdjustmentPanel';
export type { CompendiumItem, CompendiumSelection, CompendiumOption } from './compendium';

export type { GroupBastionActions } from './sheets/GroupBastionsTab';
export type { GroupBastionCancelRequest } from './sheets/group-bastions';
export type { GroupPresentationActions } from './sheets/GroupPresentation';
export type { GroupPresentationField, GroupPresentationUpdate } from './sheets/group-presentation';

export type { GroupRollTarget, GroupRollRequest } from './sheets/group-rolls';

export { HOST_INVENTORY_DRAG_MIME, parseHostInventoryDrag, writeHostInventoryDrag, type HostInventoryDrag } from './features/host-inventory-drag';

export type { ProjetoRpgSectionCommand, ProjetoRpgSectionCommandContext, CharacterSectionCommandTab } from './extensions/section-commands';

export type { ProjetoRpgRowCommand, ProjetoRpgRowCommandContext, ProjetoRpgRowCommandPlacement } from './extensions/row-commands';

export type { ProjetoRpgExtensionLifetime, ProjetoRpgOnExtensionVisible } from './extensions/extension-lifetime';
