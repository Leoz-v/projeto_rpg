import type { Intent, RegisteredVehicle, Role } from '../../../shared/protocol';

type VehicleRoleSource = Pick<RegisteredVehicle, 'id' | 'revision' | 'name' | 'description' | 'occupants' | 'hiredCrew'>;

/** Convert a visible role switch into the existing revision-bound vehicle update.
 * The session still decides capacity, travel and permission constraints. */
export function vehicleOccupantRoleIntent(
  rendered: Pick<RegisteredVehicle, 'id' | 'revision'>,
  current: VehicleRoleSource | undefined,
  role: Role,
  characterId: string,
): Extract<Intent, { kind: 'vehicle.update' }> | undefined {
  if (role !== 'gm' || !current || current.id !== rendered.id || current.revision !== rendered.revision) return;
  const matches = current.occupants.filter(occupant => occupant.characterId === characterId);
  if (matches.length !== 1) return;
  return {
    kind: 'vehicle.update',
    data: {
      vehicleId: current.id,
      expectedRevision: current.revision,
      name: current.name,
      description: current.description,
      hiredCrew: current.hiredCrew,
      occupants: current.occupants.map(occupant => occupant.characterId === characterId
        ? { ...occupant, role: occupant.role === 'crew' ? 'passenger' : 'crew' }
        : occupant),
    },
  };
}
