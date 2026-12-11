import {moveFavorite,type FavoritePosition} from './favorite-order';
import {validDragIdentity} from './drag-and-drop';

export type PinResource='default'|'quantity'|'limited-uses'|'none';
export interface TabPinPreference {id:string;alias?:string;resource?:PinResource}
export function isTabPinPreference(value:unknown):value is TabPinPreference {
  if(!value||typeof value!=='object'||Array.isArray(value))return false;
  const row=value as Partial<TabPinPreference>;
  return validDragIdentity(row.id)&&(row.alias===undefined||(typeof row.alias==='string'&&row.alias.length<=128))&&
    (row.resource===undefined||row.resource==='default'||row.resource==='quantity'||row.resource==='limited-uses'||row.resource==='none');
}
export function validTabPinList(value:unknown):value is TabPinPreference[]{
  return Array.isArray(value)&&value.every(isTabPinPreference)&&new Set(value.map(row=>row.id)).size===value.length;
}
/** Undefined means legacy inheritance; an explicitly empty tab stays empty. */
export function effectiveTabPins(saved:readonly TabPinPreference[]|undefined,favorites:ReadonlySet<string>):TabPinPreference[]{
  return saved===undefined?[...favorites].filter(validDragIdentity).map(id=>({id})):saved.map(row=>({...row}));
}
/** Compare the menu's observed membership with the latest preferences. */
export function changeTabPinMembership(rows: readonly TabPinPreference[], id: string, wasPinned: boolean): readonly TabPinPreference[] {
  if (!validDragIdentity(id) || rows.some(row => row.id === id) !== wasPinned) return rows;
  return wasPinned ? rows.filter(row => row.id !== id) : [...rows, { id }];
}
export function tabPinScope(campaignId: string, playerId: string, characterId: string, tab: string): string {
  return JSON.stringify([campaignId, playerId, characterId, tab]);
}
export function reorderTabPins(rows:readonly TabPinPreference[],id:string,target:string,position:FavoritePosition):TabPinPreference[]{
  const order=new Set(rows.map(row=>row.id));
  const next=moveFavorite(order,id,target,position);
  const byId=new Map(rows.map(row=>[row.id,row]));
  return [...next].map(key=>byId.get(key)!);
}
export function pinCounter(preference:TabPinPreference|undefined,available:{defaultValue?:number|string;quantity?:number;uses?:string}):number|string|undefined {
  switch(preference?.resource){
    case 'none':return undefined;
    case 'quantity':return available.quantity;
    case 'limited-uses':return available.uses;
    default:return available.defaultValue;
  }
}
