import { describe, it, expect } from 'vitest';
import { ACTIVITY_COLUMNS } from './activity-columns';
import { visibleItemColumns } from '../../components/TidyItemTable';
import { activityIcon, activityEffectRows } from './activity-table-presentation';
import type { TidyItemActivity, TidyItemEffect } from '../../host-api';
describe('activity table presentation', () => {
  it('uses known local icon fallbacks', () => {
    expect(activityIcon('attack')).toBe('weapon');
    expect(activityIcon('enchant')).toBe('enchantment');
    expect(activityIcon('custom')).toBe('feature');
  });
  it('keeps direct effect declarations and level zero without resolving ambiguous IDs', () => {
    const entry: TidyItemActivity = {id:'a',name:'Attack',type:'attack',configuration:{appliedEffects:[{effectId:'x',minLevel:0,maxLevel:2},{effectId:'y'},{effectId:'z'}]}};
    const x: TidyItemEffect = {id:'x',name:'X',disabled:true};
    const y: TidyItemEffect = {id:'y',name:'Y'};
    expect(activityEffectRows(entry,[x,y,y])).toEqual([
      {key:'x:0',name:'X',unavailable:false,disabled:true,levels:'0–2'},
      {key:'y:1',name:'y',unavailable:true,disabled:false,levels:undefined},
      {key:'z:2',name:'z',unavailable:true,disabled:false,levels:undefined},
    ]);
  });
});

it('keeps all three activity columns at sufficient widths and hides lower-priority ones first',()=>{
  expect(visibleItemColumns(ACTIVITY_COLUMNS, 500,16,2,10).map(col=>col.key)).toEqual(['uses','time','formulas']);
  expect(visibleItemColumns(ACTIVITY_COLUMNS, 280,16,2,10).map(col=>col.key)).toEqual(['uses']);
  expect(visibleItemColumns(ACTIVITY_COLUMNS, 180,16,2,10)).toEqual([]);
});
