import type { TidyGroupBastion, GroupBastionCancelRequest, GroupPresentationUpdate } from 'tidy5e-sheet';
import { canOpenFullCharacter } from './tidy-actor-access';
import { bastionSpecialSlots } from 'rules-engine/bastions';
import { COIN_VALUE_CP, purseInCp } from 'rules-engine/coins';
import type { CharacterSheetView, GroupSheetSnapshot, TableView } from '../../../shared/ipc';
import type { BastionOrder, Intent, PartyGroup } from '../../../shared/protocol';


const ORDER: Record<BastionOrder, string> = { Craft:'Fabricar', Empower:'Fortalecer', Harvest:'Colher', Maintain:'Manter', Recruit:'Recrutar', Research:'Pesquisar', Trade:'Comerciar' };
const SIZE = { cramped:'Apertada', roomy:'Espaçosa', vast:'Vasta' } as const;

export function groupWealth(currency: PartyGroup['inventory']['currency']) {
  return { value: purseInCp(currency) / COIN_VALUE_CP.gp, denomination: 'PO' };
}

/** Never show a partial mean as if all group members were observed. */
export function groupAverageLevel(ids: readonly string[], sheets: ReadonlyMap<string, CharacterSheetView> | undefined): number | undefined {
  if (!ids.length || !sheets) return undefined;
  const levels = ids.map(id => sheets.get(id)?.sheet?.level);
  if (levels.some(level => level === undefined || !Number.isSafeInteger(level) || level < 1)) return undefined;
  return Math.round(levels.reduce<number>((total, level) => total + (level ?? 0), 0) / levels.length * 10) / 10;
}

/** Bastions are public in the VTT protocol, but the group view limits details
 * to the same owner/GM access used by group statistics. Counts are not caps. */
export function projectGroupBastions(group: PartyGroup, view: TableView, sheets?: ReadonlyMap<string, CharacterSheetView>): TidyGroupBastion[] {
  return Object.values(view.state.bastions ?? {}).flatMap(b => {
    const owner = view.state.characters[b.characterId];
    if (!group.memberIds.includes(b.characterId) || !owner || !canOpenFullCharacter(view, owner)) return [];
    const level = sheets?.get(owner.id)?.sheet?.level;
    return [{
      id:b.id, name:b.name, ownerId:b.characterId, ownerName:owner.name, revision:b.revision,
      summary:`Turno ${b.turn} · ${b.facilities.length} instalações`,
      ...(level === undefined ? {} : { level, specialCapacity: bastionSpecialSlots(level) }),
      hirelings:{ count:b.facilities.reduce((n,f)=>n+f.hirelings,0) },
      defenders:{ count:b.facilities.reduce((n,f)=>n+f.defenders,0) },
      facilities:b.facilities.map(f=>({
        id:f.id, name:f.name, kind:f.kind, disabled:f.disabled, building:f.daysRemaining>0,
        subtitle:[f.kind==='special'?'Especial':'Básica',SIZE[f.size],f.daysRemaining>0?`${f.daysRemaining} dias restantes`:undefined].filter(Boolean).join(' · '),
        ...(f.order === null ? {} : { order:{key:f.order,label:ORDER[f.order]}, canCancelOrder: f.kind === 'special' }),
        hirelings:{count:f.hirelings}, defenders:{count:f.defenders},
      })),
    }];
  });
}

/** Validate the current group context; the Host rechecks ownership and bastion revision on dispatch. */
export function groupBastionCancelIntent(view: TableView, request: GroupBastionCancelRequest): Intent | undefined {
  const group = view.state.groups?.[request.groupId];
  const bastion = view.state.bastions?.[request.bastionId];
  const owner = view.state.characters[request.ownerId];
  if (!group || group.id !== request.groupId || !owner || owner.id !== request.ownerId ||
      !group.memberIds.includes(owner.id) || !canOpenFullCharacter(view, owner) ||
      !bastion || bastion.id !== request.bastionId || bastion.characterId !== owner.id ||
      bastion.revision !== request.expectedRevision) return undefined;

  const facilities = bastion.facilities.filter(entry => entry.id === request.facilityId);
  const facility = facilities[0];
  if (facilities.length !== 1 || facility?.kind !== 'special' ||
      facility.order === null || facility.order !== request.expectedOrder) return undefined;

  return { kind: 'bastion.order', data: { bastionId: bastion.id, facilityId: facility.id,
    expectedRevision: request.expectedRevision, order: null } };
}

export function groupUpdateIntent(group: PartyGroup, request: GroupPresentationUpdate, gm: boolean): Intent | undefined {
  if (!gm || request.groupId !== group.id || request.expectedRevision !== group.revision || typeof request.value !== 'string') return undefined;
  const name = request.field === 'name' ? request.value.trim() : group.name;
  const description = request.field === 'description' ? request.value : group.description;
  if ((request.field !== 'name' && request.field !== 'description') || !name || name.length > 100 || description.length > 4000) return undefined;
  return { kind:'group.update', data:{ groupId:group.id, expectedRevision:group.revision, name, description, memberIds:group.memberIds } };
}

/** Never project a snapshot from another campaign, viewer, group or revision. */
export function currentGroupSnapshot(group: PartyGroup, view: TableView, snapshot: GroupSheetSnapshot | null): GroupSheetSnapshot | undefined {
  if (!snapshot || snapshot.groupId !== group.id || snapshot.inventory.revision !== group.revision ||
      snapshot.campaignId !== view.state.campaign.id || snapshot.playerId !== view.info.playerId ||
      snapshot.role !== view.info.role || snapshot.viewRevision !== view.rev) return undefined;
  return snapshot;
}

/** Rest records identify participants, not a group; do not claim a subset. */
export function isGroupRest(memberIds: readonly string[], participants: readonly string[]): boolean {
  return participants.length > 0 && memberIds.length === participants.length &&
    new Set(participants).size === participants.length && participants.every(id => memberIds.includes(id));
}
