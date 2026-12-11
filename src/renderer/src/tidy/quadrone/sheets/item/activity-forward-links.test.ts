import { describe, expect, it } from 'vitest';
import type { TidyItemActivity } from '../../host-api';
import { forwardCandidates, hasForwardReferences, resolveForwardTarget, withForwardTarget } from './activity-forward-links';
import { changeActivity } from './activity-management';

const attack: TidyItemActivity = { id: 'attack', name: 'Attack', type: 'attack' };
const heal: TidyItemActivity = { id: 'heal', name: 'Heal', type: 'heal' };
const order: TidyItemActivity = { id: 'order', name: 'Order', type: 'order' };
const forward: TidyItemActivity = { id: 'forward', name: 'Forward', type: 'forward', forwardTargetId: 'attack' };
const entries = [attack, heal, order, forward];

describe('same-item activity links', () => {
  it('resolves only uniquely identified, non-forward configurable targets', () => {
    expect(forwardCandidates(entries, forward.id)).toEqual([attack, heal]);
    expect(resolveForwardTarget(entries, forward)).toBe(attack);
    for (const id of ['missing', 'forward', 'order']) expect(resolveForwardTarget(entries, { ...forward, forwardTargetId: id })).toBeUndefined();
    expect(resolveForwardTarget([...entries, { ...attack }], forward)).toBeUndefined();
    expect(resolveForwardTarget(entries, { ...attack, forwardTargetId: 'heal' })).toBeUndefined();
  });
  it('changes and clears valid links while preserving descriptive metadata', () => {
    expect(withForwardTarget(entries, { ...forward, description: 'custom' }, 'heal')).toEqual({ ...forward, description: 'custom', forwardTargetId: 'heal' });
    expect(withForwardTarget(entries, forward, '')).toEqual({ id: 'forward', name: 'Forward', type: 'forward' });
    expect(withForwardTarget(entries, forward, 'missing')).toBeUndefined();
    expect(withForwardTarget(entries, attack, 'heal')).toBe(attack);
  });
  it('prevents deleting linked targets but allows deleting the link or unrelated activity', () => {
    expect(hasForwardReferences(entries, 'attack')).toBe(true);
    expect(changeActivity(entries, attack, 'delete', true)).toBeUndefined();
    expect(changeActivity(entries, forward, 'delete', true)).toEqual([attack, heal, order]);
    expect(changeActivity(entries, heal, 'delete', true)).toEqual([attack, order, forward]);
    expect(changeActivity(entries, forward, 'duplicate', true, 'copy')?.at(-1)).toEqual({ ...forward, id: 'copy', name: 'Forward (cópia)' });
  });
});
