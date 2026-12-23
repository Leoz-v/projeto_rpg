import { describe, expect, it } from 'vitest';
import { actionPartition, emptyTableLayout, mergeLayoutOrder, orderedEntries, parseTableLayout, sectionDomain } from './features/table-layout';
describe('local tab layout partitions', () => {
  it('preserves defaults for new entries, removes hidden entries, and ignores stale IDs', () => {
    const rows = [{key:'a'},{key:'b'},{key:'c'},{key:'new'}];
    expect(orderedEntries(rows,{order:['missing','c','a'],hidden:['b']})).toEqual([{key:'c'},{key:'a'},{key:'new'}]);
    expect(orderedEntries(rows,{order:['c'],hidden:['b']},true)).toEqual([{key:'c'},{key:'a'},{key:'b'},{key:'new'}]);
  });
  it('reorders actions without removing permitted commands', () => {
    expect(actionPartition(['inspect','use','favorite'],{order:['favorite','unknown','use'],hidden:['inspect']})).toEqual(['favorite','use','inspect']);
  });
  it('validates persisted data and keeps table domains independent', () => {
    expect(parseTableLayout(null)).toEqual(emptyTableLayout());
    expect(parseTableLayout({sections:{order:['a','a',2],hidden:null},columns:{spell:{order:['roll'],hidden:['range']},unknown:{order:['x']}}})).toEqual({sections:{order:['a'],hidden:[]},columns:{spell:{order:['roll'],hidden:['range']}},actions:{}});
    expect(sectionDomain('container-items:bag:gear')).toBe('container');
    expect(sectionDomain('spell:level:0')).toBe('spell');
    expect(sectionDomain('inventory:weapon')).toBe('inventory');
  });
});

it('preserves unavailable layout IDs when the supplied order changes', () => {
  expect(mergeLayoutOrder(['b','a'], ['a','missing','b','missing'])).toEqual(['b','a','missing']);
});


it('keeps encounter combat preferences separate from creature and inventory layouts',()=>{
  const combat={order:['initiative','cr'],hidden:['quantity']};
  const layout=parseTableLayout({sections:{order:['combat:live','combat:events'],hidden:[]},columns:{combat,member:{order:['vitals'],hidden:[]}},actions:{combat:{order:['remove','roll'],hidden:['remove']}}});
  expect(layout.columns.combat).toEqual(combat);
  expect(layout.columns.member).toEqual({order:['vitals'],hidden:[]});
  expect(sectionDomain('combat:live')).toBe('combat');
  expect(sectionDomain('combat:events')).toBe('combat');
  expect(sectionDomain('member:creatures')).toBe('member');
  expect(actionPartition(['roll','visibility','remove'],layout.actions.combat)).toEqual(['remove','roll','visibility']);
});
