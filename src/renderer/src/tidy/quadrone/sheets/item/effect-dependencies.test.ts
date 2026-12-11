import { describe, expect, it } from 'vitest';
import type { TidyItemEffect, TidyItemActivity, TidyItemSheetData } from '../../host-api';
import { validEffectRiders, effectRiderIssues, activityCreatesCycle, riderOptions, activityRiderReferenced, effectRiderReferenced } from './effect-dependencies';
import { saveEffect, changeEffect } from './effect-configuration';
import { changeActivity } from './activity-management';

const a: TidyItemActivity = {id:'a',name:'Attack',type:'attack'};
const e: TidyItemEffect = {id:'e',name:'Enchant',configuration:{kind:'enchantment',changes:[],riders:{activities:['a'],effects:['b'],items:['catalog:axe']}}};
const b: TidyItemEffect = {id:'b',name:'Bonus',configuration:{kind:'base',changes:[]}};
const item: TidyItemSheetData = {id:'item',name:'Axe',subtype:'weapon',activities:[a],effects:[e,b]};
describe('enchantment dependencies',()=>{
  it('allows unique local references and opaque external item IDs',()=>{
    expect(validEffectRiders(item,e)).toBe(true);
    expect(riderOptions(item,'e','effects').map(row=>row.id)).toEqual(['b']);
    expect(validEffectRiders({...item,activities:[a,a]},e)).toBe(false);
    expect(validEffectRiders({...item,effects:[e]},e)).toBe(false);
    expect(validEffectRiders({...item,activities:[{...a,type:'order'}]},e)).toBe(false);
  });
  it('rejects effect self-links and mixed cycles',()=>{
    const self: TidyItemEffect = {...e,configuration:{kind:'enchantment',changes:[],riders:{effects:['e']}}};
    expect(validEffectRiders(item,self)).toBe(false);
    const attack: TidyItemActivity = {...a,configuration:{appliedEffects:[{effectId:'e'}]}};
    expect(validEffectRiders({...item,activities:[attack]},e)).toBe(false);
    expect(activityCreatesCycle([a],[e,b],attack)).toBe(true);
    const other: TidyItemEffect = {...b,configuration:{kind:'enchantment',changes:[],riders:{effects:['e']}}};
    expect(validEffectRiders(item,other)).toBe(false);
    expect(saveEffect(item,b,other,true)).toBeUndefined();
  });
  it('protects referenced activities and effects from deletion',()=>{
    expect(activityRiderReferenced([e,b],'a')).toBe(true);
    expect(effectRiderReferenced([e,b],'b')).toBe(true);
    expect(changeActivity([a],a,'delete',true,undefined,[e,b])).toBeUndefined();
    expect(changeEffect(item,b,'delete',true)).toBeUndefined();
    expect(changeEffect(item,e,'delete',true)).toEqual([b]);
    expect(changeActivity([a],a,'delete',true)).toEqual([]);
  });
});


it('distinguishes unavailable and repeated riders from mixed dependency cycles', () => {
  const imported: TidyItemEffect = { ...e, configuration: { kind: 'enchantment', changes: [], riders: { activities: ['a', 'a', 'missing'], effects: ['e'], items: ['external:opaque'] } } };
  const issues = effectRiderIssues(item, imported);
  expect(issues.unavailable).toEqual({ activities: ['missing'], effects: ['e'] });
  expect(issues.duplicates).toEqual({ activities: ['a'], effects: [] });
  expect(issues.cycle).toBe(true);
  expect(validEffectRiders(item, imported)).toBe(false);
  const linked: TidyItemActivity = { ...a, configuration: { appliedEffects: [{ effectId: 'e' }] } };
  expect(effectRiderIssues({ ...item, activities: [linked] }, e).cycle).toBe(true);
  expect(effectRiderIssues(item, e)).toEqual({ invalidKind: false, unavailable: { activities: [], effects: [] }, duplicates: { activities: [], effects: [] }, cycle: false });
});
