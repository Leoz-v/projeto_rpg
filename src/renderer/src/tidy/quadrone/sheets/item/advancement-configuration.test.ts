import { describe, expect, it } from 'vitest';
import { validAdvancementConfiguration as valid, defaultAdvancementConfiguration, advancementConfigurationLabels, hitDieLabels, uniqueLevels, nextAdvancementLevel, validAdvancementReferences, validScaleRow, advancementValueLabel } from './advancement-configuration';

describe('advancement definition declarations',()=>{
  it('validates ASI budgets and canonical ability references',()=>{
    expect(valid({kind:'AbilityScoreImprovement',points:2,cap:2,fixed:{str:1},locked:['dex']},'AbilityScoreImprovement')).toBe(true);
    expect(valid({kind:'AbilityScoreImprovement',points:-1,cap:2},'AbilityScoreImprovement')).toBe(false);
    expect(valid({kind:'AbilityScoreImprovement',points:2,cap:0},'AbilityScoreImprovement')).toBe(false);
    expect(valid({kind:'AbilityScoreImprovement',points:2,cap:2,fixed:{unknown:1}},'AbilityScoreImprovement')).toBe(false);
  });
  it('keeps hit points derived from the class die',()=>{
    expect(defaultAdvancementConfiguration('HitPoints')).toBeUndefined();
    expect(hitDieLabels('d10')).toEqual(['Dado de vida: d10','PV iniciais (base): 10','PV médios por nível (base): 6']);
    expect(hitDieLabels(undefined)).toEqual(['Dado de vida e PV calculados pelo Host.']);
  });
  it('validates grants, choices and spell declarations',()=>{
    expect(valid({kind:'ItemChoice',choices:[{level:1,count:2}],pool:['spell:a'],spell:{abilities:['wis'],method:'spell',prepared:2,uses:{max:'@prof',per:'lr'}}},'ItemChoice')).toBe(true);
    expect(valid({kind:'ItemChoice',choices:[{level:1,count:2},{level:1,count:1}],pool:[]},'ItemChoice')).toBe(false);
    expect(valid({kind:'ItemGrant',items:[{itemId:'a'},{itemId:'a'}]},'ItemGrant')).toBe(false);
    expect(valid({kind:'ItemGrant',items:[{itemId:'a'}],spell:{prepared:3}},'ItemGrant')).toBe(false);
    expect(valid({kind:'ItemGrant',items:[{itemId:'a',optional:true}]},'ItemGrant')).toBe(true);
  });
  it('validates modification references and trait pools',()=>{
    expect(valid({kind:'ModifyItem',changes:[{id:'a',effectId:'effect:a',identifiers:['weapon:axe']}]},'ModifyItem')).toBe(true);
    expect(valid({kind:'ModifyItem',changes:[{id:'a',effectId:'',identifiers:[]}]},'ModifyItem')).toBe(false);
    expect(valid({kind:'Trait',mode:'mastery',grants:[],choices:[{count:1,pool:['weapon:axe']}]},'Trait')).toBe(true);
    expect(valid({kind:'Trait',mode:'default',grants:[],choices:[{count:0,pool:['a']}]},'Trait')).toBe(false);
  });
  it('validates scale types and level identity',()=>{
    expect(valid({kind:'ScaleValue',identifier:'dice',valueType:'dice',scale:[{level:1,value:'1',faces:8}]},'ScaleValue')).toBe(true);
    expect(valid({kind:'ScaleValue',identifier:'dice',valueType:'dice',scale:[{level:1,value:'1',faces:7}]},'ScaleValue')).toBe(false);
    expect(valid({kind:'ScaleValue',identifier:'uses',valueType:'usage',scale:[{level:1,value:'0',period:'lr'}]},'ScaleValue')).toBe(true);
    expect(valid({kind:'ScaleValue',identifier:'uses',valueType:'usage',scale:[{level:1,value:'2',period:'recharge'}]},'ScaleValue')).toBe(false);
    expect(valid({kind:'ScaleValue',identifier:'x',valueType:'number',scale:[{level:1,value:'2'},{level:1,value:'3'}]},'ScaleValue')).toBe(false);
    expect(advancementConfigurationLabels({kind:'ScaleValue',identifier:'dice',valueType:'dice',scale:[{level:1,value:'2',faces:6}]})).toContain('Nível 1: 2d6');
  });
  it('validates size and subclass options, refusing type mismatches',()=>{
    expect(valid({kind:'Size',sizes:['sm','med']},'Size')).toBe(true);
    expect(valid({kind:'Size',sizes:[]},'Size')).toBe(false);
    expect(valid({kind:'Subclass',fixed:true},'Subclass')).toBe(false);
    expect(valid({kind:'Subclass',fixed:true,suggested:'evoker'},'Subclass')).toBe(true);
    expect(valid({kind:'Size',sizes:['med']},'Trait')).toBe(false);
    expect(valid(undefined,'HitPoints')).toBe(true);
  });
});


it('finds unoccupied levels even with duplicate or invalid imported rows and detects bad references', () => {
  expect(nextAdvancementLevel([{level:0},{level:0},{level:21}])).toBe(1);
  expect(nextAdvancementLevel(Array.from({length:21},(_,level)=>({level})))).toBeUndefined();
  expect(nextAdvancementLevel([],1)).toBe(1);
  expect(uniqueLevels([{level:0},{level:0}])).toBe(false);
  expect(uniqueLevels([{level:0},{level:20}])).toBe(true);
  expect(validAdvancementReferences(['custom:a','custom:b'])).toBe(true);
  expect(validAdvancementReferences(['custom:a','custom:a'])).toBe(false);
  expect(validAdvancementReferences([' '])).toBe(false);
});


it('validates scale row values without defaulting missing imported fields', () => {
  expect(validScaleRow('dice',{level:1,value:'1'})).toBe(false);
  expect(validScaleRow('dice',{level:1,value:'0',faces:6})).toBe(true);
  expect(validScaleRow('usage',{level:1,value:'0',period:'lr'})).toBe(true);
  expect(validScaleRow('number',{level:1,value:'2.5',faces:6})).toBe(false);
  expect(validScaleRow('number',{level:1,value:'2.5'})).toBe(true);
  expect(validScaleRow('cr',{level:1,value:'-1'})).toBe(false);
  expect(nextAdvancementLevel(Array.from({length:20},(_,i)=>({level:i+1})),1)).toBeUndefined();
});


it('renders only host-projected advancement values, preserving zero and unknown values', () => {
  const row = {id:'a',title:'Ability increase',type:'AbilityScoreImprovement',level:4,configuration:{kind:'AbilityScoreImprovement' as const,points:2,cap:2}};
  expect(advancementValueLabel(row)).toBeUndefined();
  expect(advancementValueLabel({...row,value:0})).toBe('0');
  expect(advancementValueLabel({...row,value:'2d6'})).toBe('2d6');
  expect(advancementValueLabel({...row,value:''})).toBeUndefined();
  expect(advancementValueLabel({...row,value:NaN})).toBeUndefined();
});
