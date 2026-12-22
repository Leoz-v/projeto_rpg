import chroma from 'chroma-js';
import type { ThemeSettings, WorldThemeSetting } from './types';

export function isThemeRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isColor(value: unknown): value is string {
  return typeof value === 'string' &&
    (value === '' || (!/[;{}\\]/.test(value) && chroma.valid(value)));
}

function isResource(value: unknown): value is string {
  // These strings are inserted into quoted CSS url() values.
  return typeof value === 'string' && !/["\\\u0000-\u001f\u007f]/.test(value);
}

function colorMap(value: unknown): Record<string, string> {
  if (!isThemeRecord(value)) return {};
  return Object.fromEntries(Object.entries(value).filter(
    (entry): entry is [string, string] => /^[a-zA-Z0-9_-]+$/.test(entry[0]) && isColor(entry[1]),
  ));
}

export function validateThemeSettings(value: unknown): Partial<ThemeSettings> {
  if (!isThemeRecord(value)) return {};
  const result: Partial<ThemeSettings> = {};
  for (const key of ['accentColor', 'headerColor', 'headerBackgroundColor'] as const) {
    if (isColor(value[key])) result[key] = value[key];
  }
  for (const key of ['actorHeaderBackground', 'itemSidebarBackground'] as const) {
    if (isResource(value[key])) result[key] = value[key];
  }
  for (const key of ['useBasicTheme', 'useHeaderBackground'] as const) {
    if (typeof value[key] === 'boolean') result[key] = value[key];
  }
  const shape = value.portraitShape;
  if (shape === 'round' || shape === 'transparent' || shape === 'square' || shape === 'full' || shape === 'token') {
    result.portraitShape = shape;
  }
  if (isThemeRecord(value.rarityColors)) result.rarityColors = colorMap(value.rarityColors);
  if (isThemeRecord(value.spellPreparationMethodColors)) {
    result.spellPreparationMethodColors = colorMap(value.spellPreparationMethodColors);
  }
  return result;
}

export function validateWorldTheme(value: unknown, base: WorldThemeSetting): WorldThemeSetting {
  if (!isThemeRecord(value)) return base;
  const list = (entry: unknown): string[] | undefined =>
    Array.isArray(entry) ? entry.filter((item): item is string => typeof item === 'string') : undefined;
  return {
    ...base,
    id: typeof value.id === 'string' && value.id !== '' ? value.id : base.id,
    name: typeof value.name === 'string' ? value.name : base.name,
    isWorldDefault: typeof value.isWorldDefault === 'boolean' ? value.isWorldDefault : base.isWorldDefault,
    sort: typeof value.sort === 'number' && Number.isFinite(value.sort) ? value.sort : base.sort,
    documentNames: list(value.documentNames),
    types: list(value.types),
    filter: typeof value.filter === 'string' ? value.filter : undefined,
    filterMode: value.filterMode === 'advanced' ? 'advanced' : 'basic',
    settings: validateThemeSettings(value.settings),
  };
}
