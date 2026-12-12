import { isMovementBlocked } from '../../../shared/collision';
import { type GameMap, type Point, type Token, WORLD_UNITS_PER_CELL } from '../../../shared/protocol';
import { checkTokenMovement3d, type TokenMovement3dCheck } from '../canvas3d/render/groundSurface3d';
import { TILE_SIZE_METERS } from '../canvas3d/terrain/constants';
import { tokenSide } from './geometry';

export type TokenMoveMode = 'walk' | 'drag';

export interface TopDownMovementSurface extends Pick<TokenMovement3dCheck, 'grid' | 'walkableSurfaces' | 'blockingObstacles'> {
  readonly propLightByCollider: ReadonlyMap<string, string>;
}

export function mapMoveDirection(code: string): { forward: -1 | 0 | 1; strafe: -1 | 0 | 1 } | null {
  switch (code) {
    case 'KeyW': case 'ArrowUp': return { forward: 1, strafe: 0 };
    case 'KeyS': case 'ArrowDown': return { forward: -1, strafe: 0 };
    case 'KeyA': case 'ArrowLeft': return { forward: 0, strafe: -1 };
    case 'KeyD': case 'ArrowRight': return { forward: 0, strafe: 1 };
    default: return null;
  }
}

/** Prévia local: o Host ainda valida toda intenção de movimento. */
export function canTraverseMap(
  map: Pick<GameMap, 'walls' | 'scene3d' | 'propLightOverrides'>,
  token: Pick<Token, 'position' | 'size' | 'elevation'>,
  to: Point,
  role: 'gm' | 'player',
  mode: TokenMoveMode,
  surface?: TopDownMovementSurface,
): boolean {
  if (role === 'gm' && mode === 'drag') return true;
  const side = tokenSide(token.size) / WORLD_UNITS_PER_CELL;
  const center = (p: Point): Point => ({
    x: p.x / WORLD_UNITS_PER_CELL + side / 2,
    y: p.y / WORLD_UNITS_PER_CELL + side / 2,
  });
  const from = center(token.position);
  const dest = center(to);
  if (!map.scene3d) return isMovementBlocked(from, dest, map.walls, 'surface') === null;
  // Sem a prévia 3D, ainda não sabemos onde estão os obstáculos de superfície.
  if (!surface) return false;
  const present = ({ id }: { id: string }): boolean => {
    const lightId = surface.propLightByCollider.get(id);
    return lightId === undefined || map.propLightOverrides[lightId] !== 'removed';
  };
  return !checkTokenMovement3d({
    grid: surface.grid,
    fromX: from.x * TILE_SIZE_METERS, fromZ: from.y * TILE_SIZE_METERS,
    toX: dest.x * TILE_SIZE_METERS, toZ: dest.y * TILE_SIZE_METERS,
    sideMeters: side * TILE_SIZE_METERS, elevationFeet: token.elevation, walls: map.walls,
    walkableSurfaces: surface.walkableSurfaces.filter(present),
    blockingObstacles: surface.blockingObstacles.filter(present),
  }).blocked;
}
