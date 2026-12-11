import {describe,it,expect} from 'vitest';
import {sidebarPreferencePatch,sidebarSnapshot,DEFAULT_SIDEBAR_TABS} from './settings/sidebar-preferences';
describe('sidebar configuration transactions',()=>{
 const state={characterSidebarTabs:{pc:['skills','future-tab'],other:['traits']},characterSidebarSelection:{pc:'skills',other:'traits'}};
 const expected=sidebarSnapshot(state,'pc');
 it('preserves unavailable tabs and unrelated actors on a normal save',()=>{
   const patch=sidebarPreferencePatch(state,'pc',expected,['traits']);
   expect(patch).toEqual({characterSidebarTabs:{pc:['traits','future-tab'],other:['traits']},characterSidebarSelection:{pc:'traits',other:'traits'}});
   expect(sidebarPreferencePatch(state,'pc',expected,['skills'])).toEqual({});
 });
 it('rejects stale drafts and removes only the selected override on reset',()=>{
   expect(sidebarPreferencePatch(state,'pc','stale',['traits'])).toBeUndefined();
   expect(sidebarPreferencePatch(state,'pc',expected,[])).toBeUndefined();
   expect(sidebarPreferencePatch(state,'pc',expected,DEFAULT_SIDEBAR_TABS,true)).toEqual({characterSidebarTabs:{other:['traits']},characterSidebarSelection:{pc:'favorites',other:'traits'}});
 });
 it('preserves a still-valid selection on reset',()=>{
   const selected={...state,characterSidebarSelection:{pc:'skills-and-traits',other:'traits'}};
   expect(sidebarPreferencePatch(selected,'pc',expected,DEFAULT_SIDEBAR_TABS,true)?.characterSidebarSelection).toEqual(selected.characterSidebarSelection);
 });
});
