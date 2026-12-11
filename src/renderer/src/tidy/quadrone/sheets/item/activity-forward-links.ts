import type { TidyItemActivity } from '../../host-api';

type Link = Pick<TidyItemActivity, 'id' | 'type' | 'forwardTargetId'>;

/** Same-item links only. Forward chains and system-managed orders are
 * deliberately excluded; a duplicate ID cannot identify a unique target. */
export function forwardCandidates(entries: readonly TidyItemActivity[], sourceId?: string): TidyItemActivity[] {
  return entries.filter(entry => entry.id && entry.id !== sourceId && entry.type !== 'forward' && entry.type !== 'order' &&
    entries.filter(other => other.id === entry.id).length === 1);
}

export function resolveForwardTarget(entries: readonly TidyItemActivity[], source: Link): TidyItemActivity | undefined {
  if (source.type !== 'forward' || !source.forwardTargetId) return undefined;
  return forwardCandidates(entries, source.id).find(entry => entry.id === source.forwardTargetId);
}

/** Preserve all unrelated host data; empty is an explicitly unlinked definition. */
export function withForwardTarget(entries: readonly TidyItemActivity[], entry: TidyItemActivity, targetId: string): TidyItemActivity | undefined {
  if (entry.type !== 'forward') return entry;
  const next = { ...entry };
  if (!targetId) { delete next.forwardTargetId; return next; }
  next.forwardTargetId = targetId;
  return resolveForwardTarget(entries, next) ? next : undefined;
}

export function hasForwardReferences(entries: readonly TidyItemActivity[], targetId: string): boolean {
  return entries.some(entry => entry.id !== targetId && entry.type === 'forward' && entry.forwardTargetId === targetId);
}
