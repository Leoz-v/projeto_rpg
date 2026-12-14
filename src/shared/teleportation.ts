import { spaceSquares } from 'rules-engine';
import { type GameMap, type Point, type Token, type WallSegment, wallBlocksMovement, WORLD_UNITS_PER_CELL } from './protocol';

const FEET_PER_CELL = 5;
type FootprintToken = Pick<Token, 'id' | 'mapId' | 'position' | 'size'>;

function overlapsWall(wall: WallSegment, x: number, y: number, side: number): boolean {
  // Clip the wall against the open interior: touching the boundary is allowed.
  let lo = 0;
  let hi = 1;
  for (const [start, delta, min, max] of [
    [wall.x1, wall.x2 - wall.x1, x, x + side],
    [wall.y1, wall.y2 - wall.y1, y, y + side],
  ] as const) {
    if (delta === 0) {
      if (start <= min || start >= max) return false;
      continue;
    }
    const a = (min - start) / delta;
    const b = (max - start) / delta;
    lo = Math.max(lo, Math.min(a, b));
    hi = Math.min(hi, Math.max(a, b));
    if (lo >= hi) return false;
  }
  return lo < hi;
}

/** Pure destination checks. No route traversal, walking speed or movement collision. */
export function teleportDestinationProblem(
  map: Pick<GameMap, 'id' | 'width' | 'height' | 'walls'>,
  token: FootprintToken,
  destination: Point,
  tokens: readonly FootprintToken[],
  distanceFeet: number,
): 'bounds' | 'range' | 'blocked' | undefined {
  const unit = WORLD_UNITS_PER_CELL;
  const side = spaceSquares(token.size);
  const x = destination.x / unit;
  const y = destination.y / unit;
  if (!Number.isSafeInteger(destination.x) || !Number.isSafeInteger(destination.y) ||
      x < 0 || y < 0 || x + side > map.width || y + side > map.height) return 'bounds';
  if (Math.hypot(destination.x - token.position.x, destination.y - token.position.y) * FEET_PER_CELL / unit > distanceFeet + 1e-8) return 'range';
  if (tokens.some(other => {
    if (other.id === token.id || other.mapId !== map.id) return false;
    const ox = other.position.x / unit;
    const oy = other.position.y / unit;
    const os = spaceSquares(other.size);
    return x < ox + os && x + side > ox && y < oy + os && y + side > oy;
  })) return 'blocked';
  if (map.walls.some(wall => wall.layer === 'surface' && wallBlocksMovement(wall) && overlapsWall(wall, x, y, side))) return 'blocked';
  return undefined;
}

