import { describe, expect, it } from 'vitest';
import { groupAverageLevel, groupBastionCancelIntent, groupUpdateIntent, groupWealth, currentGroupSnapshot, isGroupRest } from './tidy-group-projection';
import type { GroupSheetSnapshot, TableView } from '../../../shared/ipc';
import type { PartyGroup } from '../../../shared/protocol';

const group: PartyGroup = { id:'group', name:'Grupo', description:'Atual', revision:3, memberIds:['member'], inventory:{items:[],currency:{cp:50,sp:5,ep:1,gp:2,pp:1}} };
describe('group projection',()=>{
  it('uses the rules engine exchange rate for stock wealth',()=>{
    expect(groupWealth(group.inventory.currency)).toEqual({value:13.5,denomination:'PO'});
  });
  it('does not infer an average from incomplete member sheets',()=>{
    expect(groupAverageLevel(group.memberIds,new Map())).toBeUndefined();
    expect(groupAverageLevel([],new Map())).toBeUndefined();
  });
  it('preserves membership and validates revision and role before update',()=>{
    const request = { groupId:group.id, expectedRevision:3, field:'name' as const, value:' Novo ' };
    expect(groupUpdateIntent(group,request,true)).toEqual({kind:'group.update',data:{groupId:group.id,expectedRevision:3,name:'Novo',description:'Atual',memberIds:['member']}});
    expect(groupUpdateIntent(group,request,false)).toBeUndefined();
    expect(groupUpdateIntent(group,{...request,expectedRevision:2},true)).toBeUndefined();
    expect(groupUpdateIntent(group,{...request,field:'summary'},true)).toBeUndefined();
  });
});

describe('group snapshot and rest identity', () => {
  const view = {
    rev: 8, info: { playerId: 'player', role: 'gm' }, state: { campaign: { id: 'campaign' } },
  } as TableView;
  const snapshot: GroupSheetSnapshot = {
    campaignId: 'campaign', playerId: 'player', role: 'gm', groupId: group.id, viewRevision: 8,
    inventory: { revision: group.revision, items: [] }, members: [],
  };
  it('rejects snapshots from different viewers, campaigns, groups and revisions', () => {
    expect(currentGroupSnapshot(group, view, snapshot)).toBe(snapshot);
    for (const stale of [
      {...snapshot, campaignId:'other'}, {...snapshot, playerId:'other'}, {...snapshot, role:'player' as const},
      {...snapshot, groupId:'other'}, {...snapshot, viewRevision:7}, {...snapshot, inventory:{revision:2,items:[]}},
    ]) expect(currentGroupSnapshot(group, view, stale)).toBeUndefined();
  });
  it('recognizes exactly the participating members regardless of ordering', () => {
    expect(isGroupRest(['a','b'],['b','a'])).toBe(true);
    expect(isGroupRest(['a','b'],['a'])).toBe(false);
    expect(isGroupRest(['a','b'],['a','a'])).toBe(false);
    expect(isGroupRest([],[])).toBe(false);
  });
});

describe('group bastion order cancellation', () => {
  const facility = { id: 'facility', kind: 'special', order: 'Craft' } as const;
  const bastion = { id: 'bastion', revision: 4, characterId: 'member', facilities: [facility] };
  const view = {
    info: { playerId: 'player', role: 'player' },
    state: { characters: { member: { id: 'member', ownerId: 'player' } }, groups: { [group.id]: group }, bastions: { bastion } },
  } as unknown as TableView;
  const request = { groupId: group.id, bastionId: 'bastion', ownerId: 'member', facilityId: 'facility', expectedRevision: 4, expectedOrder: 'Craft' };

  it('emits only the existing revisioned nullable order intent', () => {
    expect(groupBastionCancelIntent(view, request)).toEqual({ kind: 'bastion.order', data: {
      bastionId: 'bastion', facilityId: 'facility', expectedRevision: 4, order: null,
    } });
  });

  it('rejects revoked ownership, removed membership and stale or foreign records', () => {
    expect(groupBastionCancelIntent({ ...view, info: { ...view.info, playerId: 'spectator' } }, request)).toBeUndefined();
    expect(groupBastionCancelIntent({ ...view, state: { ...view.state, groups: { [group.id]: { ...group, memberIds: [] } } } }, request)).toBeUndefined();
    for (const stale of [
      { expectedRevision: 3 }, { expectedOrder: 'Trade' }, { facilityId: 'foreign' },
      { ownerId: 'other' }, { groupId: 'other' },
    ]) expect(groupBastionCancelIntent(view, { ...request, ...stale })).toBeUndefined();
  });
});
