import {describe,it,expect,vi} from 'vitest';
import {parseHostInventoryDrag,rootInventoryDrag,writeHostInventoryDrag,HOST_INVENTORY_DRAG_MIME,validContainerTransfer} from './features/host-inventory-drag';
import type {InventoryLine} from './host-api';
describe('host inventory drag contract',()=>{
 const line:InventoryLine={instanceId:'item',name:'Item',quantity:2,equipped:false,attuned:false,requiresAttunement:false};
 const options={editable:true,inCombat:false,transformed:false,hasManager:true};
 const payload={characterId:'pc',instanceId:'item',sourceId:null,quantity:2,kind:'item'} as const;
 it('preserves native wire identity and quantity',()=>{
   expect(rootInventoryDrag('pc',line,[line],options)).toEqual(payload);
   const data={effectAllowed:'none' as DataTransfer['effectAllowed'],setData:vi.fn()};
   expect(writeHostInventoryDrag(data,payload)).toBe(true);
   expect(data.setData).toHaveBeenCalledWith(HOST_INVENTORY_DRAG_MIME,JSON.stringify(payload));
   expect(data.effectAllowed).toBe('move');
 });
 it('rejects malformed, stale and blocked rows',()=>{
   for(const row of [{...payload,quantity:0},{...payload,sourceId:' '},{...payload,kind:'container'},{...payload,instanceId:'x'.repeat(65)}])expect(parseHostInventoryDrag(JSON.stringify(row))).toBeNull();
   expect(rootInventoryDrag('pc',line,[line,line],options)).toBeNull();
   expect(rootInventoryDrag('pc',line,[{...line,quantity:3}],options)).toBeNull();
   expect(rootInventoryDrag('pc',line,[line],{...options,inCombat:true})).toBeNull();
   expect(rootInventoryDrag('pc',line,[line],{...options,pactInstanceId:'item'})).toBeNull();
 });
 it('does not dispatch impossible transfers',()=>{
   const data={characterId:'pc',instanceId:'item',sourceId:null,destinationId:'bag',quantity:1,expectedQuantity:2};
   expect(validContainerTransfer(data)).toBe(true);
   expect(validContainerTransfer({...data,quantity:3})).toBe(false);
   expect(validContainerTransfer({...data,destinationId:null})).toBe(false);
   expect(validContainerTransfer({...data,destinationId:'item'})).toBe(false);
 });
});
