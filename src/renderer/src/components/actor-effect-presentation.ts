import type { GroupedActiveEffects, VisualEffectEntry } from './active-effects-model';

const COLUMNS = [{ key: 'source', label: 'Fonte', widthRems: 8 }, { key: 'duration', label: 'Duração', widthRems: 6 }] as const;
/** Upstream widths; reserve 10 rem for the primary cell. Duration has priority. */
export function visibleEffectColumns(width: number, rootFont: number, actionWidth: number) {
  if (width <= 0 || rootFont <= 0) return [];
  let remaining = width / rootFont - actionWidth - 10;
  const visible = new Set<string>();
  for (const column of [...COLUMNS].reverse()) {
    if (remaining >= column.widthRems) { visible.add(column.key); remaining -= column.widthRems; }
  }
  return COLUMNS.filter(column => visible.has(column.key));
}
export function actorEffectSections(groups: GroupedActiveEffects) {
  return [
    { key: 'temporary', name: 'Efeitos temporários', rows: groups.temporary },
    { key: 'passive', name: 'Efeitos passivos', rows: groups.passive.filter(row => !row.id.startsWith('condition:') && row.id !== 'exhaustion') },
  ];
}
export const effectFavoriteId = (row: VisualEffectEntry): string => 'effect:' + row.id;
/** Only current, unique summaries are passed to the sidebar; no cached action. */
export function actorEffectFavoriteEntries(groups: GroupedActiveEffects) {
  const rows = actorEffectSections(groups).flatMap(section => section.rows);
  return rows.filter(row => !!row.id && rows.filter(other => other.id === row.id).length === 1).map(row => ({
    id: row.id, name: row.name,
    ...(row.sourceLabel === undefined ? {} : { source: row.sourceLabel }),
    ...(row.durationLabel === undefined ? {} : { duration: row.durationLabel }),
    ...((row.description || row.stateLabel) ? { description: [row.stateLabel, row.description].filter(Boolean).join(' · ') } : {}),
  }));
}
