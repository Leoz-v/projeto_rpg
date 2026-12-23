import {describe,it,expect} from 'vitest';
import {sectionAssignmentTarget,sectionAssignmentChange} from './features/section-assignment-drag';
describe('local section assignment drops',()=>{
 it('targets only the corresponding domain and explicit default',()=>{
   expect(sectionAssignmentTarget('item:a','custom:inventory:Gear')).toEqual({name:'Gear'});
   expect(sectionAssignmentTarget('spell:a','custom:inventory:Gear')).toBeUndefined();
   expect(sectionAssignmentTarget('member:planned:Normal:0:goblin_warrior','custom:member:Guardas')).toEqual({name:'Guardas'});
   expect(sectionAssignmentTarget('member:a','custom:inventory:Gear')).toBeUndefined();
   expect(sectionAssignmentTarget('item:a','custom:member:Guardas')).toBeUndefined();
   expect(sectionAssignmentTarget('item:a','inventory:weapon')).toBeUndefined();
   expect(sectionAssignmentTarget('item:a',null)).toEqual({name:null});
   expect(sectionAssignmentTarget('item:',null)).toBeUndefined();
 });
 it('rejects unchanged or stale assignment snapshots',()=>{
   const state={'item:a':'Old'};
   expect(sectionAssignmentChange(state,'item:a','Old','custom:inventory:New')).toEqual({name:'New'});
   expect(sectionAssignmentChange(state,'item:a',undefined,'custom:inventory:New')).toBeUndefined();
   expect(sectionAssignmentChange(state,'item:a','Old','custom:inventory:Old')).toBeUndefined();
   expect(sectionAssignmentChange(state,'item:a','Old',null)).toEqual({name:null});
   expect(sectionAssignmentChange({},'item:a',undefined,null)).toBeUndefined();
 });
});
