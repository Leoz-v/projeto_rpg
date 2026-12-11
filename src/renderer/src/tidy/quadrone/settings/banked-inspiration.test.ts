import { describe, expect, it } from 'vitest';
import { bankedResources, bankedSource, canManageBanked, validBankedSourceChange } from './banked-inspiration';

const config={enabled:true,gmOnly:true,sources:{hero:'pool'}};
const resources=[{id:'pool',name:'Pool',max:4},{id:'zero',name:'Zero',max:0},{id:'bad',name:'Bad',max:'7'},null];
describe('banked inspiration',()=>{
  it('uses the existing resource and remaining uses, not an independent count',()=>{
    expect(bankedResources(resources)).toEqual([{id:'pool',name:'Pool',max:4}]);
    expect(bankedSource(config,{id:'hero',resourcesSpent:{pool:2}},resources)).toEqual({id:'pool',name:'Pool',max:4,available:2});
    expect(bankedSource(config,{id:'hero',resourcesSpent:{pool:7}},resources)?.available).toBe(0);
  });
  it('hides stale and disabled sources, retaining ordinary inspiration',()=>{
    expect(bankedSource(config,{id:'hero',resourcesSpent:{}},[])).toBeUndefined();
    expect(bankedSource({...config,enabled:false},{id:'hero',resourcesSpent:{}},resources)).toBeUndefined();
    expect(bankedSource(undefined,{id:'hero',resourcesSpent:{}},resources)).toBeUndefined();
  });
  it('requires owner or GM permission and respects GM-only configuration',()=>{
    expect(canManageBanked(config,true,false)).toBe(false);
    expect(canManageBanked(config,true,true)).toBe(true);
    expect(canManageBanked({...config,gmOnly:false},true,false)).toBe(true);
    expect(canManageBanked({...config,gmOnly:false},false,false)).toBe(false);
  });
});

describe('banked source eligibility',()=>{
 const resource={id:'r',name:'Resource',max:3};
 it('rejects ambiguous and unavailable source choices',()=>{
   expect(bankedResources([resource,resource])).toEqual([]);
   expect(validBankedSourceChange('', 'r',[resource])).toBe(true);
   expect(validBankedSourceChange('r','r',[resource])).toBe(false);
   expect(validBankedSourceChange('r','missing',[resource])).toBe(false);
   expect(validBankedSourceChange('r','',[])).toBe(true);
 });
});
