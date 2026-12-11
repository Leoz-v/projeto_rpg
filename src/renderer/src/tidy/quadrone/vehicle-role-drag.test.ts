import {describe,it,expect} from 'vitest';
import {vehicleRoleDrag,resolveVehicleRoleDrop,VEHICLE_ROLE_DRAG_MIME} from './sheets/vehicle-role-drag';
import type {TidyVehicleSheetData,TidyVehiclePassenger} from './host-api';
import {TIDY_DRAG_MIME} from './features/drag-and-drop';
const member:TidyVehiclePassenger={id:'pc',name:'PC',role:'crew',station:'Helm'};
const vehicle:TidyVehicleSheetData={id:'boat',name:'Boat',ac:12,hp:{value:10,max:10},crewAndPassengers:[member]};
describe('vehicle role drop',()=>{
 it('accepts only the opposite role without rewriting member state',()=>{
   const drag=vehicleRoleDrag(vehicle,member)!;
   expect(resolveVehicleRoleDrop(vehicle,drag,'passenger')).toEqual(member);
   expect(resolveVehicleRoleDrop(vehicle,drag,'crew')).toBeUndefined();
   expect(VEHICLE_ROLE_DRAG_MIME).not.toBe(TIDY_DRAG_MIME);
 });
 it('rejects ambiguous or stale occupants and foreign vehicles',()=>{
   const drag=vehicleRoleDrag(vehicle,member)!;
   expect(vehicleRoleDrag({...vehicle,crewAndPassengers:[member,member]},member)).toBeUndefined();
   expect(resolveVehicleRoleDrop({...vehicle,id:'other'},drag,'passenger')).toBeUndefined();
   expect(resolveVehicleRoleDrop({...vehicle,crewAndPassengers:[{...member,station:'Other'}]},drag,'passenger')).toBeUndefined();
   expect(resolveVehicleRoleDrop({...vehicle,crewAndPassengers:[]},drag,'passenger')).toBeUndefined();
 });
});
