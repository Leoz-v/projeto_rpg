import type { Skill, TidyGroupMember, TidyGroupSkill } from '../host-api';
import { groupMemberKind } from './group-member-layout';

/** Hosts may opt members out, e.g. incidental NPCs. Never infer statistics. */
export function groupStatisticMembers(members: readonly TidyGroupMember[]): TidyGroupMember[] {
  return members.filter(m => m.canObserve !== false && m.contributesStatistics !== false &&
    (groupMemberKind(m) === 'character' || groupMemberKind(m) === 'npc'));
}

export function knownNumber(value: number | undefined): number | undefined {
  return value !== undefined && Number.isFinite(value) ? value : undefined;
}

export function groupExtremes(values: readonly (number | undefined)[]) {
  const known = values.filter((v): v is number => knownNumber(v) !== undefined);
  return {
    high: known.length ? Math.max(...known) : undefined,
    low: known.length ? Math.min(...known) : undefined,
    known: known.length,
    total: values.length,
  };
}

/** Legacy passive scores do not imply a check modifier or proficiency. */
export function groupSkillValue(member: TidyGroupMember, skill: Skill): TidyGroupSkill | undefined {
  const explicit = member.skills?.[skill];
  const legacy = skill === 'perception' ? member.passivePerception
    : skill === 'investigation' ? member.passiveInvestigation
    : skill === 'insight' ? member.passiveInsight : undefined;
  const passive = knownNumber(explicit?.passive) ?? knownNumber(legacy);
  if (!explicit && passive === undefined) return undefined;
  return { ...explicit, total: knownNumber(explicit?.total), passive };
}

export function groupSkillVisible(entries: readonly (TidyGroupSkill | undefined)[], expanded: boolean): boolean {
  return expanded || entries.some(entry => entry?.proficient === true || (entry?.proficient === undefined && entry?.passive !== undefined));
}

export function groupProficiencyClass(proficient: boolean | undefined): string {
  return proficient === true ? ' member-proficient' : proficient === false ? ' member-unproficient' : '';
}
