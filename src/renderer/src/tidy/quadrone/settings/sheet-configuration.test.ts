import { describe, expect, it } from 'vitest';
import { applyTabConfiguration, documentConfigurationKey, effectiveTabConfiguration, configurationSnapshot, withoutTypeConfiguration, withoutDocumentConfiguration, configuredTabRows, partitionHeaderControls, moveTabToGap, setHeaderControlLocation, toHeaderControlConfiguration, toTabConfiguration } from './sheet-configuration';
import { DEFAULT_TIDY_SETTINGS, TidySettingsStore } from './store';

const a = { id: 'a', title: 'A' };
const b = { id: 'b', title: 'B' };
const c = { id: 'c', title: 'C' };
const config = toTabConfiguration([{ ...b, show: true }, { ...a, show: false }]);
describe('sheet presentation configuration', () => {
  it('orders and hides only supplied tabs, retaining new extensions', () => {
    expect(applyTabConfiguration([a,b,c], config).map(t => t.id)).toEqual(['b','c']);
    expect(applyTabConfiguration([c], config)).toEqual([c]);
  });
  it('keeps one reachable tab when every available tab is hidden', () => {
    expect(applyTabConfiguration([a], config)).toEqual([a]);
  });
  it('uses per-document overrides without changing other sheets', () => {
    const target = { documentName: 'Actor', type: 'character', id: 'one' };
    const state = { ...DEFAULT_TIDY_SETTINGS, tabConfiguration: { Actor: { character: config } },
      documentTabConfiguration: { [documentConfigurationKey(target)]: { tabs: {} } } };
    expect(effectiveTabConfiguration(state, target)).toEqual(config);
    expect(effectiveTabConfiguration(state, { ...target, id: 'two' })).toEqual(config);
  });
  it('persists scoped document configurations', () => {
    const data = new Map<string,string>();
    const storage = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key,value); } };
    const scope = { campaignId: 'c', playerId: 'p' };
    const store = new TidySettingsStore(storage,scope);
    store.set('documentTabConfiguration', { one: config });
    expect(new TidySettingsStore(storage,scope).get('documentTabConfiguration')).toEqual({ one: config });
    expect(new TidySettingsStore(storage,{...scope,playerId:'q'}).get('documentTabConfiguration')).toEqual({});
  });
  it('never resurrects hidden or unavailable header controls', () => {
    const control = { id:'a', label:'A', icon:'fa' };
    expect(partitionHeaderControls([control], { header: [], menu: ['a','missing'] })).toEqual({header:[],menu:[control]});
  });
});

describe('header control configuration bulk actions', () => {
  const controls = [{id:'a',label:'A',icon:'fa'}, {id:'b',label:'B',icon:'fa'}];
  it('moves only registered controls and deduplicates the menu draft', () => {
    expect(setHeaderControlLocation(['hidden','a','a'], ['a','b'], 'menu')).toEqual(['hidden','a','b']);
    expect(setHeaderControlLocation(['hidden','a','b'], ['a','b'], 'header')).toEqual(['hidden']);
  });
  it('preserves the latest unavailable preferences, not a stale draft', () => {
    const previous = { header: ['later','a','old'], menu: ['old','hidden','b'] };
    expect(toHeaderControlConfiguration(controls, ['a','stale'], previous)).toEqual({
      header: ['later','b'], menu: ['old','hidden','a'],
    });
  });
  it('partitions only currently registered controls after bulk changes', () => {
    const config = toHeaderControlConfiguration(controls, ['a','b'], {header:['hidden'],menu:[]});
    expect(partitionHeaderControls(controls,config)).toEqual({header:[],menu:controls});
  });
});

describe('tab reorder insertion gaps', () => {
  it('moves before, between and after rows using stable IDs', () => {
    expect(moveTabToGap([a,b,c], 'c', 0)).toEqual([c,a,b]);
    expect(moveTabToGap([a,b,c], 'a', 2)).toEqual([b,a,c]);
    expect(moveTabToGap([a,b,c], 'a', 3)).toEqual([b,c,a]);
  });
  it('ignores stale IDs, invalid gaps and adjacent no-op gaps', () => {
    for (const gap of [-1,0.5,4,1,2]) expect(moveTabToGap([a,b,c], 'b', gap)).toEqual([a,b,c]);
    expect(moveTabToGap([a,b,c], 'missing', 0)).toEqual([a,b,c]);
  });
});

describe('inherited preference reset and conflict snapshots',()=>{
  const target={documentName:'Actor',type:'character',id:'pc'};
  it('removes only the requested override and prunes empty type categories',()=>{
    const key=documentConfigurationKey(target);
    expect(withoutDocumentConfiguration({[key]:config,other:config},target)).toEqual({other:config});
    expect(withoutTypeConfiguration({Actor:{character:config,npc:config},Item:{weapon:config}},target)).toEqual({Actor:{npc:config},Item:{weapon:config}});
    expect(withoutTypeConfiguration({Actor:{character:config}},target)).toEqual({});
  });
  it('detects inherited configuration updates and appends newly registered tabs',()=>{
    const original={...DEFAULT_TIDY_SETTINGS,tabConfiguration:{Actor:{character:config}}};
    const changed={...original,tabConfiguration:{Actor:{character:toTabConfiguration([{...a,show:true}])}}};
    expect(configurationSnapshot(original,target,'tabs')).not.toBe(configurationSnapshot(changed,target,'tabs'));
    const ordered=toTabConfiguration([{...c,show:true},{...b,show:true}]);
    expect(configuredTabRows([a,b,c],ordered).map(row=>row.id)).toEqual(['c','b','a']);
  });
});
