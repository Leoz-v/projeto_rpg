import { describe, expect, it } from 'vitest';
import type { TidyGroupMember } from '../host-api';
import { groupExtremes, groupProficiencyClass, groupSkillValue, groupSkillVisible, groupStatisticMembers } from './group-statistics';

const member = (extra: Partial<TidyGroupMember> = {}): TidyGroupMember => ({ id: 'a', name: 'A', hp: { value: 1, max: 1 }, ...extra });

describe('group statistics', () => {
  it('keeps negative and zero totals and never fills missing values with zero', () => {
    expect(groupExtremes([-5, -2, undefined, NaN])).toEqual({ high: -2, low: -5, known: 2, total: 4 });
    expect(groupExtremes([0, -1])).toEqual({ high: 0, low: -1, known: 2, total: 2 });
    expect(groupExtremes([undefined, undefined])).toEqual({ high: undefined, low: undefined, known: 0, total: 2 });
  });
  it('excludes hidden, opted-out, vehicle and unclassified non-character members', () => {
    const allowed = member();
    const npc = member({ id: 'npc', actorType: 'npc' });
    expect(groupStatisticMembers([allowed, npc, member({ canObserve: false }), member({ contributesStatistics: false }), member({ actorType: 'vehicle' }), member({ isCharacter: false })])).toEqual([allowed, npc]);
  });
  it('uses legacy passive values without deriving a check modifier or proficiency', () => {
    const m = member({ passivePerception: 0, passiveInsight: 12 });
    expect(groupSkillValue(m, 'perception')).toEqual({ total: undefined, passive: 0 });
    expect(groupSkillValue(m, 'insight')?.passive).toBe(12);
    expect(groupSkillValue(m, 'athletics')).toBeUndefined();
    expect(groupSkillValue({ ...m, skills: { perception: { total: -1, passive: 8, proficient: false } } }, 'perception')).toEqual({ total: -1, passive: 8, proficient: false });
  });
  it('shows legacy passives and proficient skills when collapsed and preserves unknown proficiency', () => {
    expect(groupSkillVisible([{ passive: 0 }], false)).toBe(true);
    expect(groupSkillVisible([{ proficient: true }], false)).toBe(true);
    expect(groupSkillVisible([{ total: 5 }], false)).toBe(false);
    expect(groupSkillVisible([{ total: 5, passive: 15, proficient: false }], false)).toBe(false);
    expect(groupSkillVisible([{ total: 5, passive: 15, proficient: false }], true)).toBe(true);
    expect(groupSkillVisible([], true)).toBe(true);
    expect(groupProficiencyClass(undefined)).toBe('');
    expect(groupProficiencyClass(false)).toBe(' member-unproficient');
  });
});
