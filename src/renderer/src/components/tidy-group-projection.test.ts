import { describe, expect, it } from 'vitest';
import { groupAverageLevel, groupUpdateIntent, groupWealth } from './tidy-group-projection';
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
