import { expect, it } from 'vitest';
import { facilityItem, facilityOperational, facilityTemplateItem } from './bastion-facility-presentation';
import type { BastionFacilityRecord, BastionTemplate } from '../host-api';
const template:BastionTemplate={id:'template',revision:2,name:'Oficina',kind:'special',size:'roomy',minimumLevel:5,hirelings:2,costGp:100,days:7,order:'Craft',orderCostGp:5,reward:{kind:'gold',gp:20}};
const facility:BastionFacilityRecord={id:'facility',name:'Oficina local',kind:'special',size:'roomy',hirelings:2,defenders:0,disabled:false,notes:'Notas',costGp:100,daysRemaining:0,order:'Craft',template};
it('separates model requirements from live installed data',()=>{
  expect(facilityTemplateItem(template,template.id).details).toMatchObject({minLevel:5,hirelings:2,order:'Fabricar','Recompensa':'20 PO'});
  expect(facilityTemplateItem(template,template.id).details?.defenders).toBeUndefined();
  expect(facilityItem(facility).details).toMatchObject({hirelings:2,defenders:0,'Dias restantes':0,'Revisão do modelo':2});
  expect(facilityItem({...facility,template:undefined}).details?.minLevel).toBeUndefined();
});
it('respects construction, disabled state, native model requirements and type',()=>{
  expect(facilityOperational(facility)).toBe(true);
  expect(facilityOperational({...facility,hirelings:1})).toBe(false);
  expect(facilityOperational({...facility,daysRemaining:1})).toBe(false);
  expect(facilityOperational({...facility,disabled:true})).toBe(false);
  expect(facilityOperational({...facility,kind:'basic'})).toBe(false);
});
