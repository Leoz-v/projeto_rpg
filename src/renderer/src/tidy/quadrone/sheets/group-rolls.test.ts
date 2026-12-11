import { describe, expect, it } from 'vitest';
import type { TidyGroupMember } from '../host-api';
import { eligibleGroupRollMembers } from './group-rolls';
const m = (id:string, extra:Partial<TidyGroupMember>={}):TidyGroupMember=>({id,name:id,hp:{value:1,max:1},abilities:{str:{mod:0,save:-1}},skills:{athletics:{total:0}},...extra});
describe('group roll selection',()=>{
  it('retains known zero and negative values, excludes hidden and unavailable members',()=>{
    const members=[m('a'),m('b',{canObserve:false}),m('c',{contributesStatistics:false}),m('d',{actorType:'vehicle'}),m('e',{abilities:{},skills:{}})];
    expect(eligibleGroupRollMembers(members,{kind:'ability',ability:'str'}).map(row=>row.id)).toEqual(['a']);
    expect(eligibleGroupRollMembers(members,{kind:'save',ability:'str'}).map(row=>row.id)).toEqual(['a']);
    expect(eligibleGroupRollMembers(members,{kind:'skill',skill:'athletics'}).map(row=>row.id)).toEqual(['a']);
  });
  it('excludes ambiguous member identities and passive-only skills',()=>{
    expect(eligibleGroupRollMembers([m('a'),m('a'),m('b',{skills:{athletics:{passive:12}}})],{kind:'skill',skill:'athletics'})).toEqual([]);
  });
});
