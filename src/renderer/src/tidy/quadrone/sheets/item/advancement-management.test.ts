import { describe, expect, it } from 'vitest';
import { advancementSections, changeAdvancement, saveAdvancement } from './advancement-management';
import type { TidyItemAdvancement } from '../../host-api';

const first: TidyItemAdvancement = { id: 'a', title: 'First', type: 'feature', level: 2 };
const second: TidyItemAdvancement = { id: 'b', title: 'Second', type: 'choice', level: 2 };
const any: TidyItemAdvancement = { id: 'c', title: 'Any', type: 'effect', level: 0 };
describe('native advancement sections', () => {
  it('groups by level and retains host order and invalid rows', () => {
    const unknown = { ...first, id: 'd', level: 99 };
    const input = [second, any, first, unknown];
    expect(advancementSections(input).map(section => [section.key, section.rows.map(row => row.id)])).toEqual([
      ['unconfigured', ['d']], ['0', ['c']], ['2', ['b', 'a']],
    ]);
    expect(input.map(row => row.id)).toEqual(['b', 'c', 'a', 'd']);
    expect(advancementSections([])).toEqual([]);
  });
  it('guards deletion and duplication and preserves imported metadata', () => {
    const entry = { ...first, extra: { flag: true } };
    expect(changeAdvancement([entry, second], entry, 'duplicate', true, 'e')).toEqual([entry, second, { ...entry, id: 'e', title: 'First (cópia)' }]);
    expect(changeAdvancement([first, second], first, 'delete', true)).toEqual([second]);
    expect(changeAdvancement([first, second], first, 'delete', false)).toBeUndefined();
    expect(changeAdvancement([first, second], first, 'duplicate', true, 'b')).toBeUndefined();
    expect(changeAdvancement([{ ...first, level: 3 }, second], first, 'delete', true)).toBeUndefined();
    expect(changeAdvancement([second], first, 'delete', true)).toBeUndefined();
  });
});


it('saves only a unique current advancement while preserving unrelated host changes', () => {
  const next = {...first,title:'Updated'};
  const updatedOther = {...second,title:'Host update'};
  expect(saveAdvancement([first,updatedOther],first,next,'class',true)).toEqual([next,updatedOther]);
  expect(saveAdvancement([first,first],first,next,'class',true)).toBeUndefined();
  expect(saveAdvancement([first,updatedOther],first,next,'class',false)).toBeUndefined();
  expect(saveAdvancement([{...first,level:3}],first,next,'class',true)).toBeUndefined();
  expect(saveAdvancement([],undefined,{...first,type:'ItemGrant'},'weapon',true)).toBeUndefined();
  expect(changeAdvancement([first,first],first,'delete',true)).toBeUndefined();
  const projected = {...first,value:0};
  expect(changeAdvancement([projected],projected,'duplicate',true,'copy')?.[1]?.value).toBeUndefined();
});
