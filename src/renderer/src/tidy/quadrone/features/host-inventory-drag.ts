import type { InventoryLine, ProjetoRpgIntent } from '../host-api';
import { validDragIdentity } from './drag-and-drop';

/** Wire contract from projeto_rpg renderer container-drag.ts. Distinct from generic Tidy document MIME. */
export const HOST_INVENTORY_DRAG_MIME='application/x-projeto-rpg-inventory';
export interface HostInventoryDrag { characterId:string; instanceId:string; sourceId:string|null; quantity:number; kind:'item'|'container' }
export function validInventoryIdentity(value:unknown):value is string {
  return validDragIdentity(value)&&value.length<=64;
}
function positiveQuantity(value:unknown):value is number {
  return typeof value==='number'&&Number.isSafeInteger(value)&&value>0;
}
export function parseHostInventoryDrag(raw:string|null|undefined):HostInventoryDrag|null {
  if(!raw||raw.length>1024)return null;
  try {
    const data:unknown=JSON.parse(raw);
    if(!data||typeof data!=='object'||Array.isArray(data))return null;
    const v=data as Record<string,unknown>;
    if(!validInventoryIdentity(v.characterId)||!validInventoryIdentity(v.instanceId)||(v.sourceId!==null&&!validInventoryIdentity(v.sourceId))||!positiveQuantity(v.quantity)||(v.kind!=='item'&&v.kind!=='container')||(v.kind==='container'&&v.quantity!==1))return null;
    return {characterId:v.characterId,instanceId:v.instanceId,sourceId:v.sourceId,quantity:v.quantity,kind:v.kind};
  }catch{return null;}
}
export function rootInventoryDrag(characterId:string,line:InventoryLine,rows:readonly InventoryLine[],options:{editable:boolean;inCombat:boolean;transformed:boolean;hasManager:boolean;pactInstanceId?:string}):HostInventoryDrag|null {
  if(!options.editable||options.inCombat||options.transformed||!options.hasManager||line.equipped||line.attuned||options.pactInstanceId===line.instanceId)return null;
  const matches=rows.filter(row=>row.instanceId===line.instanceId);
  if(matches.length!==1||JSON.stringify(matches[0])!==JSON.stringify(line))return null;
  return parseHostInventoryDrag(JSON.stringify({characterId,instanceId:line.instanceId,sourceId:null,quantity:line.quantity,kind:'item'}));
}
export function writeHostInventoryDrag(data:Pick<DataTransfer,'effectAllowed'|'setData'>,payload:HostInventoryDrag):boolean {
  const valid=parseHostInventoryDrag(JSON.stringify(payload));
  if(!valid)return false;
  data.effectAllowed='move';
  data.setData(HOST_INVENTORY_DRAG_MIME,JSON.stringify(valid));
  return true;
}
type TransferData=Extract<ProjetoRpgIntent,{kind:'container.transfer'}>['data'];
export function validContainerTransfer(data:TransferData):boolean {
  return validInventoryIdentity(data.characterId)&&validInventoryIdentity(data.instanceId)&&
    (data.sourceId===null||validInventoryIdentity(data.sourceId))&&(data.destinationId===null||validInventoryIdentity(data.destinationId))&&
    data.sourceId!==data.destinationId&&data.instanceId!==data.destinationId&&positiveQuantity(data.quantity)&&positiveQuantity(data.expectedQuantity)&&data.quantity<=data.expectedQuantity;
}
