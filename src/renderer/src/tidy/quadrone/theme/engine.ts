import { useEffect, useState } from 'react';
import { scopedStorageKey, type PersistenceScope } from '../persistence-scope';
import { useTidySetting, useTidySettingsStore } from '../settings/store';
import type { PortraitShape } from '../types';
import { ThemeStylesProvider } from './styles-provider';
import { isThemeRecord, validateThemeSettings, validateWorldTheme } from './validation';
import type {
  ThemeDocumentTarget,
  ThemeQuadroneStyleDeclaration,
  ThemeSettings,
  ThemeSettingsConfigurationOptions,
  WorldThemeSetting,
  WorldThemesSetting,
} from './types';

const WORLD_THEMES_STORAGE_KEY = 'tidy5e:projeto-rpg:world-themes';
const SHEET_THEME_PREFIX = 'tidy5e:projeto-rpg:sheet-theme';

const DEFAULT_ITEM_RARITIES = [
  'common',
  'uncommon',
  'rare',
  'veryrare',
  'legendary',
  'artifact',
] as const;

const DEFAULT_SPELLCASTING_METHODS = [
  'spell',
  'pact',
  'atwill',
  'innate',
  'ritual',
  'always',
] as const;

type ThemeListener = (docId?: string) => void;

function themeKey(namespace: string, scope?: PersistenceScope, id?: string): string {
  return scope ? scopedStorageKey(namespace, scope, ...(id === undefined ? [] : [id])) : id === undefined ? namespace : `${namespace}:${id}`;
}

/**
 * Foundry-free 1-to-1 port of Tidy 5e's Theme 3.0 runtime engine (`src/theme/theme.ts`).
 *
 * Manages:
 * - World themes & per-sheet theme overrides (persisted in localStorage or host storage)
 * - Live `<style id="tidy5e-sheets-quadrone-theme-settings">` stylesheet injection
 * - Rarity & spellcasting CSS variable mappings
 * - External/detached stylesheet synchronization
 */
export class TidyThemeEngine {
  static readonly DEFAULT_ACCENT_COLOR = 'rgb(116, 27, 43)';
  static readonly DEFAULT_PORTRAIT_SHAPE: PortraitShape = 'round';
  static readonly TAG_ID = 'tidy5e-sheets-quadrone-theme-settings';

  private static _instance: TidyThemeEngine | undefined;
  private readonly listeners = new Set<ThemeListener>();
  private readonly externalStylesheets = new Set<CSSStyleSheet>();
  private readonly declarationsByScope = new Map<string, ThemeQuadroneStyleDeclaration[]>();
  private initialized = false;

  static getInstance(): TidyThemeEngine {
    TidyThemeEngine._instance ??= new TidyThemeEngine();
    return TidyThemeEngine._instance;
  }

  static getDefaultThemeSettings(
    alternateDefaults: Partial<ThemeSettings> = {},
  ): ThemeSettings {
    return {
      accentColor: TidyThemeEngine.DEFAULT_ACCENT_COLOR,
      useBasicTheme: false,
      useHeaderBackground: true,
      headerColor: '',
      actorHeaderBackground: '',
      headerBackgroundColor: '',
      itemSidebarBackground: '',
      portraitShape: undefined,
      rarityColors: {},
      spellPreparationMethodColors: {},
      ...alternateDefaults,
    };
  }

  static getActorPortraitShapes(): readonly PortraitShape[] {
    return ['round', 'transparent', 'square', 'full', 'token'];
  }

  ensureInitialized(): void {
    if (this.initialized) return;
    this.initialized = true;
    this.applyWorldTheme();
  }

  // --- World Themes Persistence ---

  getWorldThemes(scope?: PersistenceScope): WorldThemesSetting {
    try {
      const raw = globalThis.localStorage?.getItem(themeKey(WORLD_THEMES_STORAGE_KEY, scope));
      if (!raw) return {};
      const parsed: unknown = JSON.parse(raw);
      if (!isThemeRecord(parsed)) return {};
      return Object.fromEntries(Object.entries(parsed)
        .filter(([, value]) => isThemeRecord(value))
        .map(([id, value]) => [id, validateWorldTheme(value, {
          id, name: '', isWorldDefault: false, sort: 0, settings: {}, filterMode: 'basic',
        })]));
    } catch {
      return {};
    }
  }

  saveWorldThemes(themes: WorldThemesSetting, scope?: PersistenceScope): void {
    try {
      globalThis.localStorage?.setItem(themeKey(WORLD_THEMES_STORAGE_KEY, scope), JSON.stringify(themes));
    } catch {
      // Ignore storage quota errors
    }
    this.applyWorldTheme(scope);
    this.notify();
  }

  upsertWorldTheme(theme: WorldThemeSetting, scope?: PersistenceScope): void {
    const all = this.getWorldThemes(scope);
    all[theme.id] = theme;
    this.saveWorldThemes(all, scope);
  }

