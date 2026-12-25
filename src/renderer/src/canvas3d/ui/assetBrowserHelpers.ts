import type { AssetCategory, WorldLabAssetEntry } from '../render/assetManager';
import { classifyAmbientAnimation } from '../render/objectAnimator';
import { isWallDecorEntry } from '../render/wallDecoration';
import { BUNDLED_MODEL_LABELS } from './bundledModelLabels';

export type AssetRoleFilter = 'ALL' | 'WALL' | 'ANIM';
export type AssetCategoryFilter = 'ALL' | AssetCategory;

export interface AssetFilterState {
  readonly pack: string;
  readonly category: AssetCategoryFilter;
  readonly role: AssetRoleFilter;
  readonly search: string;
}

export const ASSET_PAGE_SIZE = 80;
export const MAX_RECENT_ASSETS = 8;

const CATEGORY_ORDER: readonly AssetCategory[] = ['architecture', 'nature', 'prop', 'creature', 'fx'];

const CATEGORY_LABELS: Record<AssetCategory, string> = {
  architecture: 'Arq.',
  nature: 'Natureza',
  prop: 'Objeto',
  creature: 'Criatura',
  fx: 'Efeitos',
};

const CATEGORY_FULL_LABELS: Record<AssetCategory, string> = {
  architecture: 'Arquitetura', nature: 'Natureza', prop: 'Objeto', creature: 'Criatura', fx: 'Efeitos',
};

export function getCategoryLabel(category: AssetCategory): string {
  return CATEGORY_FULL_LABELS[category];
}

/** Traduz só o modelo original distribuído com o aplicativo. Não altera o catálogo
 * nem a heurística que usa nome/chave para reconhecer luzes, cavernas ou colisões. */
export function getAssetDisplayName(entry: WorldLabAssetEntry): string {
  const label = Object.hasOwn(BUNDLED_MODEL_LABELS, entry.key) ? BUNDLED_MODEL_LABELS[entry.key] : undefined;
  return entry.glbUrl.startsWith('vtt-3d://models/') && label && entry.name === label[0] ? label[1] : entry.name;
}

export function getAssetDisplayTitle(entry: WorldLabAssetEntry): string {
  const localized = getAssetDisplayName(entry);
  return localized === entry.name ? localized : localized + ' (' + entry.name + ')';
}

export function getCategoryShortLabel(category: AssetCategory): string {
  return CATEGORY_LABELS[category];
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeHexColor(value: string | undefined, fallback = '#ffffff'): string {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toLowerCase();
  }
  return fallback;
}

const normalizeSearch = (text: string): string => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('pt-BR');

export function tokenizeSearchQuery(search: string): string[] {
  return normalizeSearch(search)
    .trim()
    .split(/\s+/)
    .filter((token) => token.length > 0);
}

export function matchesAssetSearch(entry: WorldLabAssetEntry, tokens: readonly string[]): boolean {
  if (tokens.length === 0) return true;
  const haystack = normalizeSearch(`${entry.name} ${getAssetDisplayName(entry)} ${entry.key} ${entry.pack} ${entry.category} ${getCategoryLabel(entry.category)}`);
  return tokens.every((token) => haystack.includes(token));
}

export function filterCatalogAssets(
  entries: readonly WorldLabAssetEntry[],
  state: AssetFilterState
): WorldLabAssetEntry[] {
  const tokens = tokenizeSearchQuery(state.search);
  return entries.filter((entry) => {
    if (state.pack !== 'ALL' && entry.pack !== state.pack) return false;
    if (state.category !== 'ALL' && entry.category !== state.category) return false;
    if (state.role === 'WALL' && !isWallDecorEntry(entry)) return false;
    if (state.role === 'ANIM' && classifyAmbientAnimation(entry) === 'none') return false;
    if (!matchesAssetSearch(entry, tokens)) return false;
    return true;
  });
}

export function countAssetsByPack(entries: readonly WorldLabAssetEntry[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const entry of entries) {
    counts.set(entry.pack, (counts.get(entry.pack) ?? 0) + 1);
  }
  return counts;
}

export function getAvailableCategories(
  entries: readonly WorldLabAssetEntry[],
  packFilter: string
): AssetCategory[] {
  const present = new Set<AssetCategory>();
  for (const entry of entries) {
    if (packFilter !== 'ALL' && entry.pack !== packFilter) continue;
    present.add(entry.category);
  }
  return CATEGORY_ORDER.filter((cat) => present.has(cat));
}

export function getCycledAsset(
  filtered: readonly WorldLabAssetEntry[],
  currentKey: string | null | undefined,
  delta: -1 | 1
): { entry: WorldLabAssetEntry; index: number } | null {
  if (filtered.length === 0) return null;
  const currentIdx = currentKey ? filtered.findIndex((e) => e.key === currentKey) : -1;
  const index =
    currentIdx === -1
      ? delta > 0
        ? 0
        : filtered.length - 1
      : (currentIdx + delta + filtered.length) % filtered.length;
  const entry = filtered[index];
  return entry ? { entry, index } : null;
}

export function pushRecentAssetKey(
  recentKeys: readonly string[],
  key: string,
  maxItems = MAX_RECENT_ASSETS
): string[] {
  const next = [key, ...recentKeys.filter((k) => k !== key)];
  return next.slice(0, maxItems);
}

export function computeAnchoredScrollTop(
  prevScrollTop: number,
  prevAnchorOffsetTop: number | null,
  nextAnchorOffsetTop: number | null
): number {
  if (
    prevScrollTop <= 0 ||
    prevAnchorOffsetTop === null ||
    nextAnchorOffsetTop === null ||
    prevAnchorOffsetTop === nextAnchorOffsetTop
  ) {
    return Math.max(0, prevScrollTop);
  }
  return Math.max(0, prevScrollTop + (nextAnchorOffsetTop - prevAnchorOffsetTop));
}
