import { describe, it, expect } from 'vitest';
import type { TidyItemEffect, TidyItemSheetData } from '../../host-api';
import { itemEffectSections, itemEffectRiderRows, itemEffectTags } from './effect-table-presentation';
const plain: TidyItemEffect = {id:'a',name:'Base'};
const condition: TidyItemEffect = {id:'b',name:'Condition',configuration:{kind:'condition',changes:[],condition:{type:'custom'}}};
const enchantment: TidyItemEffect = {id:'c',name:'Enchant',configuration:{kind:'enchantment',changes:[],riders:{effects:['a','c','missing','a'],items:['external']},magical:true,statuses:['custom','custom']}};
const item: TidyItemSheetData = {id:'i',name:'Item',subtype:'weapon',effects:[plain,condition,enchantment]};
describe('item effect table declarations',()=>{
  it('groups explicitly declared types and keeps all definitions visible',()=>{
    expect(itemEffectSections([enchantment,plain,condition]).map(s=>[s.key,s.rows.map(r=>r.id)])).toEqual([['base',['a']],['condition',['b']],['enchantment',['c']]]);
    expect(itemEffectSections([]).map(s=>s.key)).toEqual(['base']);
  });
  it('keeps rider references finite, including missing, self and duplicate IDs',()=>{
    const rows = itemEffectRiderRows(item,enchantment);
    expect(rows.map(r=>[r.name,r.unavailable])).toEqual([['Base',false],['c',true],['missing',true],['Base',false],['external',false]]);
    expect(new Set(rows.map(r=>r.key)).size).toBe(rows.length);
    expect(itemEffectRiderRows({...item,effects:[plain,plain,enchantment]},enchantment)[0]?.unavailable).toBe(true);
  });
  it('shows explicit tags without claiming runtime states',()=>{
    expect(itemEffectTags(enchantment)).toEqual(['custom','Encantamento','Mágico']);
    expect(itemEffectTags(plain)).toEqual([]);
    expect(itemEffectTags({...plain,disabled:true})).toEqual(['Desativado']);
  });
});