  removeWorldTheme(themeId: string, scope?: PersistenceScope): void {
    const all = this.getWorldThemes(scope);
    delete all[themeId];
    this.saveWorldThemes(all, scope);
  }

  getWorldTheme(doc?: ThemeDocumentTarget, scope = doc?.scope): ThemeSettings {
    const themes = Object.values(this.getWorldThemes(scope)).sort((a, b) => a.sort - b.sort);
    const defaultEntry = themes.find((t) => t.isWorldDefault);
    const worldDefault = TidyThemeEngine.getDefaultThemeSettings(defaultEntry?.settings);

    if (!doc) return worldDefault;

    for (const entry of themes) {
      // Foundry filters cannot be evaluated in the standalone host. A filtered
      // import must not silently become an unrestricted theme.
      if (entry.isWorldDefault || entry.filterMode === 'advanced' || entry.filter) continue;
      if (
        entry.documentNames &&
        entry.documentNames.length > 0 &&
        (!doc.documentName || !entry.documentNames.includes(doc.documentName))
      ) {
        continue;
      }
      if (entry.types && entry.types.length > 0 && (!doc.type || !entry.types.includes(doc.type))) {
        continue;
      }
      return mergeThemeSettings(worldDefault, entry.settings);
    }

    return worldDefault;
  }

  // --- Per-Sheet Theme Persistence ---

  getRawSheetThemeSettings(docId: string, scope?: PersistenceScope): Partial<ThemeSettings> {
    try {
      const raw = globalThis.localStorage?.getItem(themeKey(SHEET_THEME_PREFIX, scope, docId));
      if (!raw) return {};
      const parsed: unknown = JSON.parse(raw);
      return validateThemeSettings(parsed);
    } catch {
      return {};
    }
  }

  saveSheetThemeSettings(doc: ThemeDocumentTarget, settings: Partial<ThemeSettings>, inheritEmbedded=true): void {
    try {
      globalThis.localStorage?.setItem(themeKey(SHEET_THEME_PREFIX, doc.scope, doc.id), JSON.stringify(validateThemeSettings(settings)));
    } catch {
      // Ignore storage quota errors
    }
    this.applySheetTheme({ doc, inheritEmbedded });
    this.notify(doc.id);
  }

  clearSheetThemeSettings(doc: ThemeDocumentTarget): void {
    try {
      globalThis.localStorage?.removeItem(themeKey(SHEET_THEME_PREFIX, doc.scope, doc.id));
    } catch {
      // Ignore
    }
    this.declarationsByScope.delete(themeKey('sheet', doc.scope, doc.id));
    this.flushStylesheet();
    this.notify(doc.id);
  }

  getSheetThemeSettings(options: ThemeSettingsConfigurationOptions = {}): ThemeSettings {
    const scope = options.scope ?? options.doc?.scope;
    const applyWorld = options.applyWorldThemeSetting ?? true;
    let base = applyWorld
      ? this.getWorldTheme(options.doc, scope)
      : TidyThemeEngine.getDefaultThemeSettings(options.alternateDefaults);

    const parent=options.doc?.parent;
    const parentId=parent?.id??options.doc?.parentId;
    if(options.inheritEmbedded!==false&&parentId&&parentId!==options.doc?.id){
      // A complete parent target gets its own matched world theme, then its
      // local override. Legacy parentId callers retain raw-only inheritance.
      const inherited=parent?this.getSheetThemeSettings({doc:{...parent,scope},scope,applyWorldThemeSetting:applyWorld,alternateDefaults:options.alternateDefaults,inheritEmbedded:false}):this.getRawSheetThemeSettings(parentId,scope);
      base=mergeThemeSettings(base,inherited);
    }

    const sheetRaw = options.settingsOverride ?? (options.doc ? this.getRawSheetThemeSettings(options.doc.id, scope) : {});
    return mergeThemeSettings(base, validateThemeSettings(sheetRaw));
  }

  // --- Stylesheet Rendering ---

  applyWorldTheme(scope?: PersistenceScope): void {
    const settings = this.getWorldTheme(undefined, scope);
    const declarations = ThemeStylesProvider.create(settings, { scope });
    this.declarationsByScope.set(themeKey('world', scope), declarations);
    this.flushStylesheet();
  }

  applySheetTheme(options: ThemeSettingsConfigurationOptions): void {
    const settings = this.getSheetThemeSettings(options);
    const declarations = ThemeStylesProvider.create(settings, options);
    const scope = options.scope ?? options.doc?.scope;
    const key = themeKey('sheet', scope, options.idOverride ?? options.doc?.sheetElementId ?? options.doc?.id ?? '__world__');
    this.declarationsByScope.set(key, declarations);
    this.flushStylesheet();
  }

  releaseSheetElement(doc:ThemeDocumentTarget):void {
    if(!doc.sheetElementId)return;
    this.declarationsByScope.delete(themeKey('sheet',doc.scope,doc.sheetElementId));
    this.flushStylesheet();
  }

