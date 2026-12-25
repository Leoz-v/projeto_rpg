import { describe, expect, it } from 'vitest';
import { changePhysicalItemField, itemFieldRelevant } from './PhysicalItemFields';

describe('physical item editing',()=>{
  it('keeps zero distinct from undefined and preserves other tabs',()=>{
    const source={kind:'gear',id:'homebrew_test',name:'Kit',weight:1,effects:[]};
    expect(changePhysicalItemField(source,'weight',0)).toEqual({...source,weight:0});
    expect(changePhysicalItemField(source,'weight',undefined)).toEqual({kind:'gear',id:'homebrew_test',name:'Kit',effects:[]});
  });
  it('shows weapon-dependent fields only when needed or already declared',()=>{
    const source={kind:'weapon',attackKind:'ranged',properties:['versatile','ammunition']};
    expect(itemFieldRelevant(source,'reach')).toBe(false);
    expect(itemFieldRelevant(source,'versatileDice')).toBe(true);
    expect(itemFieldRelevant(source,'range')).toBe(false);
    expect(itemFieldRelevant(source,'ammunition')).toBe(true);
    expect(itemFieldRelevant({...source,reach:10},'reach')).toBe(true);
    expect(changePhysicalItemField({...source,versatileDice:'1d8',ammunition:'bolt'},'properties',[])).toEqual({...source,properties:[]});
  });
  it('preserves unrelated records while clearing incompatible classification',()=>{
    const source={kind:'gear',consumable:true,consumableType:'ammo',consumableSubtype:'arrow',activities:[]};
    expect(changePhysicalItemField(source,'consumable',false)).toEqual({kind:'gear',consumable:false,activities:[]});
  });
});
