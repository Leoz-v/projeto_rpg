import {validDragIdentity} from './drag-and-drop';
export function validConfigurationOrder(order:readonly string[]):boolean {
  return order.every(validDragIdentity)&&new Set(order).size===order.length;
}
