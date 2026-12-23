import {describe,expect,it} from 'vitest';
import {applyCustomSections,assignedSection,renameCustomSection} from './features/custom-item-sections';
import {sectionDomain} from './features/table-layout';
describe('custom item sections',()=>{
  const a = {id:'a',origin:'1'}, b = {id:'b',origin:'1'}, c = {id:'c',origin:'2'};
  const first = {key:'feature:one',title:'Origem 1',rows:[a,b]};
  const groups=[first,{key:'feature:two',title:'Origem 2',rows:[c]}];
  it('moves rows while preserving origin metadata and default group order',()=>{
    expect(applyCustomSections(groups,'feature',{a:' Favoritos ',c:'Favoritos'},r=>r.id)).toEqual([{...first,rows:[b]},{key:'custom:feature:Favoritos',title:'Favoritos',rows:[a,c]}]);
    expect(applyCustomSections(groups,'feature',{},r=>r.id)).toEqual(groups);
  });
  it('keeps domains independent, ignores inherited values and empty assignments',()=>{
    expect(assignedSection(Object.create({a:'hidden'}),'a')).toBeUndefined();
    expect(assignedSection({a:'  '},'a')).toBeUndefined();
    expect(sectionDomain('custom:attack:Poções')).toBe('attack');
    expect(sectionDomain('custom:spell:Poções')).toBe('spell');
    expect(sectionDomain('custom:inventory:Poções')).toBe('inventory');
    expect(sectionDomain('custom:member:Guardas')).toBe('member');
    expect(renameCustomSection({'member:a':'Guardas','item:a':'Guardas'},'custom:member:Guardas','Patrulha')).toEqual({'member:a':'Patrulha','item:a':'Guardas'});
  });
});
import { spellPreparationClass, type SpellbookRow } from './spellbook';
it('keeps wizard preparation tied to the real source after moving spells',()=>{
  const row: SpellbookRow={id:'shield',name:'Escudo',level:1,ritual:false,concentration:false,castable:true,prepared:false,sourceKey:'spell:class:wizard:1'};
  expect(spellPreparationClass('custom:spell:Defesa',row)).toBe('wizard');
  expect(spellPreparationClass('custom:spell:Defesa',{...row,sourceKey:'spell:grant:Origin'})).toBeUndefined();
});
