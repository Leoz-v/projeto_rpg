import type { DerivedSheet, Stat } from 'rules-engine';
import type { Ability, Skill } from 'rules-engine/schemas';
import type { CharacterSheetView, TableView } from '../../../../shared/ipc';
import type { SessionCharacter } from '../../../../shared/protocol';
import type { RollState, Roller } from '../SheetRolls';

export type TidyTabId = 'actions' | 'inventory' | 'spellbook' | 'features' | 'effects' | 'biography';
export type TidySidebarTabId = 'skills' | 'traits' | 'favorites';
export type TidyTheme = 'theme-dark' | 'theme-light';
export type PortraitShape = 'round' | 'square' | 'transparent' | 'token';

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
  remove: () => Promise<string | null>;
  applyHpValue: (rawInput: string) => Promise<string | null>;
  applyTempHp: (rawInput: string) => Promise<string | null>;
  /** TODO(projeto_rpg): hp.change does not yet support tempmax overrides on characters. */
  applyTempMaxStub: () => Promise<string | null>;
  setExhaustion: (level: number) => Promise<string | null>;
  toggleCondition: (condition: string, active: boolean) => Promise<string | null>;
  setDeathSaves: (successes: number, failures: number) => Promise<string | null>;
  resetDeathSaves: () => Promise<string | null>;
  rollDeathSave: () => void;
  startRest: (kind: 'short' | 'long') => Promise<string | null>;
  toggleEquip: (instanceId: string, equipped: boolean) => Promise<string | null>;
  toggleAttune: (instanceId: string, attuned: boolean) => Promise<string | null>;
  setQuantity: (instanceId: string, quantity: number) => Promise<string | null>;
  removeItem: (instanceId: string) => Promise<string | null>;
  updateCurrency: (currency: SessionCharacter['inventory']['currency']) => Promise<string | null>;
  rollAbility: (ability: Ability) => void;
  rollSave: (ability: Ability) => void;
  rollSkill: (skill: Skill) => void;
  rollInitiative: () => void;
  rollConcentration: () => void;
}

export interface TidyCharacterContext {
  view: TableView;
  character: SessionCharacter;
  sheetView: CharacterSheetView;
  sheet: DerivedSheet;
  ownerName: string;
  isGm: boolean;
  canEdit: boolean;
  unlocked: boolean;
  setUnlocked: (next: boolean) => void;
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
  errorBanner: string | null;
  setErrorBanner: (msg: string | null) => void;
  favorites: ReadonlySet<string>;
  toggleFavorite: (id: string) => void;
  bioStub: TidyBiographyStub;
  setBioStubField: (field: keyof TidyBiographyStub, value: string) => void;
}
