import { describe, expect, it } from 'vitest';
import { changeActivity, saveActivity } from './activity-management';
import { buildActivityContextMenu } from '../../context-menu/builders';
import type { TidyItemActivity } from '../../host-api';

const first: TidyItemActivity = { id: 'a', name: 'Attack', type: 'attack', damage: '1d6', activation: 'action' };
const second: TidyItemActivity = { id: 'b', name: 'Heal', type: 'heal' };

describe('activity definition actions', () => {
  it('duplicates full data without changing existing entries', () => {
    const result = changeActivity([first, second], first, 'duplicate', true, 'c');
    expect(result).toEqual([first, second, { ...first, id: 'c', name: 'Attack (cópia)' }]);
    expect(result?.[2]).not.toBe(first);
    expect(changeActivity([first, second], first, 'duplicate', true, 'b')).toBeUndefined();
  });
  it('only deletes the selected current entry and rejects read-only or stale changes', () => {
    expect(changeActivity([first, second], first, 'delete', true)).toEqual([second]);
    expect(changeActivity([first, second], first, 'delete', false)).toBeUndefined();
    expect(changeActivity([first, second], first, 'duplicate', false, 'c')).toBeUndefined();
    expect(changeActivity([{ ...first, damage: '2d6' }, second], first, 'delete', true)).toBeUndefined();
    expect(changeActivity([second], first, 'duplicate', true, 'c')).toBeUndefined();
  });
  it('does not mutate system-managed facility order activities', () => {
    const order = { id: 'order', name: 'Facility order', type: 'order' };
    expect(changeActivity([order], order, 'delete', true)).toBeUndefined();
    expect(changeActivity([order], order, 'duplicate', true, 'new')).toBeUndefined();
  });
  it('keeps definition actions separate from host use permissions', () => {
    const noop = () => {};
    expect(buildActivityContextMenu({ canEdit: true, onUse: noop, onEdit: noop, onDuplicate: noop, onDelete: noop }).map(x => x.id)).toEqual(['edit', 'duplicate', 'use', 'delete']);
    expect(buildActivityContextMenu({ canEdit: false, onUse: noop, onEdit: noop, onDuplicate: noop, onDelete: noop }).map(x => x.id)).toEqual(['use']);
    expect(buildActivityContextMenu({ canEdit: false }).length).toBe(0);
  });
});


it('commits only the edited definition to current host entries and rechecks dependencies', () => {
  const next = {...first,name:'Updated'};
  const other = {...second,name:'Host change'};
  expect(saveActivity([first,other],first,next,true)).toEqual([next,other]);
  expect(saveActivity([first,first],first,next,true)).toBeUndefined();
  expect(saveActivity([first],first,next,false)).toBeUndefined();
  expect(saveActivity([{...first,damage:'2d6'}],first,next,true)).toBeUndefined();
  const forward: TidyItemActivity = {id:'f',name:'Forward',type:'forward',forwardTargetId:'b'};
  expect(saveActivity([second],undefined,forward,true)).toEqual([second,forward]);
  expect(saveActivity([],undefined,forward,true)).toBeUndefined();
  const linked: TidyItemActivity = {...first,configuration:{appliedEffects:[{effectId:'e'}]}};
  expect(saveActivity([first],first,linked,true,[])).toBeUndefined();
  expect(saveActivity([first],first,linked,true,[{id:'e',name:'Effect',configuration:{kind:'enchantment',changes:[],riders:{activities:['a']}}}])).toBeUndefined();
  expect(changeActivity([first,first],first,'delete',true)).toBeUndefined();
  const instance: TidyItemActivity = {...first,uses:{scope:'activity',available:0,max:2}};
  expect(changeActivity([instance],instance,'duplicate',true,'copy')?.[1]?.uses).toBeUndefined();
});

 it('exposes read-only inspection and keeps special activity execution independent', () => {
    const noop = () => {};
    expect(buildActivityContextMenu({canEdit:false,onInspect:noop,onEdit:noop,onUse:noop}).map(item=>item.id)).toEqual(['inspect','use']);
    expect(buildActivityContextMenu({canEdit:true,configurable:false,onInspect:noop,onEdit:noop,onDuplicate:noop,onDelete:noop,onUse:noop}).map(item=>item.id)).toEqual(['use']);
    expect(buildActivityContextMenu({canEdit:true,inFavorites:true,onEdit:noop,onDuplicate:noop,onDelete:noop,onToggleFavorite:noop,onTogglePin:noop}).map(item=>item.id)).toEqual(['edit','favorite','pin']);
    expect(buildActivityContextMenu({canEdit:true,onDuplicate:noop,onUse:noop,onDelete:noop}).map(item=>item.group)).toEqual(['common','action','be-careful']);
  });
