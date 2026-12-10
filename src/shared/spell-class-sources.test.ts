import type { DerivedSheet } from 'rules-engine';
import { describe, expect, it } from 'vitest';
import { classSourceForCast, spellClassChoices, spellClassOptions } from './spell-class-sources';

const stat = (total:number) => ({total,parts:[]});
const casting: Pick<DerivedSheet['spellcasting'],'classes'|'granted'|'castable'> = {
  classes:[
    {classId:'wizard',ability:'int',saveDc:stat(16),attack:stat(8),preparedSpells:3,cantrips:['light'],spells:['detect_magic','magic_missile'],preparedSpellIds:['magic_missile']},
    {classId:'sorcerer',ability:'cha',saveDc:stat(13),attack:stat(5),preparedSpells:3,cantrips:['light'],spells:['detect_magic','magic_missile']},
  ],
  granted:[],
  castable:[
    {spellId:'light',level:0,ritual:false,concentration:false,slots:false,free:'cantrip',casters:[]},
    {spellId:'detect_magic',level:1,ritual:true,concentration:true,slots:true,casters:[]},
    {spellId:'magic_missile',level:1,ritual:false,concentration:false,slots:true,casters:[]},
  ],
};
describe('class source selection',()=>{
  it('preserves class-specific preparation and ritual eligibility',()=>{
    expect(spellClassOptions(casting,'detect_magic')).toEqual([{classId:'wizard',ability:'int',modes:['ritual']},{classId:'sorcerer',ability:'cha',modes:['slots','ritual']}]);
    expect(classSourceForCast(casting,'detect_magic','slots','wizard')?.classId).toBe('sorcerer');
    expect(classSourceForCast(casting,'detect_magic','ritual','wizard')?.classId).toBe('wizard');
  });
  it('chooses the preferred class even with a lower DC, and rejects mismatching mode or ability',()=>{
    expect(classSourceForCast(casting,'light','free','sorcerer')?.saveDc.total).toBe(13);
    expect(classSourceForCast(casting,'light','free','missing')?.classId).toBe('wizard');
    expect(classSourceForCast(casting,'light','slots')).toBeUndefined();
    expect(classSourceForCast(casting,'light','free','wizard','wis')).toBeUndefined();
  });
  it('excludes spells with fixed grants and unknown spells',()=>{
    const withGrant={...casting,granted:[{spellId:'light',ability:'wis' as const,uses:'at_will' as const,saveDc:10,attackBonus:2,source:{kind:'rule' as const,id:'grant',name:'Grant'}}]};
    expect(spellClassOptions(withGrant,'light')).toEqual([]);
    expect(spellClassChoices(withGrant).light).toBeUndefined();
    expect(spellClassOptions(casting,'unknown')).toEqual([]);
  });
});
