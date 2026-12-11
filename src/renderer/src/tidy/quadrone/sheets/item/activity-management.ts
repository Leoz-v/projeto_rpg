import type { TidyItemActivity, TidyItemEffect } from '../../host-api';
import { activityRiderReferenced, activityCreatesCycle } from './effect-dependencies';
import { hasForwardReferences, resolveForwardTarget } from './activity-forward-links';
import { ACTIVITY_TYPE_CHOICES } from './definition-editing';
import { validActivityConfiguration } from './activity-configuration';

/** Apply one definition to the latest host snapshot, never an editor-owned array. */
export function saveActivity(entries: readonly TidyItemActivity[], expected: TidyItemActivity | undefined, next: TidyItemActivity, unlocked: boolean, effects: readonly TidyItemEffect[] = []): TidyItemActivity[] | undefined {
  if (!unlocked || !next.id || !next.name.trim() || !next.type || next.type === 'order') return undefined;
  const matches = entries.filter(entry => entry.id === next.id);
  if (expected) {
    if (matches.length !== 1 || expected.id !== next.id || expected.type !== next.type || JSON.stringify(matches[0]) !== JSON.stringify(expected)) return undefined;
  } else if (matches.length || !ACTIVITY_TYPE_CHOICES.some(choice => choice.value === next.type)) return undefined;
  const changed = !expected || JSON.stringify(expected.configuration) !== JSON.stringify(next.configuration);
  if (changed && !validActivityConfiguration(next.configuration, next.type, effects)) return undefined;
  if (next.type === 'forward' && next.forwardTargetId && !resolveForwardTarget(entries, next)) return undefined;
  if (activityCreatesCycle(entries, effects, next)) return undefined;
  return expected ? entries.map(entry => entry.id === next.id ? next : entry) : [...entries, next];
}

/** Do not mutate stale entries or change a read-only item definition.
 * Duplicate the full entry, preserving any host-provided metadata. */
export function changeActivity(entries: readonly TidyItemActivity[], expected: TidyItemActivity, operation: 'duplicate' | 'delete', unlocked: boolean, newId?: string, effects: readonly TidyItemEffect[] = []): TidyItemActivity[] | undefined {
  if (!unlocked || expected.type === 'order') return undefined;
  const matches = entries.filter(entry => entry.id === expected.id);
  const current = matches[0];
  if (matches.length !== 1 || !current || JSON.stringify(current) !== JSON.stringify(expected)) return undefined;
  if (operation === 'delete') return (hasForwardReferences(entries, current.id) || activityRiderReferenced(effects, current.id)) ? undefined : entries.filter(entry => entry.id !== current.id);
  if (!newId || entries.some(entry => entry.id === newId)) return undefined;
  const clone = structuredClone(current);
  // A live resource snapshot belongs to the original host instance.
  delete clone.uses;
  const next = { ...clone, id: newId, name: current.name + ' (cópia)' };
  if (next.type === 'forward' && next.forwardTargetId && !resolveForwardTarget(entries, next)) return undefined;
  if (activityCreatesCycle(entries, effects, next)) return undefined;
  return [...entries, next];
}
