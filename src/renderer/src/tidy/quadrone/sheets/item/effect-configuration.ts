import type { TidyEffectConfiguration as Config, TidyItemEffect, TidyItemSheetData } from '../../host-api';

import { effectRiderReferenced, validEffectRiders } from './effect-dependencies';

export const EFFECT_KINDS = { base: 'Base', enchantment: 'Encantamento', condition: 'Condição' } as const;
const text = (value: string | undefined): boolean => typeof value === 'string' && !!value.trim() && value.length <= 512;
const integer = (value: number | undefined, min = 0): boolean => value === undefined || (Number.isSafeInteger(value) && value >= min);
const flag = (value: boolean | undefined): boolean => value === undefined || typeof value === 'boolean';
export const validEffectIds = (values: readonly string[] | undefined): boolean => !values || (new Set(values).size === values.length && values.every(text));
/** Filter documents are stored as opaque JSON objects. Never evaluate or merge them. */
export function validEffectFilter(value: string | undefined): boolean {
  if (value === undefined) return true;
  if (typeof value !== 'string' || value.length > 16384) return false;
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed);
  } catch { return false; }
}
export function validEffectConfiguration(config: Config | undefined): boolean {
  if (!config) return true;
  if (!Object.hasOwn(EFFECT_KINDS, config.kind) || !flag(config.transfer) || !flag(config.magical) || !validEffectIds(config.statuses) ||
    !validEffectFilter(config.conditions) || !validEffectIds(config.riderStatuses)) return false;
  if (config.riders && (config.kind !== 'enchantment' || !validEffectIds(config.riders.activities) || !validEffectIds(config.riders.effects) || !validEffectIds(config.riders.items))) return false;
  if (config.kind !== 'base' && (config.conditions !== undefined || config.riderStatuses !== undefined)) return false;
  if (config.kind === 'condition' ? !config.condition || !text(config.condition.type) || !integer(config.condition.level, 1) : config.condition !== undefined) return false;
  const duration = config.duration;
  if (duration && (!integer(duration.seconds) || !integer(duration.rounds) || !integer(duration.turns) ||
    (duration.expiry !== undefined && !text(duration.expiry)) ||
    (duration.seconds !== undefined && (duration.rounds !== undefined || duration.turns !== undefined)))) return false;
  return validEffectIds(config.changes.map(row => row.id)) && config.changes.every(row => text(row.key) && text(row.type) &&
    typeof row.value === 'string' && row.value.length <= 16384 &&
    integer(row.priority, Number.MIN_SAFE_INTEGER) && validEffectFilter(row.conditions) &&
    (row.replacement === undefined || row.replacement === 'origin' || row.replacement === 'target'));
}
export function effectActivityLinked(item: TidyItemSheetData, id: string): boolean {
  return (item.activities ?? []).some(activity => activity.configuration?.appliedEffects?.some(row => row.effectId === id));
}
export function effectReferenced(item: TidyItemSheetData, id: string): boolean {
  return effectRiderReferenced(item.effects ?? [], id) || effectActivityLinked(item, id) || (item.advancements ?? []).some(row => row.configuration?.kind === 'ModifyItem' && row.configuration.changes.some(change => change.effectId === id));
}
export function currentEffect(item: TidyItemSheetData, expected: TidyItemEffect): TidyItemEffect | undefined {
  if (!text(expected.id)) return undefined;
  const matches = (item.effects ?? []).filter(row => row.id === expected.id);
  return matches.length === 1 && JSON.stringify(matches[0]) === JSON.stringify(expected) ? matches[0] : undefined;
}
/** All definition mutations are checked against the latest item snapshot. */
export function saveEffect(item: TidyItemSheetData, before: TidyItemEffect | undefined, next: TidyItemEffect, unlocked: boolean): TidyItemEffect[] | undefined {
  const entries = item.effects ?? [];
  if (!unlocked || !text(next.id) || !text(next.name) || (before && (!currentEffect(item, before) || before.id !== next.id)) ||
    (!before && entries.some(row => row.id === next.id))) return undefined;
  const changed = !before || JSON.stringify(before.configuration) !== JSON.stringify(next.configuration);
  if (changed && (!validEffectConfiguration(next.configuration) || !validEffectRiders(item, next))) return undefined;
  if (effectActivityLinked(item, next.id) && (next.disabled || next.configuration?.transfer)) return undefined;
  return before ? entries.map(row => row.id === next.id ? next : row) : [...entries, next];
}
export function changeEffect(item: TidyItemSheetData, expected: TidyItemEffect, action: 'toggle' | 'delete' | 'duplicate', unlocked: boolean, newId?: string): TidyItemEffect[] | undefined {
  if (!unlocked || !currentEffect(item, expected)) return undefined;
  const entries = item.effects ?? [];
  if (action === 'delete') return effectReferenced(item, expected.id) ? undefined : entries.filter(row => row.id !== expected.id);
  if (action === 'toggle') return effectActivityLinked(item, expected.id) ? undefined : saveEffect(item, expected, { ...expected, disabled: !expected.disabled }, unlocked);
  if (!newId || entries.some(row => row.id === newId)) return undefined;
  // Clone declaration data but give each new change its own identity.
  const clone = structuredClone(expected);
  if (clone.configuration) clone.configuration = { ...clone.configuration, changes: clone.configuration.changes.map((row, index) => ({ ...row, id: newId + ':' + index })) };
  return saveEffect(item, undefined, { ...clone, id: newId, name: clone.name + ' (cópia)' }, unlocked);
}
export function effectDurationLabel(config: Config | undefined): string | undefined {
  const d = config?.duration;
  if (!d) return undefined;
  const parts = [d.seconds === undefined ? undefined : d.seconds + ' s', d.rounds === undefined ? undefined : d.rounds + ' rodada(s)', d.turns === undefined ? undefined : d.turns + ' turno(s)', d.expiry].filter(Boolean);
  return parts.length ? parts.join(' · ') : undefined;
}
