import {describe,it,expect} from 'vitest';
import {changeTabPinMembership,tabPinScope,effectiveTabPins,reorderTabPins,pinCounter,validTabPinList} from './features/tab-pin-preferences';
import {validatedSettings} from './settings/store';
describe('independent tab pins',()=>{
  it('distinguishes inherited and explicitly empty lists',()=>{
    const favorites=new Set(['item:a','spell:b']);
    expect(effectiveTabPins(undefined,favorites)).toEqual([{id:'item:a'},{id:'spell:b'}]);
    expect(effectiveTabPins([],favorites)).toEqual([]);
    const order=effectiveTabPins(undefined,favorites);
    expect(reorderTabPins(order,'spell:b','item:a','before').map(row=>row.id)).toEqual(['spell:b','item:a']);
    expect([...favorites]).toEqual(['item:a','spell:b']);
  });
  it('preserves aliases and unavailable entries during reorder',()=>{
    const rows=[{id:'a',alias:'Alias'},{id:'hidden'},{id:'b',resource:'quantity' as const}];
    expect(reorderTabPins(rows,'b','a','before')).toEqual([rows[2],rows[0],rows[1]]);
  });
  it('only displays reported resources and validates stored overrides',()=>{
    expect(pinCounter({id:'a',resource:'quantity'},{quantity:2,defaultValue:'1/3'})).toBe(2);
    expect(pinCounter({id:'a',resource:'limited-uses'},{quantity:2})).toBeUndefined();
    expect(pinCounter({id:'a',resource:'none'},{defaultValue:2})).toBeUndefined();
    expect(validTabPinList([{id:'a'},{id:'a'}])).toBe(false);
    expect(validatedSettings({tabPinPreferences:{key:[{id:'a',resource:'bad'}]}})).toEqual({});
    expect(validatedSettings({tabPinPreferences:{key:[]}})).toEqual({tabPinPreferences:{key:[]}});
  });
});

it('changes only the requested pin and ignores stale menu labels',()=>{
  const rows=[{ id:'feature:druid:wild_shape', alias:'Forma' },{id:'missing'}];
  expect(changeTabPinMembership(rows,'feature:druid:wild_shape',false)).toBe(rows);
  expect(changeTabPinMembership(rows,'feature:druid:wild_shape',true)).toEqual([rows[1]]);
  expect(changeTabPinMembership(rows,'feature:druid:druidic',false)).toEqual([...rows,{id:'feature:druid:druidic'}]);
  expect(tabPinScope('campaign','player','character','features')).not.toBe(tabPinScope('campaign','player','character','actions'));
});
