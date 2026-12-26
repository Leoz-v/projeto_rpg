import type { JsonValue } from './schema-form';
import { describe,expect,it } from 'vitest';
import { AreaSchema, SpellPartSchema } from 'rules-engine/schemas';
import { AREA_DIMENSIONS, changeSpellArea, updateSpellPartCount } from './spell-target-area';

describe('native spell shape and target editing',()=>{
  it('creates every supported template with legal dimensions and only fields it accepts',()=>{
    for(const shape of Object.keys(AREA_DIMENSIONS) as (keyof typeof AREA_DIMENSIONS)[])expect(AreaSchema.safeParse(changeSpellArea(undefined,shape)).success,shape).toBe(true);
    expect(changeSpellArea({shape:'cylinder',radius:20,height:40,count:3},'sphere')).toEqual({shape:'sphere',radius:20,count:3});
    expect(changeSpellArea({shape:'sphere',radius:20,count:3},'line')).toEqual({shape:'line',length:5,width:5});
    expect(changeSpellArea({shape:'cube',size:15,origin:'self',count:2},'cube')).toEqual({shape:'cube',size:15,origin:'self',count:2});
  });
  it('edits exactly the designated resolution part without introducing new targeting mechanics',()=>{
    const original: JsonValue[]=[{kind:'save',ability:'dex',onSuccess:'half',damage:[{dice:'8d6',type:'fire'}]},{kind:'teleport',subject:'self',distanceFeet:30,requiresSight:true,requiresUnoccupiedSpace:true}];
    const edited=updateSpellPartCount(original,0,{base:3,perSlot:1});
    expect(SpellPartSchema.safeParse(edited[0]).success).toBe(true);
    expect(edited[1]).toBe(original[1]);
    expect(updateSpellPartCount(edited,0,undefined)).toEqual(original);
    expect(updateSpellPartCount(original,1,{base:2})).toBe(original);
    expect(original[0]).not.toHaveProperty('count');
  });
});
