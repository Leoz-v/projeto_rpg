import { describe, expect, it } from 'vitest';
import { vehicleOccupantRoleIntent } from './tidy-vehicle-role';

const vehicle = {
  id: 'vehicle-1',
  revision: 8,
  name: 'Aurora',
  description: 'Barco',
  hiredCrew: 2,
  occupants: [
    { characterId: 'a', role: 'crew' as const, station: 'Leme' },
    { characterId: 'b', role: 'passenger' as const, station: '' },
  ],
};

describe('Tidy vehicle role switch', () => {
  it('changes just one role via the existing authoritative intent', () => {
    expect(vehicleOccupantRoleIntent(vehicle, vehicle, 'gm', 'a')).toEqual({
      kind: 'vehicle.update',
      data: {
        vehicleId: vehicle.id, expectedRevision: 8, name: 'Aurora', description: 'Barco', hiredCrew: 2,
        occupants: [{ characterId: 'a', role: 'passenger', station: 'Leme' }, vehicle.occupants[1]],
      },
    });
    expect(vehicleOccupantRoleIntent(vehicle, vehicle, 'gm', 'b')?.data.occupants[1]?.role).toBe('crew');
    expect(vehicle.occupants[0]?.role).toBe('crew');
  });

  it('does not route player requests, stale views or ambiguous occupants', () => {
    expect(vehicleOccupantRoleIntent(vehicle, vehicle, 'player', 'a')).toBeUndefined();
    expect(vehicleOccupantRoleIntent(vehicle, { ...vehicle, revision: 9 }, 'gm', 'a')).toBeUndefined();
    expect(vehicleOccupantRoleIntent(vehicle, { ...vehicle, id: 'another-vehicle' }, 'gm', 'a')).toBeUndefined();
    expect(vehicleOccupantRoleIntent(vehicle, vehicle, 'gm', 'not-aboard')).toBeUndefined();
    expect(vehicleOccupantRoleIntent(vehicle, { ...vehicle, occupants: [...vehicle.occupants, { characterId: 'a', role: 'crew', station: 'Leme' }] }, 'gm', 'a')).toBeUndefined();
    expect(vehicleOccupantRoleIntent(vehicle, undefined, 'gm', 'a')).toBeUndefined();
  });
});
