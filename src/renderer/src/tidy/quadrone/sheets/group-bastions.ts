import type { TidyGroupBastion, TidyGroupBastionFacility, TidyGroupMember, TidyGroupSheetData } from '../host-api';
import type { ItemColumn } from '../components/TidyItemTable';

export const bastionFacilityColumns: readonly ItemColumn[] = [
  {key:'order',label:'Ordem',widthRems:7,priority:400},
  {key:'progress',label:'Progresso',widthRems:10,priority:500},
  {key:'hirelings',label:'Ajudantes',widthRems:5,priority:200},
  {key:'defenders',label:'Defensores',widthRems:5,priority:300},
];
export const bastionOrderColumns: readonly ItemColumn[] = [
  {key:'progress',label:'Progresso',widthRems:10,priority:500},
  {key:'facility',label:'Instalação',widthRems:8,priority:300},
  {key:'player',label:'Personagem',widthRems:10,priority:400},
];

export function bastionProgress(progress: TidyGroupBastionFacility['progress']): number | undefined {
  if (!progress || !Number.isFinite(progress.value) || !Number.isFinite(progress.max) ||
      progress.value < 0 || progress.max <= 0) return undefined;
  return Math.min(100, Math.round(progress.value / progress.max * 100));
}

export function visibleGroupBastions(bastions: readonly TidyGroupBastion[], members: readonly TidyGroupMember[]) {
  return bastions.filter(b => b.canObserve !== false && !members.some(m => m.id === b.ownerId && m.canObserve === false));
}

export interface BastionSection {
  bastion: TidyGroupBastion;
  member?: TidyGroupMember;
  facilities: TidyGroupBastionFacility[];
}

export function groupBastionSections(bastions: readonly TidyGroupBastion[], members: readonly TidyGroupMember[], search = ''): BastionSection[] {
  const query = search.trim().toLocaleLowerCase('pt-BR');
  const matches = (...values: (string | undefined)[]) => !query || values.some(v => v?.toLocaleLowerCase('pt-BR').includes(query));
  return visibleGroupBastions(bastions, members).flatMap(bastion => {
    const member = members.find(m => m.id === bastion.ownerId);
    const ownerMatch = matches(bastion.name, bastion.ownerName, member?.name);
    const facilities = [...(bastion.facilities ?? [])].filter(f => ownerMatch || matches(f.name,f.order?.label,f.order?.craftName))
      .sort((a,b) => Number(b.kind === 'special') - Number(a.kind === 'special'));
    return ownerMatch || facilities.length ? [{bastion,member,facilities}] : [];
  });
}

export function groupBastionOrders(sections: readonly BastionSection[]) {
  return sections.flatMap(section => section.facilities.filter(facility => !!facility.order)
    .map(facility => ({section,facility})))
    .sort((a,b) => (bastionProgress(b.facility.progress) ?? -1) - (bastionProgress(a.facility.progress) ?? -1));
}

export type BastionFacilityAction = 'use' | 'increment' | 'decrement' | 'add-hireling' | 'add-defender';
export function canGroupBastionAction(bastion: TidyGroupBastion, facility: TidyGroupBastionFacility, action: BastionFacilityAction, isGm: boolean): boolean {
  if (bastion.canObserve === false || !bastion.ownerId || (!Number.isSafeInteger(bastion.revision) || (bastion.revision ?? 0) < 1) ||
      !facility.id || bastion.facilities?.filter(f => f.id === facility.id).length !== 1) return false;
  if (facility.disabled || facility.building) return false;
  if (action === 'use') return facility.canUse === true;
  if (action === 'increment' || action === 'decrement') {
    const progress = facility.progress;
    return isGm && facility.canAdjustProgress === true && !!progress && bastionProgress(progress) !== undefined &&
      (action === 'increment' ? progress.value < progress.max : progress.value > 0);
  }
  const occupancy = action === 'add-hireling' ? facility.hirelings : facility.defenders;
  return facility.canAddOccupant === true && !!occupancy && Number.isSafeInteger(occupancy.count) &&
    occupancy.count >= 0 && occupancy.max !== undefined && Number.isSafeInteger(occupancy.max) && occupancy.count < occupancy.max;
}

export interface GroupBastionCancelRequest {
  groupId: string;
  bastionId: string;
  ownerId: string;
  facilityId: string;
  expectedRevision: number;
  expectedOrder: string;
}

/** A visible, unique order explicitly approved for cancellation by the Host. */
export function groupBastionCancelRequest(
  group: TidyGroupSheetData, bastionId: string, facilityId: string,
): GroupBastionCancelRequest | undefined {
  const bastions = group.bastions?.filter(row => row.id === bastionId) ?? [];
  const bastion = bastions[0];
  if (!group.id || !bastionId || !facilityId || bastions.length !== 1 || !bastion ||
      bastion.canObserve === false || !bastion.ownerId || bastion.revision === undefined ||
      !Number.isSafeInteger(bastion.revision) || bastion.revision < 1) return undefined;
  const members = group.members.filter(member => member.id === bastion.ownerId);
  if (members.length !== 1 || members[0]?.canObserve === false) return undefined;
  const facilities = bastion.facilities?.filter(row => row.id === facilityId) ?? [];
  const facility = facilities[0];
  if (facilities.length !== 1 || facility?.kind !== 'special' ||
      facility.canCancelOrder !== true || !facility.order?.key.trim()) return undefined;
  return { groupId: group.id, bastionId, ownerId: bastion.ownerId, facilityId,
    expectedRevision: bastion.revision, expectedOrder: facility.order.key };
}
