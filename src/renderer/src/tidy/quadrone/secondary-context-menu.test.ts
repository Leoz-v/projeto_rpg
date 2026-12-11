import {describe,it,expect} from 'vitest';
import {currentMenuRow} from './context-menu/secondary-row-menu';
import {buildJournalContextMenu,buildGroupMemberContextMenu,buildEncounterMemberContextMenu,buildVehicleMemberContextMenu,buildGroupBastionFacilityMenu} from './context-menu/builders';
describe('secondary row context menus',()=>{
  const noop=()=>{};
  it('rejects stale or ambiguous row identities',()=>{
    const row={id:'a',name:'A'};
    expect(currentMenuRow([row],row)).toEqual(row);
    expect(currentMenuRow([row,row],row)).toBeUndefined();
    expect(currentMenuRow([{...row,name:'B'}],row)).toBeUndefined();
    expect(currentMenuRow([{id:'',name:'A'}],{id:'',name:'A'})).toBeUndefined();
  });
  it('separates view and mutation capabilities',()=>{
    expect(buildJournalContextMenu({canEdit:false,onOpen:noop,onEdit:noop,onDuplicate:noop,onDelete:noop}).map(row=>row.id)).toEqual(['open']);
    expect(buildJournalContextMenu({canEdit:true,onOpen:noop,onEdit:noop,onDuplicate:noop,onDelete:noop}).map(row=>row.id)).toEqual(['open','edit','duplicate','delete']);
    expect(buildGroupMemberContextMenu({canEdit:false,onOpenSheet:noop,onRemoveMember:noop}).map(row=>row.id)).toEqual(['open']);
    expect(buildEncounterMemberContextMenu({canEdit:false,onRollInitiative:noop,onRemoveMember:noop})).toEqual([]);
    expect(buildVehicleMemberContextMenu({canEdit:true,role:'passenger',onSwitchRole:noop,onRemove:noop}).map(row=>row.id)).toEqual(['switch-role','remove']);
    expect(buildGroupBastionFacilityMenu({onOpen:noop}).map(row=>row.id)).toEqual(['open']);
  });
});
