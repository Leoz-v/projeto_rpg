/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, it, expect, vi } from 'vitest';
import { CONDITIONS, CREATURE_TYPES, WEAPON_MASTERIES } from 'rules-engine/schemas';
import { CONDITION_SUMMARIES } from '../../../../shared/condition-summaries';
import { CREATURE_TYPE_SUMMARIES, MASTERY_SUMMARIES } from '../../../../shared/reference-summaries';
import { TidySettingsStore, DEFAULT_TIDY_SETTINGS } from './settings/store';
import { SYNCED_VISUAL_KEYS, exportVisualPreferences, importVisualPreferences } from './settings/visual-preferences';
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
   expect(importVisualPreferences({...profile,useContextMenu:'false'})).toEqual(undefined);
   expect(importVisualPreferences({colorScheme:'theme-light'})).toBeUndefined();
 });
 it('wires every synced visual preference to sheet UI and provides complete SRD summaries', () => {
   for (const condition of CONDITIONS) expect(CONDITION_SUMMARIES[condition].trim().length).toBeGreaterThan(10);
   for (const mastery of WEAPON_MASTERIES) expect(MASTERY_SUMMARIES[mastery].trim().length).toBeGreaterThan(10);
   for (const creatureType of CREATURE_TYPES) expect(CREATURE_TYPE_SUMMARIES[creatureType].trim().length).toBeGreaterThan(10);
   const consumers = [
     './TidyHeader.tsx',
     './TidySidebar.tsx',
     './tabs/ActionsTab.tsx',
     './tabs/EffectsTab.tsx',
     './sheets/TidyNpcSheet.tsx',
     './sheets/item/ItemPresentation.tsx',
     './components/CharacterFavorites.tsx',
     './components/NpcTraits.tsx',
     './applications/SettingsDialogs.tsx',
     './theme/engine.ts',
     './sheets/item/ItemActivitiesTab.tsx',
   ].map((rel) => readFileSync(new URL(rel, import.meta.url), 'utf8')).join('\n');
   for (const key of SYNCED_VISUAL_KEYS) {
     expect(consumers).toContain(key);
   }
 });
});
