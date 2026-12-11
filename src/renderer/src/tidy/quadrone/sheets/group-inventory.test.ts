import { describe, expect, it } from 'vitest';
import type { TidyContainerItem, TidyGroupMember } from '../host-api';
import { groupInventoryColumns, groupInventoryCellValue, groupInventoryMemberSummary, groupInventoryExpansionKey } from './group-inventory';
import { containerInventorySections } from './container-inventory';

const item = (id: string, extra: Partial<TidyContainerItem> = {}): TidyContainerItem => ({ id, name:id, quantity:1, ...extra });
describe('group inventory projection', () => {
  it('uses group weapon partition rather than combat-specific weapon columns', () => {
    const row = item('sword', {kind:'weapon', uses:{value:0,max:3}, activationTime:'Ação', price:{value:0,denomination:'PO'}});
    expect(groupInventoryColumns('weapon',[row]).map(c=>c.key)).toEqual(['uses','time','price','quantity','weight']);
    expect(groupInventoryColumns('weapon',[row]).map(c=>c.widthRems)).toEqual([4,4,5.5,5,5]);
    expect(groupInventoryCellValue(row,'uses')).toBe('0/3');
    expect(groupInventoryCellValue(row,'price')).toBe('0 PO');
  });
  it('omits unsupported optional columns and preserves native container partition', () => {
    expect(groupInventoryColumns('other',[item('legacy')]).map(c=>c.key)).toEqual(['quantity','weight']);
    expect(groupInventoryColumns('container',[item('bag')]).map(c=>c.key)).toEqual(['capacityTracker','capacityBar']);
    expect(groupInventoryColumns('loot',[item('gold',{price:{value:1,denomination:'PO'},activationTime:'Ação'})]).map(c=>c.key)).toEqual(['price','quantity','weight']);
    expect(groupInventoryCellValue(item('legacy'),'weight')).toBe('—');
  });
  it('finds authorized nested matches with the existing bounded container traversal', () => {
    const bag = item('bag',{kind:'container',containerContents:{items:[item('Gema')]}});
    expect(containerInventorySections([bag],'gema','name',['group'])[0]?.rows).toEqual([bag]);
    expect(containerInventorySections([item('bag',{kind:'container'})],'gema','name',['group'])).toEqual([]);
  });
  it('keys expansion by stable item identity and rejects ambiguous rows', () => {
    const a = item('a'), b = item('b');
    expect(groupInventoryExpansionKey(a,'g',[a,b])).toBe('a');
    expect(groupInventoryExpansionKey(a,'g',[b,a])).toBe('a');
    expect(groupInventoryExpansionKey(a,'g',[a,a])).toBeUndefined();
    expect(groupInventoryExpansionKey(item('g'),'g',[item('g')])).toBeUndefined();
  });
  it('suppresses unobservable member wealth and load', () => {
    const m:TidyGroupMember = {id:'a',name:'A',hp:{value:0,max:0},inventorySummary:{wealth:{value:0,denomination:'PO'},load:{value:0,max:100}}};
    expect(groupInventoryMemberSummary(m)).toEqual(m.inventorySummary);
    expect(groupInventoryMemberSummary({...m,canObserve:false})).toBeUndefined();
  });
});
