import type { GroupedActiveEffects, VisualEffectEntry } from './active-effects-model';

export const EFFECT_COLUMNS = [{ key: 'source', label: 'Fonte', widthRems: 8 }, { key: 'duration', label: 'Duração', widthRems: 6 }] as const;
/** Upstream widths; reserve 10 rem for the primary cell. Duration has priority. */
export type EffectColumnKey = typeof EFFECT_COLUMNS[number]['key'];
export type EffectSectionKey = 'temporary' | 'passive' | 'inactive';
export interface EffectSectionPreference { collapsed: boolean; hidden: boolean; columns: EffectColumnKey[] }
export type EffectPreferences = Record<EffectSectionKey, EffectSectionPreference>;
export const defaultEffectPreferences = (): EffectPreferences => ({
  temporary: { collapsed: false, hidden: false, columns: ['source', 'duration'] },
  passive: { collapsed: false, hidden: false, columns: ['source', 'duration'] },
  inactive: { collapsed: false, hidden: false, columns: ['source', 'duration'] },
});
export function parseEffectPreferences(raw: string | null): EffectPreferences {
  const result = defaultEffectPreferences();
  if (!raw) return result;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object') return result;
    for (const key of ['temporary', 'passive', 'inactive'] as const) {
      const section = (value as Record<string, unknown>)[key];
      if (!section || typeof section !== 'object') continue;
      const fields = section as Record<string, unknown>;
      const columns = fields.columns;
      result[key] = { collapsed: fields.collapsed === true, hidden: fields.hidden === true,
        columns: Array.isArray(columns) ? EFFECT_COLUMNS.filter(c => columns.includes(c.key)).map(c => c.key) : result[key].columns };
    }
  } catch { /* Ignore malformed local preferences. */ }
  return result;
}
export function effectPreferenceKey(campaignId: string, playerId: string, kind: 'character' | 'token', id: string): string {
  return 'tidy.actor-effects.v1:' + JSON.stringify([campaignId, playerId, kind, id]);
}
export function visibleEffectColumns(width: number, rootFont: number, actionWidth: number, enabled: readonly EffectColumnKey[] = ['source', 'duration']) {
  if (width <= 0 || rootFont <= 0) return [];
  let remaining = width / rootFont - actionWidth - 10;
  const visible = new Set<string>();
  for (const column of [...EFFECT_COLUMNS].reverse().filter(column => enabled.includes(column.key))) {
    if (remaining >= column.widthRems) { visible.add(column.key); remaining -= column.widthRems; }
  }
  return EFFECT_COLUMNS.filter(column => visible.has(column.key));
}
export function actorEffectSections(groups: GroupedActiveEffects, includeInactive = false) {
  return [
    { key: 'temporary' as const, name: 'Efeitos temporários', rows: groups.temporary },
    { key: 'passive' as const, name: 'Efeitos passivos', rows: groups.passive.filter(row => !row.id.startsWith('condition:') && row.id !== 'exhaustion') },
    ...(includeInactive ? [{ key: 'inactive' as const, name: 'Efeitos inativos', rows: groups.inactive ?? [] }] : []),
  ];
}
export const effectFavoriteId = (row: VisualEffectEntry): string => 'effect:' + row.id;
/** Only current, unique summaries are passed to the sidebar; no cached action. */
export function actorEffectFavoriteEntries(groups: GroupedActiveEffects) {
  const rows = actorEffectSections(groups, true).flatMap(section => section.rows);
  return rows.filter(row => !!row.id && rows.filter(other => other.id === row.id).length === 1).map(row => ({
    id: row.id, name: row.name,
    ...(row.sourceLabel === undefined ? {} : { source: row.sourceLabel }),
    ...(row.durationLabel === undefined ? {} : { duration: row.durationLabel }),
    ...((row.description || row.stateLabel || row.pills?.length) ? { description: [row.stateLabel, row.description, ...((row.pills ?? []).map(pill => pill.label))].filter(Boolean).join(' · ') } : {}),
  }));
}

export function isUniqueEffect(groups: GroupedActiveEffects, id: string): boolean {
  return !!id && [...groups.temporary, ...groups.passive, ...(groups.inactive ?? [])].filter(row => row.id === id).length === 1;
}

/** A source link must resolve exactly once in the currently visible inventory. */
export function resolveEffectSource<T extends { instanceId: string }>(row: VisualEffectEntry, inventory: readonly T[]): T | undefined {
  if (!row.sourceInstanceId) return undefined;
  const matches = inventory.filter(item => item.instanceId === row.sourceInstanceId);
  return matches.length === 1 ? matches[0] : undefined;
}
