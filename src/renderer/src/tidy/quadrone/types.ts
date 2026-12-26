import type { ReactNode } from 'react';
import type { BiographyEditor } from './biography';
import type { FoundryBridgeAdapter } from './FoundryBridgeAdapter';
import type { ProjetoRpgTidyApi } from './ProjetoRpgTidyApi';
import type {
  Ability,
  CharacterSheetView,
  InventoryLine,
  ProjetoRpgDerivedSheet,
  RollState,
  ProgressionSourceKind,
  Roller,
  SessionCharacter,
  Skill,
  Stat,
  TableView,
  TidyItemSheetData,
} from './host-api';

export type TidyBuiltInTabId =
  | 'actions'
  | 'attributes'
  | 'inventory'
  | 'spellbook'
  | 'features'
  | 'effects'
  | 'biography'
  | 'journal'
  | 'bastion';
export type TidyTabId = TidyBuiltInTabId | (string & {});
export type TidySidebarTabId = 'skills' | 'traits' | 'skills-and-traits' | 'favorites';
export type TidyTheme = 'theme-dark' | 'theme-light';
export type PortraitShape = 'round' | 'square' | 'transparent' | 'full' | 'token';

export type SheetDetail =
  | { title: string; stat: Stat; signedTotal: boolean }
  | { title: string; text: string };

export interface ModifierParts {
  sign: '+' | '-';
  value: string;
}

export interface TidyAbilityEntry {
  key: Ability;
  abbr: string;
  label: string;
  score: number;
  mod: ModifierParts;
  save: ModifierParts;
  saveProficient: boolean;
  stat: Stat;
  saveStat: Stat;
}

export interface TidySkillEntry {
  key: Skill;
  label: string;
  ability: Ability;
  abilityAbbr: string;
  proficiency: 'none' | 'half' | 'proficient' | 'expertise';
  modifier: ModifierParts;
  passive: number;
  stat: Stat;
}

export interface TidySpeedSenseEntry {
  key: string;
  label: string;
  value: number;
  units: string;
  stat?: Stat;
}

export interface TidyClassSubtitleEntry {
  classId: string;
  name: string;
  subclassName?: string;
  levels: number;
  spellcasting?: {
    ability: string;
    dc: number;
  };
}

export interface TidyBiographyStub {
  appearance: string;
  biography: string;
  trait: string;
  ideal: string;
  bond: string;
  flaw: string;
  alignment: string;
  gender: string;
  age: string;
  height: string;
  weight: string;
  eyes: string;
  skin: string;
  hair: string;
  faith: string;
}

export interface TidySheetActions {
  rename: (name: string) => Promise<string | null>;
  choosePortrait: () => Promise<string | null>;
  removePortrait: () => Promise<string | null>;
  remove: () => Promise<string | null>;
  applyHpValue: (rawInput: string) => Promise<string | null>;
  applyTempHp: (rawInput: string) => Promise<string | null>;
  /** Adds a removable adjustment to reach the requested derived maximum. */
  applyMaxHp: (rawInput: string) => Promise<string | null>;
  /** @deprecated Use applyMaxHp. */
  applyTempMaxStub: (rawInput?: string) => Promise<string | null>;
  setExhaustion: (level: number) => Promise<string | null>;
  setHeroicInspiration: (value: boolean) => Promise<string | null>;
  toggleCondition: (condition: string, active: boolean) => Promise<string | null>;
  setDeathSaves: (successes: number, failures: number) => Promise<string | null>;
  resetDeathSaves: () => Promise<string | null>;
  rollDeathSave: () => void;
  startRest: (kind: 'short' | 'long') => Promise<string | null>;
  toggleEquip: (instanceId: string, equipped: boolean) => Promise<string | null>;
  toggleAttune: (instanceId: string, attuned: boolean) => Promise<string | null>;
  setQuantity: (instanceId: string, quantity: number) => Promise<string | null>;
  readItem: (instanceId: string) => Promise<string | null>;
  removeItem: (instanceId: string) => Promise<string | null>;
  updateCurrency: (currency: SessionCharacter['inventory']['currency']) => Promise<string | null>;
  rollAbility: (ability: Ability) => void;
  rollSave: (ability: Ability) => void;
  rollSkill: (skill: Skill) => void;
  rollInitiative: () => void;
  rollConcentration: () => void;
}

