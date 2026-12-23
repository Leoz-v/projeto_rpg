import type { Combat, EncounterBlueprint, EncounterPlaceholderLink } from './protocol';

type Variant=EncounterBlueprint['variants'][number];
export const slotKey=(row:number,slot:number)=>String(row)+':'+String(slot);
export function variantPlaceholderSlots(variant:Variant) {
  // Variable quantities must be fixed by the Host first. Never guess the set of slots.
  if(!variant.rolledQuantities&&variant.enemies.some(row=>row.min!==row.positions.length))return undefined;
  return variant.enemies.flatMap((enemy,row)=>enemy.positions.slice(0,variant.rolledQuantities?.[row]??enemy.positions.length).map((_,slot)=>({
    key:slotKey(row,slot),row,slot,monsterId:enemy.monsterId,
    plan:variant.combatPlan?.members.find(m=>m.key===slotKey(row,slot)),
  }))).filter(entry=>entry.plan?.include!==false);
}
export function samePlaceholderSlot(link:EncounterPlaceholderLink,encounterId:string,variant:string,key:string):boolean{
  return link.encounterId===encounterId&&link.variant===variant&&slotKey(link.row,link.slot)===key;
}
export function linkedMemberPlaceholders(combat:Combat|null,encounterId:string,variant?:string) {
  return (combat?.combatants??[]).flatMap(entry=>entry.placeholder?.encounterId===encounterId&&(variant===undefined||entry.placeholder.variant===variant)?[{entry,link:entry.placeholder}]:[]);
}
