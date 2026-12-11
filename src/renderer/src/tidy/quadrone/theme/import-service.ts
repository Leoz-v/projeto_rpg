import { CONSTANTS } from '../../constants';
import type { ThemeSettings, WorldThemeSetting } from './types';
import { isThemeRecord, validateThemeSettings, validateWorldTheme } from './validation';

function createRandomId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID().replaceAll('-', '').slice(0, 16);
  }
  return Math.random().toString(36).slice(2, 18);
}

/**
 * Foundry-free 1-to-1 port of `ThemeImportService`.
 * Supports `.tidy5e-theme` v1 (legacy CSS variable map), v2, v3, and `.tidy5e-themes` bundles.
 */
export class ThemeImportService {
  static readonly MIN_SUPPORTED_THEME_VERSION = 1;
  static readonly CURRENT_THEME_VERSION = 3;

  static parseThemeJson(jsonText: string, fallbackName = 'Imported Theme'): WorldThemeSetting | undefined {
    try {
      const parsed = JSON.parse(jsonText) as unknown;
      return ThemeImportService.mapThemeData(parsed, fallbackName);
    } catch {
      return undefined;
    }
  }

  static parseBundleJson(jsonText: string): WorldThemeSetting[] {
    try {
      const parsed = JSON.parse(jsonText) as unknown;
      if (!Array.isArray(parsed)) return [];
      const results: WorldThemeSetting[] = [];
      for (const entry of parsed) {
        const mapped = ThemeImportService.mapThemeData(entry);
        if (mapped) results.push(mapped);
      }
      return results;
    } catch {
      return [];
    }
  }

  static mapThemeData(data: unknown, fallbackName = ''): WorldThemeSetting | undefined {
    if (!isThemeRecord(data)) return undefined;
    const base: WorldThemeSetting = {
      documentNames: undefined,
      filter: undefined,
      filterMode: 'basic',
      id: createRandomId(),
      name: fallbackName,
      isWorldDefault: false,
      settings: {},
      sort: 0,
      types: undefined,
    };

    if (data.version === 1 && isThemeRecord(data.variables)) {
      return { ...base, settings: validateThemeSettings({
        accentColor: data.variables['--t5e-primary-accent-color'],
      }) };
    }

    if (data.version === 2) {
      return { ...base, settings: validateThemeSettings(data) };
    }

    if (data.version === 3) {
      return validateWorldTheme(data, base);
    }

    return undefined;
  }

  static serializeTheme(data: WorldThemeSetting | ThemeSettings): string {
    const wrapped: WorldThemeSetting =
      'settings' in data
        ? data
        : {
            filterMode: 'basic',
            id: createRandomId(),
            name: '',
            isWorldDefault: false,
            settings: data,
            sort: 1,
            documentNames: undefined,
            filter: undefined,
            types: undefined,
          };

    return JSON.stringify(
      { version: ThemeImportService.CURRENT_THEME_VERSION, ...wrapped },
      null,
      2,
    );
  }

  static serializeBundle(themes: readonly WorldThemeSetting[]): string {
    return JSON.stringify(
      themes.map((t) => ({ version: ThemeImportService.CURRENT_THEME_VERSION, ...t })),
      null,
      2,
    );
  }

  static async importFromFile(file: File): Promise<WorldThemeSetting | undefined> {
    const text = await file.text();
    const baseName = file.name.replace(/\.[^.]+$/, '');
    return ThemeImportService.parseThemeJson(text, baseName);
  }

  static async importBundleFromFile(file: File): Promise<WorldThemeSetting[]> {
    const text = await file.text();
    return ThemeImportService.parseBundleJson(text);
  }

  static downloadTheme(data: WorldThemeSetting | ThemeSettings, fileBase = 'theme'): void {
    const content = ThemeImportService.serializeTheme(data);
    triggerBrowserDownload(`${fileBase}${CONSTANTS.THEME_EXTENSION_WITH_DOT}`, content);
  }

  static downloadBundle(themes: readonly WorldThemeSetting[], fileBase = 'themes'): void {
    const content = ThemeImportService.serializeBundle(themes);
    triggerBrowserDownload(`${fileBase}${CONSTANTS.THEME_BUNDLE_EXTENSION_WITH_DOT}`, content);
  }
}

function triggerBrowserDownload(filename: string, text: string): void {
  if (typeof document === 'undefined') return;
  const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