/**
 * Optional host-injected UI slots allowing `projeto_rpg` (or any host app) to plug
 * its specialized sub-panels into the Tidy Quadrone sheet without creating circular
 * or relative-path dependencies inside `tidy-5e-sheets`.
 */
export interface ProgressionRequest {
  kind: ProgressionSourceKind;
  id: string;
  /** Open the host's explicit confirmation for a single adjacent level. */
  levelDelta?: -1 | 1;
}

/** Current authorized actor-effect summaries. IDs exclude the effect: prefix.
 * Inspect only: removal/expiry remains in the host effect panel. */
export interface TidyHostEffectFavorite {
  id: string;
  name: string;
  source?: string;
  duration?: string;
  description?: string;
}
export interface TidyHostSlots {
  /** Optional host-owned editor for sheet settings; no local mutation of derived rules. */
  characterSettings?: (props: { ctx: TidyCharacterContext; kind: 'traits' | 'spells' }) => ReactNode;
  actorEffectFavorites?: (props: { ctx: TidyCharacterContext }) => readonly TidyHostEffectFavorite[];
  abilityScoresEditor?: (props: {
    character: SessionCharacter;
    isGm: boolean;
    onDone: () => void;
  }) => ReactNode;
  rollToolbar?: (props: {
    ctx: TidyCharacterContext;
    targets: readonly { id: string; name: string }[];
  }) => ReactNode;
  deathSavesPanel?: (props: {
    ctx: TidyCharacterContext;
    currentHp: number;
    inCombat: boolean;
  }) => ReactNode;
  hitDiceControl?: (props: { ctx: TidyCharacterContext }) => ReactNode;
  resourcesControl?: (props: { ctx: TidyCharacterContext }) => ReactNode;
  heldInspiration?: (props: { ctx: TidyCharacterContext }) => ReactNode;
  featureUses?: (props: { ctx: TidyCharacterContext }) => ReactNode;
  /** Open only the explicitly selected Host activities, or native Wild Shape. */
  featureActivityOptions?: (props: { ctx: TidyCharacterContext; activityIds: readonly string[]; wildShape: boolean }) => ReactNode;
  canOpenWildShape?: (ctx: TidyCharacterContext) => boolean;
  /** Live, read-only Host previews; actions always revalidate on dispatch. */
  featureActivityAvailable?: (ctx: TidyCharacterContext, activityId: string) => boolean;
  wildShapeAvailable?: (ctx: TidyCharacterContext) => boolean;
  spellRowAvailable?: (ctx: TidyCharacterContext, row: { id: string; sourceKey?: string; sourceLabel?: string }) => boolean;
  saveEffectForm?: (props: {
    ctx: TidyCharacterContext;
    targets: readonly { id: string; name: string }[];
  }) => ReactNode;
  inventoryDrawer?: (props: { ctx: TidyCharacterContext }) => ReactNode;
  /** Host-owned storage, currency and nested inventory transfer controls. */
  inventoryContainers?: (props: { ctx: TidyCharacterContext }) => ReactNode;
  inventoryItemSheet?: (props: { ctx: TidyCharacterContext; line: InventoryLine; onClose: () => void }) => ReactNode;
  itemChargesControl?: (props: { ctx: TidyCharacterContext; line: InventoryLine }) => ReactNode;
  itemUseForm?: (props: {
    ctx: TidyCharacterContext;
    line: InventoryLine;
    onDone: () => void;
  }) => ReactNode;
  concentrationControl?: (props: { ctx: TidyCharacterContext }) => ReactNode;
  spellSlotsControl?: (props: { ctx: TidyCharacterContext }) => ReactNode;
  /** Optional authoritative compendium; only the host can grant a spell. */
  spellbookCatalog?: (props: { ctx: TidyCharacterContext; level: number; mode: 'browse' | 'grant'; onDone: () => void }) => ReactNode;
  canGrantSpell?: (ctx: TidyCharacterContext) => boolean;
  /** Exact Host adjustment UUID for a removable, independently granted spell. */
  removableSpellGrant?: (ctx: TidyCharacterContext, row: { id: string; sourceKey?: string; sourceLabel?: string }) => string | undefined;
  /** Optional spell selection opens the existing host casting workflow. */
  castSpellForm?: (props: { ctx: TidyCharacterContext; spellId?: string; sourceKey?: string | undefined; onDone?: () => void; onCancel?: () => void; onPendingChange?: (pending: boolean) => void }) => ReactNode;
  buildPanel?: (props: { ctx: TidyCharacterContext; progressionRequest?: ProgressionRequest; onProgressionRequestHandled?: (request: ProgressionRequest) => void; panelActive?: boolean }) => ReactNode;
  conditionsControl?: (props: {
    ctx: TidyCharacterContext;
    combatants: readonly { tokenId: string; name: string }[];
  }) => ReactNode;
  adjustments?: (props: { ctx: TidyCharacterContext }) => ReactNode;
}

