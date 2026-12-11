import { describe, expect, it } from 'vitest';
import { resolveRowActions, getRowActionWidthRems, calculateRowActionWidthRems, INVENTORY_ROW_ACTIONS, SPELL_ROW_ACTIONS } from './features/row-actions';
const data = { editable: true, inspect: true, read: false, use: true, equip: false, attune: false };
describe('native row action runtime', () => {
  it('applies eligibility, partition order, and ignores unknown/duplicate keys', () => {
    expect(resolveRowActions(INVENTORY_ROW_ACTIONS, data)).toEqual(['favorite','inspect','use','remove','section']);
    expect(resolveRowActions(INVENTORY_ROW_ACTIONS, data, ['remove','unknown','favorite','remove','read'])).toEqual(['remove','favorite']);
    expect(resolveRowActions(INVENTORY_ROW_ACTIONS, {...data, editable:false})).toEqual(['favorite','inspect','section']);
  });
  it('reserves width using the native 1.5rem buttons and 0.1875rem padding', () => {
    expect(calculateRowActionWidthRems(4)).toBe(6.1875);
    expect(getRowActionWidthRems([data,{...data,read:true}], row => resolveRowActions(INVENTORY_ROW_ACTIONS,row))).toBe(9.1875);
    expect(getRowActionWidthRems([], () => [])).toBe(1.6875);
    expect(getRowActionWidthRems([], () => [], ['a','b','c'])).toBe(4.6875);
  });
});

it('keeps preparation independent of casting eligibility', () => {
  expect(resolveRowActions(SPELL_ROW_ACTIONS, {})).toEqual(['prepare', 'favorite', 'section']);
  expect(resolveRowActions(SPELL_ROW_ACTIONS, { menu: true })).toEqual(['prepare', 'favorite', 'section', 'menu']);
});

it('ignores the removed cast button when applying an older partition', () => {
  expect(resolveRowActions(SPELL_ROW_ACTIONS, { menu: true }, ['cast', 'menu', 'prepare'])).toEqual(['menu', 'prepare']);
});
