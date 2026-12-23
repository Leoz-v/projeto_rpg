import type { AssetCategory, WorldLabAssetEntry } from '../render/assetManager';
import { classifyAmbientAnimation } from '../render/objectAnimator';
import { isWallDecorEntry } from '../render/wallDecoration';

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
  fx: 'FX',
};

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

export function tokenizeSearchQuery(search: string): string[] {
  return search
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((token) => token.length > 0);
}

export function matchesAssetSearch(entry: WorldLabAssetEntry, tokens: readonly string[]): boolean {
  if (tokens.length === 0) return true;
  const haystack = `${entry.name} ${entry.key} ${entry.pack} ${entry.category}`.toLowerCase();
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