export interface TidyCharacterContext {
  api: ProjetoRpgTidyApi;
  adapter: FoundryBridgeAdapter;
  slots: TidyHostSlots;
  view: TableView;
  character: SessionCharacter;
  sheetView: CharacterSheetView;
  sheet: ProjetoRpgDerivedSheet;
  ownerName: string;
  isGm: boolean;
  canEdit: boolean;
  unlocked: boolean;
  setUnlocked: (next: boolean) => void;
  /** Navigate to existing host-backed editors without creating duplicate panels. */
  selectTab?: (tab: TidyTabId) => void;
  progressionRequest?: ProgressionRequest;
  openProgression?: (request: ProgressionRequest) => void;
  onProgressionRequestHandled?: (request: ProgressionRequest) => void;
  theme: TidyTheme;
  setTheme: (next: TidyTheme) => void;
  portraitSrc: string | null;
  portraitShape: PortraitShape;
  setPortraitShape: (shape: PortraitShape) => void;
  showDeathSaves: boolean;
  setShowDeathSaves: (show: boolean) => void;
  hp: {
    value: number;
    max: number;
    temp: number;
    pct: number;
  };
  hd: {
    current: number;
    max: number;
    pct: number;
  };
  exhaustion: number;
  isConcentrating: boolean;
  concentrationSave: ModifierParts;
  initiative: ModifierParts;
  proficiencyBonus: ModifierParts;
  abilities: TidyAbilityEntry[];
  skills: TidySkillEntry[];
  speeds: TidySpeedSenseEntry[];
  senses: TidySpeedSenseEntry[];
  classes: TidyClassSubtitleEntry[];
  speciesName: string | null;
  backgroundName: string | null;
  sizeLabel: string | null;
  rolls: RollState;
  roller: Roller | undefined;
  actions: TidySheetActions;
  detail: SheetDetail | null;
  setDetail: (detail: SheetDetail | null) => void;
  openItemReference?: (item: TidyItemSheetData) => void;
  errorBanner: string | null;
  setErrorBanner: (msg: string | null) => void;
  favorites: ReadonlySet<string>;
  toggleFavorite: (id: string) => void;
  /** Local, scoped favorite ordering; optional for older integrations. */
  moveFavorite?: (id: string, targetId: string, position: 'before' | 'after') => void;
  biographyEditor?: BiographyEditor;
  /** @deprecated Local-only compatibility fields. */
  bioStub: TidyBiographyStub;
  setBioStubField: (field: keyof TidyBiographyStub, value: string) => void;
}
