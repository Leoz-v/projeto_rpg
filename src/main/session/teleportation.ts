import { spaceSquares } from 'rules-engine';
import {
  computeMapLightGrid, computeTokenVisionGrid, hasLineOfSight2D, PERCEPTION_CODE_DARKVISION_BW,
  type GameMap, type PatchOp, type Point, type Role, type Token, type WallSegment,
  toPointer, wallBlocksMovement, WORLD_UNITS_PER_CELL,
} from '../../shared/protocol';
import { type SessionContext, notAllowed, violation } from './context';
import { recordExploredOps } from './fog';
import { riderOf } from './mounts';
import { zoneSavesOnEnter } from './spell-zones';
import { trapsOnMove } from './traps';

const FEET_PER_CELL = 5;
type FootprintToken = Pick<Token, 'id' | 'mapId' | 'position' | 'size'>;
type TeleportPolicy = { distanceFeet: number; requiresSight: boolean; requiresUnoccupiedSpace: true };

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

/** Host-only: call from a validated spell resolution, never from ordinary token.move. */
export function teleportSelf(ctx: SessionContext, playerId: string, role: Role, token: Token, destination: Point, policy: TeleportPolicy): PatchOp[] {
  if (role !== 'gm' && !ctx.controls(playerId, token)) throw notAllowed('Você não controla este token');
  const map = ctx.map(token.mapId);
  if (token.dead) throw violation('Token derrotado não pode se teleportar');
  // Elevation, layers and mounted links require their own destination resolver.
  if (map.scene3d !== null || token.elevation !== 0 || token.mounted || riderOf(ctx.current, token.id)) {
    throw violation('Teleporte automático disponível apenas em mapa 2D, ao nível do solo e sem montaria');
  }
  const tokens = Object.values(ctx.current.tokens);
  const problem = teleportDestinationProblem(map, token, destination, tokens, policy.distanceFeet);
  if (problem === 'range') throw violation('Destino fora do alcance do teleporte');
  if (problem !== undefined) throw violation('Destino indisponível para teleporte');
  if (policy.requiresSight) {
    const profile = ctx.vision.profileFor(ctx.current, token, map);
    const light = computeMapLightGrid(map, tokens);
    const vision = computeTokenVisionGrid(map, token, profile, light);
    const half = spaceSquares(token.size) / 2;
    const from = { x: token.position.x / WORLD_UNITS_PER_CELL + half, y: token.position.y / WORLD_UNITS_PER_CELL + half };
    const to = { x: destination.x / WORLD_UNITS_PER_CELL + half, y: destination.y / WORLD_UNITS_PER_CELL + half };
    const index = Math.floor(to.y) * map.width + Math.floor(to.x);
    // Senses-only detection and shared or remembered fog are not the caster's sight.
    if ((vision.perception[index] ?? 0) < PERCEPTION_CODE_DARKVISION_BW || !hasLineOfSight2D(from, to, map.walls)) {
      throw violation('Destino indisponível para teleporte');
    }
  }
  const moved = { ...token, position: destination };
  const ops: PatchOp[] = [{ op: 'replace', path: toPointer('tokens', token.id, 'position'), value: destination }];
  const charOwner = token.characterId !== null ? ctx.current.characters[token.characterId]?.ownerId : undefined;
  const owners = charOwner !== undefined && !token.ownerIds.includes(charOwner) ? [...token.ownerIds, charOwner] : token.ownerIds;
  ops.push(...recordExploredOps(ctx, map, tokens.map(t => t.id === token.id ? moved : t), owners.length ? owners : [token.id]));
  // Both helpers test entering the destination footprint, not crossing a route.
  return ctx.inSequence(ops, [
    () => trapsOnMove(ctx, playerId, map, moved, token.position),
    ...(ctx.current.combat ? [() => zoneSavesOnEnter(ctx, playerId, token)] : []),
  ]);
}
