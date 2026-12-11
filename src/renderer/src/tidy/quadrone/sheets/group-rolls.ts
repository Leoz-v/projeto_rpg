import type { Ability, Skill, TidyGroupMember } from '../host-api';
import { groupStatisticMembers, knownNumber } from './group-statistics';

export type GroupRollTarget = { kind: 'ability' | 'save'; ability: Ability } | { kind: 'skill'; skill: Skill };
export interface GroupRollRequest {
  groupId: string;
  expectedRevision: number;
  memberIds: readonly string[];
  target: GroupRollTarget;
  mode: 'normal' | 'advantage' | 'disadvantage';
  visibility: 'public' | 'gm';
}

/** Display eligibility only; the host validates the complete request and rolls. */
export function eligibleGroupRollMembers(members: readonly TidyGroupMember[], target: GroupRollTarget) {
  return groupStatisticMembers(members).filter(member => {
    if (members.filter(row => row.id === member.id).length !== 1) return false;
    return knownNumber(target.kind === 'skill' ? member.skills?.[target.skill]?.total
      : target.kind === 'save' ? member.abilities?.[target.ability]?.save : member.abilities?.[target.ability]?.mod) !== undefined;
  });
}
