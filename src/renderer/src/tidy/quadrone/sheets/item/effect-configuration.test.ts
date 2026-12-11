import { describe, expect, it } from 'vitest';
import type { TidyItemSheetData, TidyItemEffect } from '../../host-api';
import { buildEffectContextMenu } from '../../context-menu/builders';
import { changeEffect, currentEffect, saveEffect, effectReferenced, validEffectConfiguration, validEffectFilter, validEffectIds, effectDurationLabel } from './effect-configuration';
const effect: TidyItemEffect = { id: 'a', name: 'Shield', configuration: { kind: 'base', changes: [{ id: 'c', key: 'system.attributes.ac', type: 'add', value: '@prof' }] } };
const item: TidyItemSheetData = { id: 'item', name: 'Shield', subtype: 'equipment', effects: [effect] };
describe('item effect definitions', () => {
  it('validates opaque change definitions, priorities and filter JSON without evaluation', () => {
    expect(validEffectConfiguration(effect.configuration)).toBe(true);
    expect(validEffectFilter('{"k":"roll.test"}')).toBe(true);
    expect(validEffectFilter('[]')).toBe(false);
    expect(validEffectFilter('not JSON')).toBe(false);
    expect(validEffectConfiguration({ kind: 'base', changes: [{ id: 'c', key: '', type: 'add', value: '1' }] })).toBe(false);
    expect(validEffectConfiguration({ kind: 'base', changes: [{ id: 'c', key: 'x', type: 'add', value: '1', priority: 1.5 }] })).toBe(false);
    expect(validEffectConfiguration({ kind: 'base', changes: [{ id: 'c', key: 'x', type: 'add', value: '1', priority: -1 }] })).toBe(true);
  });
  it('checks durations and condition-level restrictions', () => {
    expect(validEffectConfiguration({ kind: 'base', changes: [], duration: { seconds: 0 } })).toBe(true);
    expect(effectDurationLabel({ kind: 'base', changes: [], duration: { seconds: 0 } })).toBe('0 s');
    expect(validEffectConfiguration({ kind: 'base', changes: [], duration: { seconds: 60, rounds: 1 } })).toBe(false);
    expect(validEffectConfiguration({ kind: 'condition', changes: [], condition: { type: 'exhaustion', level: 1 } })).toBe(true);
    expect(validEffectConfiguration({ kind: 'condition', changes: [], condition: { type: 'exhaustion', level: 0 } })).toBe(false);
    expect(validEffectConfiguration({ kind: 'enchantment', changes: [], conditions: '{}' })).toBe(false);
  });
  it('protects linked effects from deletion, transfer and toggle', () => {
    const linked: TidyItemSheetData = { ...item, activities: [{ id: 'attack', name: 'Attack', type: 'attack', configuration: { appliedEffects: [{ effectId: 'a' }] } }] };
    expect(effectReferenced(linked, 'a')).toBe(true);
    expect(changeEffect(linked, effect, 'delete', true)).toBeUndefined();
    expect(changeEffect(linked, effect, 'toggle', true)).toBeUndefined();
    expect(saveEffect(linked, effect, { ...effect, configuration: { kind: 'base', changes: [], transfer: true } }, true)).toBeUndefined();
    const modified: TidyItemSheetData = { ...item, advancements: [{ id: 'adv', level: 1, title: 'Mod', type: 'ModifyItem', configuration: { kind: 'ModifyItem', changes: [{ id: 'x', effectId: 'a', identifiers: ['weapon'] }] } }] };
    expect(changeEffect(modified, effect, 'delete', true)).toBeUndefined();
  });
  it('requires latest unlocked snapshot and clones change identities', () => {
    expect(saveEffect(item, effect, { ...effect, name: 'New' }, false)).toBeUndefined();
    expect(saveEffect(item, { ...effect, name: 'Stale' }, { ...effect, name: 'New' }, true)).toBeUndefined();
    expect(saveEffect(item, effect, { ...effect, name: 'New' }, true)?.[0]?.name).toBe('New');
    expect(changeEffect(item, effect, 'duplicate', true, 'b')?.[1]?.configuration?.changes[0]?.id).toBe('b:0');
    expect(changeEffect(item, effect, 'delete', true)).toEqual([]);
    expect(changeEffect({ ...item, effects: [effect, effect] }, effect, 'toggle', true)).toBeUndefined();
  });
});


it('validates status references without normalizing imported IDs or evaluating filters', () => {
  expect(validEffectIds(undefined)).toBe(true);
  expect(validEffectIds([])).toBe(true);
  expect(validEffectIds(['custom:status', 'exhaustion'])).toBe(true);
  expect(validEffectIds(['a', 'a'])).toBe(false);
  expect(validEffectIds([' '])).toBe(false);
  expect(validEffectIds(['x'.repeat(513)])).toBe(false);
  expect(validEffectFilter('null')).toBe(false);
  expect(validEffectFilter('1')).toBe(false);
  expect(validEffectFilter('{"custom":{"test":true}}')).toBe(true);
});

describe('effect command eligibility',()=>{
  const noop=()=>{};
  it('keeps state, definition and destructive commands separate',()=>{
    const items=buildEffectContextMenu({canEdit:true,disabled:true,onToggle:noop,onEdit:noop,onDuplicate:noop,onDelete:noop});
    expect(items.map(row=>row.id)).toEqual(['toggle','edit','duplicate','delete']);
    expect(items.map(row=>row.group)).toEqual(['state','common','common','be-careful']);
    expect(items[0]?.icon).toBe('fas fa-check fa-fw');
  });
  it('does not expose generic toggle or deletion for concentration',()=>{
    expect(buildEffectContextMenu({canEdit:true,concentration:true,onToggle:noop,onDelete:noop,onBreakConcentration:noop}).map(row=>row.id)).toEqual(['concentration']);
    expect(buildEffectContextMenu({canEdit:false,onInspect:noop,onToggle:noop,onEdit:noop,onDelete:noop}).map(row=>row.id)).toEqual(['inspect']);
    expect(buildEffectContextMenu({canEdit:true,inFavorites:true,onDuplicate:noop,onDelete:noop,onToggleFavorite:noop}).map(row=>row.id)).toEqual(['favorite']);
  });
  it('rejects absent and ambiguous effect identities before mutation',()=>{
    const missing={...effect,id:''};
    expect(currentEffect({...item,effects:[missing]},missing)).toBeUndefined();
    expect(changeEffect({...item,effects:[missing]},missing,'delete',true)).toBeUndefined();
    expect(currentEffect({...item,effects:[effect,effect]},effect)).toBeUndefined();
  });
});
