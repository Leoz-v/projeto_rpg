import type { PortraitShape } from '../types';
import type { PersistenceScope } from '../persistence-scope';

export type ThemeColorSetting = {
  /** Key of the configurable entity (e.g. `veryrare` for Very Rare item rarity). */
  key: string;
  /** Valid CSS color value. */
  value: string;
};

export type ThemeSettings = {
  accentColor: string;
  useBasicTheme: boolean;
  useHeaderBackground: boolean;
  headerColor: string;
  actorHeaderBackground: string;
  headerBackgroundColor: string;
  itemSidebarBackground: string;
  portraitShape: PortraitShape | undefined;
  rarityColors: Record<string, string>;
  spellPreparationMethodColors: Record<string, string>;
};

export type WorldThemeSetting = {
  id: string;
  name: string;
  isWorldDefault: boolean;
  documentNames?: string[];
  types?: string[];
  sort: number;
  settings: Partial<ThemeSettings>;
  filter?: string;
  filterMode: 'basic' | 'advanced';
};

export type WorldThemesSetting = Record<string, WorldThemeSetting>;

export type ThemeDataV1 = {
  version: 1;
  variables: Record<string, string>;
};

export type ThemeDataV2 = {
  version: 2;
} & Partial<ThemeSettings>;

export type ThemeDataV3 = {
  version: 3;
} & Partial<WorldThemeSetting>;

export type ThemeData = ThemeDataV1 | ThemeDataV2 | ThemeDataV3;

export type ThemeBundle = ThemeDataV3[];

export type ThemeQuadroneStyleRule = {
  property: string;
  value: string;
};

export type ThemeQuadroneStyleDeclaration = {
  selector: string;
  ruleset: ThemeQuadroneStyleRule[];
  identifier: string;
};

/**
 * Lightweight Foundry-free descriptor for a document (Actor/Item/etc.) receiving
 * per-sheet or rule-matched Theme 3.0 styling.
 */
export interface ThemeDocumentTarget {
  /** Unique document ID (e.g. characterId, tokenId, itemId). */
  id: string;
  /** Campaign and viewer identity for theme persistence and rendering. */
  scope?: PersistenceScope;
  /** Document category (`Actor` | `Item` | `Container` | `Group` | `Encounter` | `Vehicle` | `Faction`). */
  documentName?: string;
  /** Document subtype (`character`, `npc`, `weapon`, `spell`, etc.). */
  type?: string;
  /** Optional parent document ID for embedded document theme inheritance. */
  parentId?: string;
  /** Explicit same-scope parent metadata; never infer ownership from a definition ID. */
  parent?: EmbeddedThemeParent;
  /** Optional DOM element ID of the rendered sheet container. */
  sheetElementId?: string;
}

export type EmbeddedThemeParent = Pick<ThemeDocumentTarget,'id'|'documentName'|'type'>;
export type ThemeSettingsConfigurationOptions = {
  inheritEmbedded?: boolean;
  doc?: ThemeDocumentTarget;
  scope?: PersistenceScope;
  settingsOverride?: Partial<ThemeSettings>;
  idOverride?: string;
  applyWorldThemeSetting?: boolean;
  alternateDefaults?: Partial<ThemeSettings>;
};
