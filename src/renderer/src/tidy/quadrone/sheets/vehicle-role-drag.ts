import {validDragIdentity} from '../features/drag-and-drop';
import type {TidyVehiclePassenger,TidyVehicleSheetData} from '../host-api';

export const VEHICLE_ROLE_DRAG_MIME='application/x-tidy5e-vehicle-role';
export interface VehicleRoleDrag {vehicleId:string;member:TidyVehiclePassenger;occupantsSnapshot:string}
export function vehicleRoleDrag(vehicle:TidyVehicleSheetData,member:TidyVehiclePassenger):VehicleRoleDrag|undefined {
  const occupants=vehicle.crewAndPassengers??[];
  if(!validDragIdentity(vehicle.id)||!validDragIdentity(member.id)||(member.role!=='crew'&&member.role!=='passenger'))return undefined;
  const matches=occupants.filter(row=>row.id===member.id);
  if(matches.length!==1||JSON.stringify(matches[0])!==JSON.stringify(member))return undefined;
  return {vehicleId:vehicle.id,member:{...member},occupantsSnapshot:JSON.stringify(occupants)};
}
/** A role change is not a transfer, station assignment or capacity calculation. */
export function resolveVehicleRoleDrop(vehicle:TidyVehicleSheetData,drag:VehicleRoleDrag,target:TidyVehiclePassenger['role']):TidyVehiclePassenger|undefined {
  if(target!=='crew'&&target!=='passenger')return undefined;
  if(drag.vehicleId!==vehicle.id||drag.member.role===target||drag.occupantsSnapshot!==JSON.stringify(vehicle.crewAndPassengers??[]))return undefined;
  return vehicleRoleDrag(vehicle,drag.member)?drag.member:undefined;
}