  buildCssText(): string {
    const lines: string[] = [];

    for (const rarity of DEFAULT_ITEM_RARITIES) {
      lines.push(`.tidy5e-sheet .rarity.${rarity} { --t5e-item-color: var(--t5e-color-rarity-${rarity}); }`);
    }
    for (const method of DEFAULT_SPELLCASTING_METHODS) {
      lines.push(
        `.tidy5e-sheet .method-${method} { --t5e-method-color: var(--t5e-color-spellcasting-${method}); }`,
      );
    }

    for (const declarations of this.declarationsByScope.values()) {
      for (const decl of declarations) {
        const body = decl.ruleset.map((r) => `${r.property}: ${r.value}`).join('; ');
        lines.push(`${decl.selector} { ${body}; }`);
      }
    }

    return lines.join('\n');
  }

  private flushStylesheet(): void {
    if (typeof document === 'undefined') return;
    const cssText = this.buildCssText();

    let styleTag = document.getElementById(TidyThemeEngine.TAG_ID) as HTMLStyleElement | null;
    if (!styleTag) {
      styleTag = document.createElement('style');
      styleTag.id = TidyThemeEngine.TAG_ID;
      document.head.appendChild(styleTag);
    }
    styleTag.textContent = cssText;

    for (const sheet of this.externalStylesheets) {
      sheet.replaceSync(cssText);
    }
  }

  subscribeStylesheet(stylesheet: CSSStyleSheet): void {
    stylesheet.replaceSync(this.buildCssText());
    this.externalStylesheets.add(stylesheet);
  }

  unsubscribeStylesheet(stylesheet: CSSStyleSheet): void {
    this.externalStylesheets.delete(stylesheet);
  }

  subscribe(listener: ThemeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(docId?: string): void {
    for (const listener of this.listeners) {
      listener(docId);
    }
  }
}

function mergeThemeSettings(
  base: ThemeSettings,
  override: Partial<ThemeSettings>,
): ThemeSettings {
  const clean: Partial<ThemeSettings> = {};
  for (const [k, v] of Object.entries(override)) {
    if (v !== undefined && v !== '') {
      (clean as Record<string, unknown>)[k] = v;
    }
  }
  return {
    ...base,
    ...clean,
    rarityColors: { ...base.rarityColors, ...(override.rarityColors ?? {}) },
    spellPreparationMethodColors: {
      ...base.spellPreparationMethodColors,
      ...(override.spellPreparationMethodColors ?? {}),
    },
  };
}

export const tidyThemeEngine = TidyThemeEngine.getInstance();

export function sheetStyleClasses(settings: Pick<ThemeSettings, 'useBasicTheme' | 'useHeaderBackground'>): string {
  const parchment = settings.useBasicTheme || !settings.useHeaderBackground;
  return `${parchment ? ' theme-parchment' : ''}${settings.useBasicTheme ? ' theme-basic' : ''}`;
}

/**
 * React hook that initializes Theme 3.0, applies per-document CSS custom properties,
 * and re-renders when world or per-sheet theme settings change.
 */
export function useTidyTheme(doc?: ThemeDocumentTarget): ThemeSettings {
  const { scope: contextScope } = useTidySettingsStore();
  const [inheritEmbedded]=useTidySetting('applyThemeToEmbeddedDocuments');
  const scope = doc?.scope ?? contextScope;
  const target = doc ? { ...doc, scope } : undefined;
  const identity = JSON.stringify([scope?.campaignId, scope?.playerId, doc?.id, doc?.documentName, doc?.type, doc?.parentId,doc?.parent?.id,doc?.parent?.documentName,doc?.parent?.type,doc?.sheetElementId,inheritEmbedded]);
  const [loaded, setLoaded] = useState(() => ({
    identity, settings: tidyThemeEngine.getSheetThemeSettings({ doc: target, scope, inheritEmbedded }),
  }));
  useEffect(() => {
    tidyThemeEngine.ensureInitialized();
    const refresh = () => {
      if (target) tidyThemeEngine.applySheetTheme({ doc: target, scope, inheritEmbedded });
      else tidyThemeEngine.applyWorldTheme(scope);
      setLoaded({ identity, settings: tidyThemeEngine.getSheetThemeSettings({ doc: target, scope, inheritEmbedded }) });
    };
    refresh();
    const unsubscribe=tidyThemeEngine.subscribe((changedDocId) => {
      if(!changedDocId||!target||changedDocId===target.id||(inheritEmbedded&&changedDocId===(target.parent?.id??target.parentId)))refresh();
    });
    return ()=>{unsubscribe();if(target?.sheetElementId)tidyThemeEngine.releaseSheetElement(target);};
  }, [identity]);
  return loaded.identity === identity ? loaded.settings : tidyThemeEngine.getSheetThemeSettings({ doc: target, scope, inheritEmbedded });
}
