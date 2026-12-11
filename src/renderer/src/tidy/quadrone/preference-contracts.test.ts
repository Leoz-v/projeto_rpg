import {describe,it,expect,vi} from 'vitest';
import {TidySettingsStore,DEFAULT_TIDY_SETTINGS} from './settings/store';
import {exportVisualPreferences,importVisualPreferences} from './settings/visual-preferences';
function storage(){const values=new Map<string,string>();return {getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>{values.set(key,value);}};}
describe('preference contracts',()=>{
 it('validates writes and avoids no-op notifications',()=>{
   const store=new TidySettingsStore(storage()),listener=vi.fn();store.subscribe(listener);
   store.update({useContextMenu:true});
   store.update({colorScheme:'bad',useContextMenu:'bad'} as never);
   expect(listener).not.toHaveBeenCalled();
   store.update({useContextMenu:false,colorScheme:'bad'} as never);
   expect(store.get('useContextMenu')).toBe(false);
   expect(store.get('colorScheme')).toBe(DEFAULT_TIDY_SETTINGS.colorScheme);
   expect(listener).toHaveBeenCalledTimes(1);
 });
 it('isolates defaults and accepted drafts',()=>{
   const a=new TidySettingsStore(storage()),b=new TidySettingsStore(storage());
   expect(a.get('defaultCharacterSheetTabs')).not.toBe(b.get('defaultCharacterSheetTabs'));
   const draft=['actions'];a.set('defaultCharacterSheetTabs',draft);draft.push('inventory');
   expect(a.get('defaultCharacterSheetTabs')).toEqual(['actions']);
   a.reset();expect(a.get('defaultCharacterSheetTabs')).not.toBe(DEFAULT_TIDY_SETTINGS.defaultCharacterSheetTabs);
 });
 it('imports only complete valid visual profiles',()=>{
   const profile=exportVisualPreferences(DEFAULT_TIDY_SETTINGS);
   expect(importVisualPreferences({...profile,enableBankedInspiration:true})).toEqual(profile);
   expect(importVisualPreferences({...profile,useContextMenu:'false'})).toBeUndefined();
   expect(importVisualPreferences({colorScheme:'theme-light'})).toBeUndefined();
 });
});
