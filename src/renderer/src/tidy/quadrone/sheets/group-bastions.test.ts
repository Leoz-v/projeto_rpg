import { describe, expect, it } from 'vitest';
import type { TidyGroupBastion, TidyGroupBastionFacility, TidyGroupMember, TidyGroupSheetData } from '../host-api';
import { bastionFacilityColumns,bastionOrderColumns,bastionProgress,groupBastionSections,groupBastionOrders,canGroupBastionAction,groupBastionCancelRequest } from './group-bastions';

const facility=(id:string,extra:Partial<TidyGroupBastionFacility>={}):TidyGroupBastionFacility=>({id,name:id,kind:'special',...extra});
const bastion=(extra:Partial<TidyGroupBastion>={}):TidyGroupBastion=>({id:'b',name:'Fortaleza',ownerId:'a',ownerName:'Alice',revision:1,...extra});
const member:TidyGroupMember={id:'a',name:'Alice',hp:{value:1,max:1}};

describe('group bastion projection',()=>{
  it('preserves legacy summary and unknown facilities; excludes hidden owners',()=>{
    expect(groupBastionSections([bastion()],[member])[0]?.bastion.facilities).toBeUndefined();
    expect(groupBastionSections([bastion()],[{...member,canObserve:false}])).toEqual([]);
    expect(groupBastionSections([bastion({canObserve:false})],[member])).toEqual([]);
  });
  it('filters by facility, order, crafted item and owner; special facilities first',()=>{
    const basic=facility('Cozinha',{kind:'basic'}),special=facility('Forja',{order:{key:'craft',label:'Fabricar',craftName:'Espada'}});
    const b=bastion({facilities:[basic,special]});
    expect(groupBastionSections([b],[member],'alice')[0]?.facilities).toEqual([special,basic]);
    expect(groupBastionSections([b],[member],'espada')[0]?.facilities).toEqual([special]);
    expect(groupBastionSections([b],[member],'missing')).toEqual([]);
  });
  it('sorts known progress descending without inventing missing progress',()=>{
    const order={key:'craft',label:'Fabricar'};
    const b=bastion({facilities:[facility('unknown',{order}),facility('zero',{order,progress:{value:0,max:7}}),facility('five',{order,progress:{value:5,max:7}})]});
    expect(groupBastionOrders(groupBastionSections([b],[member])).map(o=>o.facility.id)).toEqual(['five','zero','unknown']);
    expect(bastionProgress(undefined)).toBeUndefined();
    expect(bastionProgress({value:0,max:7})).toBe(0);
    expect(bastionProgress({value:4,max:0})).toBeUndefined();
  });
  it('requires explicit host capability, revision and valid bounds for mutation',()=>{
    const f=facility('f',{canUse:true,canAdjustProgress:true,canAddOccupant:true,progress:{value:0,max:7},hirelings:{count:1,max:2},defenders:{count:1,max:1}});
    const b=bastion({facilities:[f]});
    expect(canGroupBastionAction(b,f,'increment',true)).toBe(true);
    expect(canGroupBastionAction(b,f,'increment',false)).toBe(false);
    expect(canGroupBastionAction(b,f,'decrement',true)).toBe(false);
    expect(canGroupBastionAction(b,f,'add-hireling',false)).toBe(true);
    expect(canGroupBastionAction(b,f,'add-defender',true)).toBe(false);
    expect(canGroupBastionAction({...b,revision:undefined},f,'use',true)).toBe(false);
    expect(canGroupBastionAction({...b,revision:0},f,'use',true)).toBe(false);
    expect(canGroupBastionAction({...b,facilities:[{...f,disabled:true}]},{...f,disabled:true},'use',true)).toBe(false);
    expect(canGroupBastionAction({...b,facilities:[{...f,building:true}]},{...f,building:true},'add-hireling',true)).toBe(false);
    expect(canGroupBastionAction({...b,facilities:[f,f]},f,'use',true)).toBe(false);
    expect(bastionFacilityColumns.map(c=>c.widthRems)).toEqual([7,10,5,5]);
    expect(bastionOrderColumns.map(c=>c.key)).toEqual(['progress','facility','player']);
  });
});

describe('group order cancellation', () => {
  const ordered = facility('f', { order: { key: 'Craft', label: 'Fabricar' }, canCancelOrder: true });
  const visible = bastion({ facilities: [ordered] });
  const group: TidyGroupSheetData = { id: 'g', name: 'Grupo', members: [member], inventory: [],
    currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }, bastions: [visible] };

  it('requires the explicit cancellation capability even for a known order', () => {
    expect(groupBastionCancelRequest(group, 'b', 'f')).toEqual({ groupId: 'g', bastionId: 'b',
      ownerId: 'a', facilityId: 'f', expectedRevision: 1, expectedOrder: 'Craft' });
    for (const row of [{ ...ordered, canCancelOrder: undefined }, { ...ordered, order: undefined }]) {
      expect(groupBastionCancelRequest({ ...group, bastions: [{ ...visible, facilities: [row] }] }, 'b', 'f')).toBeUndefined();
    }
  });

  it('rejects duplicate, foreign or hidden order identities', () => {
    for (const invalid of [
      { ...group, bastions: [visible, visible] },
      { ...group, bastions: [{ ...visible, facilities: [ordered, ordered] }] },
      { ...group, bastions: [{ ...visible, revision: 0 }] },
      { ...group, members: [] },
      { ...group, members: [{ ...member, canObserve: false }] },
    ]) expect(groupBastionCancelRequest(invalid, 'b', 'f')).toBeUndefined();
    expect(groupBastionCancelRequest(group, 'b', 'foreign')).toBeUndefined();
  });
});
