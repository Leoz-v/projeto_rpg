import {describe,it,expect} from 'vitest';
import {knownGlobalSectionNames,globalEmptySectionNames,appendGlobalSections} from './features/custom-item-sections';
import type {GlobalCustomSectionSetting} from './settings/types';
describe('global custom sections',()=>{
 const settings: GlobalCustomSectionSetting[]=[{section:'Gear',showWhenEmpty:true,showWhenEmptyFilters:{character:['inventory']}},{section:'All',showWhenEmpty:true,showWhenEmptyFilters:{}},{section:'Picker only',showWhenEmpty:false,showWhenEmptyFilters:{}}];
 it('matches upstream empty-section filters without granting access',()=>{
   expect(knownGlobalSectionNames(settings)).toEqual(['Gear','All','Picker only']);
   expect(globalEmptySectionNames(settings,'character','inventory')).toEqual(['Gear','All']);
   expect(globalEmptySectionNames(settings,'character','features')).toEqual(['All']);
   expect(globalEmptySectionNames(settings,'npc','inventory')).toEqual(['All']);
 });
 it('adds empty distinct domain sections without changing rows and suppresses filtered placeholders',()=>{
   const existing=[{key:'custom:inventory:Gear',title:'Gear',rows:[{id:'a'}]}];
   expect(appendGlobalSections(existing,'inventory',['Gear','All'],true)).toEqual([...existing,{key:'custom:inventory:All',title:'All',rows:[]}]);
   expect(appendGlobalSections(existing,'inventory',['All'],false)).toEqual(existing);
 });
});
