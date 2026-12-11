import {validDragIdentity} from './drag-and-drop';
export const CONFIGURATION_SORT_MIME='application/x-tidy5e-configuration-sort';
export interface ConfigurationDrag {id:string;order:readonly string[]}
export function validConfigurationOrder(order:readonly string[]):boolean {
  return order.every(validDragIdentity)&&new Set(order).size===order.length;
}
export function currentConfigurationDrag(drag:ConfigurationDrag|null,order:readonly string[],types:readonly string[]):drag is ConfigurationDrag {
  return !!drag&&types.includes(CONFIGURATION_SORT_MIME)&&validConfigurationOrder(order)&&order.includes(drag.id)&&
    drag.order.length===order.length&&drag.order.every((id,index)=>id===order[index]);
}
