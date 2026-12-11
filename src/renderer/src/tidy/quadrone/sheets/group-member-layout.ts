import type { TidyGroupMember } from '../host-api';
import type { ItemColumn } from '../components/TidyItemTable';

export type GroupMemberKind = 'character' | 'npc' | 'vehicle' | 'other';

export function groupMemberKind(member: TidyGroupMember): GroupMemberKind {
  return member.actorType ?? (member.isCharacter === false ? 'other' : 'character');
}

const labels: Record<GroupMemberKind, string> = { character: 'Personagens', npc: 'PNJs', vehicle: 'Veículos', other: 'Outros membros' };
const kinds: readonly GroupMemberKind[] = ['character', 'npc', 'vehicle', 'other'];

export function groupMemberSections(members: readonly TidyGroupMember[], search = '') {
  const query = search.trim().toLocaleLowerCase('pt-BR');
  return kinds.map(key => ({
    key, label: labels[key], members: members.filter(m => groupMemberKind(m) === key && (!query || m.name.toLocaleLowerCase('pt-BR').includes(query))),
  })).filter(section => section.members.length > 0);
}

/** Native Quadrone groupMember partition widths/order/priorities at f4e01c7.
 * Passives remain a low-priority compatibility column until the sidebar is ported. */
export function groupMemberColumns(kind: GroupMemberKind, members: readonly TidyGroupMember[]): ItemColumn[] {
  const col = (key: string, label: string, widthRems: number, priority: number): ItemColumn => ({ key, label, widthRems, priority });
  const hp = col('hp', 'PV', 3.75, kind === 'character' ? 500 : 400);
  const ac = col('ac', 'CA', 3, kind === 'vehicle' ? 300 : 200);
  const known = members.filter(m => m.canObserve !== false);
  const creature = kind === 'character' || kind === 'npc';
  return [
    hp,
    ...(creature && known.some(m => m.hitDice !== undefined) ? [col('hd', 'DV', 3.75, 100)] : []),
    ac,
    ...(creature && known.some(m => m.speed !== undefined) ? [col('speed', 'Desl.', 3, 100)] : []),
    ...(creature && known.some(m => m.xp !== undefined) ? [col('xp', 'XP', 3.75, 300)] : []),
    ...(kind === 'character' && known.some(m => m.inspiration !== undefined) ? [col('inspiration', 'Insp.', 3.75, 400)] : []),
    ...(kind === 'vehicle' && known.some(m => m.damageThreshold !== undefined) ? [col('dt', 'LD', 3, 200)] : []),
    ...(kind === 'vehicle' && known.some(m => m.crew !== undefined) ? [col('crew', 'Trip.', 3.75, 100)] : []),
    ...(known.some(m => m.passivePerception !== undefined || m.passiveInvestigation !== undefined || m.passiveInsight !== undefined) ? [col('passives', 'Passivas', 7, 0)] : []),
  ];
}

/** The native partition orders remove before menu. Host capabilities are required. */
export function groupMemberActionKeys(member: TidyGroupMember, options: { isGm: boolean; canRemove: boolean; canOpen: boolean; menuEnabled: boolean }): string[] {
  if (member.canObserve === false) return [];
  const remove = options.isGm && options.canRemove;
  return [...(remove ? ['remove'] : []), ...(options.menuEnabled && (remove || options.canOpen) ? ['menu'] : [])];
}

/** Native RowActionRuntimeBase reserves 1.5rem per button and 0.1875rem padding. */
export function groupMemberActionWidth(members: readonly TidyGroupMember[], options: Parameters<typeof groupMemberActionKeys>[1]): number {
  const count = members.reduce((max, member) => Math.max(max, groupMemberActionKeys(member, options).length), 0);
  return count === 0 ? 0 : count * 1.5 + 0.1875;
}
