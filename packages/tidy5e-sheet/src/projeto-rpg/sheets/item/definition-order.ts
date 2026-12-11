import { validDragIdentity } from '../../features/drag-and-drop';
export type DefinitionPosition='before'|'after';
export const ACTIVITY_ORDER_MIME='application/x-tidy5e-activity-order';
export const ADVANCEMENT_ORDER_MIME='application/x-tidy5e-advancement-order';
type Row={id:string};
/** Reorder within a single eligible partition, leaving other slots untouched. */
export function reorderDefinition<T extends Row>(rows:readonly T[],source:string,target:string,position:DefinitionPosition,group:(row:T)=>string|undefined):T[]|undefined {
  if(source===target||!validDragIdentity(source)||!validDragIdentity(target))return undefined;
  if(rows.some(row=>!validDragIdentity(row.id))||new Set(rows.map(row=>row.id)).size!==rows.length)return undefined;
  const from=rows.find(row=>row.id===source),to=rows.find(row=>row.id===target);
  if(!from||!to)return undefined;
  const partition=group(from);
  if(partition===undefined||group(to)!==partition)return undefined;
  const eligible=rows.filter(row=>group(row)===partition);
  const order=eligible.filter(row=>row.id!==source);
  order.splice(order.findIndex(row=>row.id===target)+(position==='after'?1:0),0,from);
  if(order.every((row,i)=>row===eligible[i]))return undefined;
  let i=0;
  return rows.map(row=>group(row)===partition?order[i++]!:row);
}
export function activityOrderGroup(row:{type:string}):string|undefined{return row.type==='order'?undefined:'activities';}
export function advancementOrderGroup(row:{level:number}):string|undefined{return Number.isInteger(row.level)&&row.level>=0&&row.level<=20?String(row.level):undefined;}
