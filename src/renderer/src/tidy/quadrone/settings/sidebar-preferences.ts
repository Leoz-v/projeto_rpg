import type {TidySidebarTabId} from '../types';
import type {TidySettingsState} from './types';
import type {TidySettingsStore} from './store';

export const DEFAULT_SIDEBAR_TABS:readonly TidySidebarTabId[]=['favorites','skills-and-traits'];
const supported:readonly TidySidebarTabId[]=['favorites','skills-and-traits','skills','traits'];
export function isSidebarTabId(id:unknown):id is TidySidebarTabId {
  return supported.some(value=>value===id);
}
export function normalizeSidebarTabs(value:unknown):TidySidebarTabId[]{
  const ids=Array.isArray(value)?[...new Set(value.filter(isSidebarTabId))]:[];
  return ids.length?ids:[...DEFAULT_SIDEBAR_TABS];
}
type SidebarState=Pick<TidySettingsState,'characterSidebarTabs'|'characterSidebarSelection'>;
export function sidebarSnapshot(state:SidebarState,id:string):string {
  return JSON.stringify(Object.hasOwn(state.characterSidebarTabs,id)?state.characterSidebarTabs[id]:null);
}
export function sidebarPreferencePatch(state:SidebarState,id:string,expected:string,next:readonly TidySidebarTabId[],reset=false):Partial<SidebarState>|undefined {
  if(sidebarSnapshot(state,id)!==expected||!next.length||!next.every(isSidebarTabId))return undefined;
  const config={...state.characterSidebarTabs};
  const selection={...state.characterSidebarSelection};
  const ids=reset?[...DEFAULT_SIDEBAR_TABS]:normalizeSidebarTabs(next);
  if(reset)delete config[id];
  else {
    const previous=Object.hasOwn(config,id)?config[id]:undefined;
    const unavailable=(previous??[]).filter(key=>!isSidebarTabId(key));
    if(JSON.stringify(ids)===JSON.stringify(normalizeSidebarTabs(previous)))return {};
    Object.defineProperty(config,id,{value:[...ids,...new Set(unavailable)],writable:true,enumerable:true,configurable:true});
  }
  const selected=Object.hasOwn(selection,id)?selection[id]:undefined;
  if(!isSidebarTabId(selected)||!ids.includes(selected))Object.defineProperty(selection,id,{value:ids[0]!,writable:true,enumerable:true,configurable:true});
  return {characterSidebarTabs:config,characterSidebarSelection:selection};
}
export function saveSidebarPreferences(store:TidySettingsStore,id:string,expected:string,next:readonly TidySidebarTabId[],reset=false):boolean {
  const patch=sidebarPreferencePatch(store.getSnapshot(),id,expected,next,reset);
  if(!patch)return false;
  store.update(patch);return true;
}
