import type { TidyGroupMember, TidyGroupTrait, TidyGroupTraitKind } from '../host-api';
import { groupMemberKind } from './group-member-layout';
import { groupStatisticMembers, knownNumber } from './group-statistics';

export interface GroupTraitEntry {
  member: TidyGroupMember;
  trait: TidyGroupTrait;
}
export interface GroupTraitAggregate {
  key: string;
  label: string;
  members: GroupTraitEntry[];
  value?: number;
  units?: string;
}

function memberTraits(member: TidyGroupMember, kind: TidyGroupTraitKind): readonly TidyGroupTrait[] {
  const traits = member.traits?.[kind];
  if (traits !== undefined) return traits;
  if (kind === 'speeds' && member.speed && knownNumber(member.speed.value) !== undefined)
    return [{ key: 'legacy-speed', label: 'Deslocamento', ...member.speed }];
  return [];
}

export function aggregateTraitMeasure(entries: readonly GroupTraitEntry[]): Pick<GroupTraitAggregate, 'value' | 'units'> {
  const known = entries.map(e => e.trait).filter(t => knownNumber(t.value) !== undefined);
  if (!known.length) return {};
  const sameUnits = known.every(t => t.units === known[0]?.units);
  const normalized = known.every(t => knownNumber(t.comparableValue) !== undefined);
  // Do not compare different units unless the host provides comparable values.
  if (!sameUnits && !normalized) return {};
  const best = known.reduce((a, b) => {
    const av = normalized ? a.comparableValue! : a.value!;
    const bv = normalized ? b.comparableValue! : b.value!;
    return bv > av ? b : a;
  });
  return { value: best.value, units: best.units };
}

export function groupTraits(members: readonly TidyGroupMember[], kind: TidyGroupTraitKind): GroupTraitAggregate[] {
  const eligible = groupStatisticMembers(members);
  const allowed = kind === 'speeds'
    ? [...eligible, ...members.filter(m => m.canObserve !== false && groupMemberKind(m) === 'vehicle')]
    : eligible;
  const groups = new Map<string, GroupTraitAggregate>();
  for (const member of allowed) {
    for (const trait of memberTraits(member, kind)) {
      if (!trait.key.trim() || !trait.label.trim()) continue;
      let group = groups.get(trait.key);
      if (!group) {
        group = { key: trait.key, label: trait.label, members: [] };
        groups.set(trait.key, group);
      }
      if (!group.members.some(entry => entry.member.id === member.id)) group.members.push({ member, trait });
    }
  }
  return [...groups.values()].map(group => ({ ...group, ...aggregateTraitMeasure(group.members) }))
    .sort((a,b) => a.label.localeCompare(b.label, 'pt-BR'));
}

export function groupTraitPresentation(group: GroupTraitAggregate, emphasizedId?: string) {
  const individual = group.members.find(entry => entry.member.id === emphasizedId)?.trait;
  return {
    label: individual?.label ?? group.label,
    value: individual ? knownNumber(individual.value) : group.value,
    units: individual ? individual.units : group.units,
    emphasized: individual !== undefined,
    diminished: emphasizedId !== undefined && individual === undefined,
  };
}
