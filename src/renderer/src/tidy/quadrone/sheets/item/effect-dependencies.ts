import type { TidyItemActivity, TidyItemEffect, TidyItemSheetData } from '../../host-api';

type Kind = 'activities' | 'effects';
const key = (kind: Kind, id: string): string => kind + ':' + id;
function unique<T extends { id: string }>(rows: readonly T[]): T[] {
  return rows.filter(row => !!row.id && rows.filter(other => other.id === row.id).length === 1);
}
export function riderOptions(item: TidyItemSheetData, sourceId: string, kind: Kind): { id: string; name: string }[] {
  return kind === 'activities' ? unique(item.activities ?? []).filter(row => row.type !== 'order')
    : unique(item.effects ?? []).filter(row => row.id !== sourceId);
}
export function activityRiderReferenced(effects: readonly TidyItemEffect[], id: string): boolean {
  return effects.some(row => row.configuration?.riders?.activities?.includes(id));
}
export function effectRiderReferenced(effects: readonly TidyItemEffect[], id: string): boolean {
  return effects.some(row => row.id !== id && row.configuration?.riders?.effects?.includes(id));
}
function replace<T extends { id: string }>(rows: readonly T[], entry: T): T[] {
  return [...rows.filter(row => row.id !== entry.id), entry];
}
/** Detect paths returning to the edited node, across activities, forward
 * targets, applied effects and enchantment riders. No external item graph
 * is available. Iterative traversal avoids recursion on imported graphs. */
function returnsToSource(activities: readonly TidyItemActivity[], effects: readonly TidyItemEffect[], source: string): boolean {
  const graph = new Map<string, string[]>();
  for (const row of activities) {
    const next = (row.configuration?.appliedEffects ?? []).map(effect => key('effects', effect.effectId));
    if (row.type === 'forward' && row.forwardTargetId) next.push(key('activities', row.forwardTargetId));
    graph.set(key('activities', row.id), next);
  }
  for (const row of effects) {
    const riders = row.configuration?.riders;
    graph.set(key('effects', row.id), [...(riders?.activities ?? []).map(id => key('activities', id)), ...(riders?.effects ?? []).map(id => key('effects', id))]);
  }
  const seen = new Set<string>(), pending = [...(graph.get(source) ?? [])];
  while (pending.length) {
    const node = pending.pop();
    if (node === undefined || seen.has(node)) continue;
    if (node === source) return true;
    seen.add(node);
    for (const next of graph.get(node) ?? []) pending.push(next);
  }
  return false;
}
/** Distinguish local reference errors from cycles for the editor. External
 * item references are opaque and continue to be checked by the host. */
export function effectRiderIssues(item: TidyItemSheetData, entry: TidyItemEffect): { invalidKind: boolean; unavailable: Record<Kind, string[]>; duplicates: Record<Kind, string[]>; cycle: boolean } {
  const riders = entry.configuration?.riders;
  const unavailable: Record<Kind, string[]> = { activities: [], effects: [] };
  const duplicates: Record<Kind, string[]> = { activities: [], effects: [] };
  if (riders) for (const kind of ['activities', 'effects'] as const) {
    const available = new Set(riderOptions(item, entry.id, kind).map(row => row.id));
    const refs = riders[kind] ?? [];
    const seen = new Set<string>(), repeated = new Set<string>();
    for (const id of refs) {
      if (seen.has(id)) repeated.add(id);
      seen.add(id);
    }
    unavailable[kind] = [...seen].filter(id => !available.has(id));
    duplicates[kind] = [...repeated];
  }
  return { invalidKind: !!riders && entry.configuration?.kind !== 'enchantment', unavailable, duplicates,
    cycle: !!riders && returnsToSource(item.activities ?? [], replace(item.effects ?? [], entry), key('effects', entry.id)) };
}
export function validEffectRiders(item: TidyItemSheetData, entry: TidyItemEffect): boolean {
  const issues = effectRiderIssues(item, entry);
  return !issues.invalidKind && !issues.cycle &&
    (['activities', 'effects'] as const).every(kind => !issues.unavailable[kind].length && !issues.duplicates[kind].length);
}
export function activityCreatesCycle(activities: readonly TidyItemActivity[], effects: readonly TidyItemEffect[], entry: TidyItemActivity): boolean {
  return returnsToSource(replace(activities, entry), effects, key('activities', entry.id));
}
