import { spaceSquares } from 'rules-engine/space';
import { classifyPerception, type VisionProfile } from 'rules-engine/vision';
import { decodeFogBits, getFogCell, hasTerrainLineOfSight3D, isSurfaceHole, lightLevelFromCode, sampleHeightFeet, segmentIntersectsSegment, wallBlocksFromPoint, wallBlocksVision, type MapLightGrid, type TerrainHeightfield, hasLineOfSight2D, PERCEPTION_CODE_DARKVISION_BW, type GameMap, type Point, type Token, type VisionGrid, type WallSegment, wallBlocksMovement, WORLD_UNITS_PER_CELL } from './protocol';

import { extractTeleportModels, modelSupportPlane, modelGroundFeet, modelSightBlocked, modelVolumeBlocked, type TeleportModelProxy } from './teleport-model-geometry';

import { planeFeet } from './teleport-surface-mesh';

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

/** Pointer denotes the center of a footprint, not its upper-left corner.
 * Tiny creatures can use half-cells. Never clamp an out-of-map pointer. */
export function snapTeleportCorner(point:Point,side:number):Point {
  const unit=WORLD_UNITS_PER_CELL;
  const step=Math.min(1,side);
  const snap=(value:number)=>Math.floor((value/unit-(side-step)/2)/step)*step*unit;
  return {x:snap(point.x),y:snap(point.y)};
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

/** Sight from the caster alone. A known or sensed cell is not necessarily visible. */
export function teleportDestinationVisible(
  map: Pick<GameMap, 'width' | 'height' | 'walls'>,
  token: Pick<Token, 'position' | 'size'>,
  destination: Point,
  vision: VisionGrid,
): boolean {
  const u = WORLD_UNITS_PER_CELL;
  const half = spaceSquares(token.size) / 2;
  const from = { x: token.position.x / u + half, y: token.position.y / u + half };
  const to = { x: destination.x / u + half, y: destination.y / u + half };
  const col = Math.floor(to.x);
  const row = Math.floor(to.y);
  if (col < 0 || row < 0 || col >= map.width || row >= map.height ||
      vision.width !== map.width || vision.height !== map.height) return false;
  return (vision.perception[row * map.width + col] ?? 0) >= PERCEPTION_CODE_DARKVISION_BW &&
    hasLineOfSight2D(from, to, map.walls);
}

/** Match the table's visibility policy: with automatic fog disabled, the
 * manually revealed map is the source of truth, not the disabled vision solver.
 * Return undefined only when automatic vision data is not yet available. */
export function teleportMapSight(
  map: Pick<GameMap,'width'|'height'|'walls'|'fog'>,
  token: Pick<Token,'position'|'size'>,
  destination:Point,
  vision?:VisionGrid,
):boolean|undefined {
  const to=center(token,destination);
  const col=Math.floor(to.x),row=Math.floor(to.y);
  if(col<0||row<0||col>=map.width||row>=map.height)return false;
  if(getFogCell(decodeFogBits(map.fog.manual,map.width,map.height),map.width,col,row))return false;
  if(!map.fog.autoEnabled)return true;
  return vision?teleportDestinationVisible(map,token,destination,vision):undefined;
}

type TerrainToken = FootprintToken & Pick<Token, 'elevation'>;
type TerrainMap = Pick<GameMap, 'id' | 'width' | 'height' | 'walls'>;
// A walkable slope is not an obstruction just because it is not perfectly flat.
const TERRAIN_TOLERANCE_FEET = 2;

/** Only scenes whose support/collision geometry is represented on the Host.
 * Mesh props are renderer-local today; do not silently ignore them.
 */
export function supportsTerrainTeleport(raw: unknown): boolean {
  return extractTeleportModels(raw) !== undefined;
}

function center(token: Pick<Token, 'position' | 'size'>, position = token.position) {
  const half = spaceSquares(token.size) / 2;
  return { x: position.x / WORLD_UNITS_PER_CELL + half, y: position.y / WORLD_UNITS_PER_CELL + half };
}

function baseFeet(hf: TerrainHeightfield, token: TerrainToken, position = token.position): number {
  const at = center(token, position);
  return sampleHeightFeet(hf, at.x, at.y) + token.elevation;
}

function footprintSupported(hf: TerrainHeightfield, token: TerrainToken, at: Point): boolean {
  const x = at.x / WORLD_UNITS_PER_CELL;
  const y = at.y / WORLD_UNITS_PER_CELL;
  const side = spaceSquares(token.size);
  const ground = baseFeet(hf, { ...token, elevation: 0 }, at);
  // Split at cell edges: bilinear terrain extrema on each rectangle occur at its corners.
  const epsilon = 1e-5;
  for (let row = Math.floor(y); row < Math.ceil(y + side); row++) {
    for (let col = Math.floor(x); col < Math.ceil(x + side); col++) {
      if (isSurfaceHole(hf, col + 0.5, row + 0.5)) return false;
      const x0 = Math.max(x, col) + epsilon;
      const x1 = Math.min(x + side, col + 1) - epsilon;
      const y0 = Math.max(y, row) + epsilon;
      const y1 = Math.min(y + side, row + 1) - epsilon;
      for (const px of [x0, x1]) for (const py of [y0, y1]) {
        if (Math.abs(sampleHeightFeet(hf, px, py) - ground) > TERRAIN_TOLERANCE_FEET) return false;
      }
    }
  }
  return true;
}

/** Surface-to-surface teleport. The destination is grounded, not a free flight
 * position; distance uses actual terrain altitude plus the caster's elevation.
 */
export type TeleportLandingIssue = 'bounds'|'range'|'scene'|'origin_surface'|'destination_surface'|'support'|'obstacle'|'occupied';
export const TELEPORT_LANDING_MESSAGES:Readonly<Record<TeleportLandingIssue,string>>={
  bounds:'Destino fora dos limites do mapa',
  range:'Destino fora do alcance do teleporte',
  scene:'Dimensões da geometria ou camada de origem incompatíveis',
  origin_surface:'Superfície de origem não pôde ser determinada',
  destination_surface:'Superfície de destino não pôde ser determinada',
  support:'Destino sem apoio suficiente (buraco, desnível ou piso de modelo)',
  obstacle:'Destino intercepta uma parede ou objeto sólido',
  occupied:'Destino ocupado',
};

export function terrainTeleportLandingIssue(
  map: TerrainMap, hf: TerrainHeightfield, token: TerrainToken,
  destination: Point, tokens: readonly TerrainToken[], distanceFeet: number,
  models: readonly TeleportModelProxy[] = [],
):TeleportLandingIssue|undefined {
  if (hf.width !== map.width || hf.length !== map.height || token.elevation < 0) return 'scene';
  // A baked cliff is a walking barrier, not a full-height solid. Terrain
  // support and actual altitude already handle cliffs below.
  const horizontal = teleportDestinationProblem({...map,walls:map.walls.filter(w=>w.kind!=='terrain_wall'||w.source!=='baked_3d')}, token, destination, [], distanceFeet);
  if (horizontal !== undefined) return horizontal==='blocked'?'obstacle':horizontal;
  const from = center(token);
  const to = center(token, destination);
  const fromGround = modelGroundFeet(hf, models, from.x, from.y);
  const toFeet = modelGroundFeet(hf, models, to.x, to.y);
  if (fromGround === undefined) return 'origin_surface';
  if (toFeet === undefined) return 'destination_surface';
  const fromFeet = fromGround + token.elevation;
  if (Math.hypot((to.x - from.x) * FEET_PER_CELL, (to.y - from.y) * FEET_PER_CELL, toFeet - fromFeet) > distanceFeet + 1e-8) return 'range';
  const side = spaceSquares(token.size);
  const x = destination.x / WORLD_UNITS_PER_CELL;
  const y = destination.y / WORLD_UNITS_PER_CELL;
  const top = toFeet + side * FEET_PER_CELL;
  const terrainTop = sampleHeightFeet(hf,to.x,to.y);
  const onModel = toFeet > terrainTop + 1e-4 || isSurfaceHole(hf,to.x,to.y);
  const plane=onModel?modelSupportPlane(models,x,y,side,toFeet):undefined;
  if (onModel ? !plane : !footprintSupported(hf,token,destination)) return 'support';
  if(plane){
    // Terrain cannot protrude through the model landing plane. Check corners
    // of each bilinear terrain patch, where the extrema against a plane occur.
    for(let row=Math.floor(y);row<Math.ceil(y+side);row++)for(let col=Math.floor(x);col<Math.ceil(x+side);col++){
      if(isSurfaceHole(hf,col+0.5,row+0.5))continue;
      for(const px of [Math.max(x,col),Math.min(x+side,col+1)])for(const py of [Math.max(y,row),Math.min(y+side,row+1)]){
        if(sampleHeightFeet(hf,px,py)>planeFeet(plane,px,py)+0.02)return 'support';
      }
    }
  }
  if (modelVolumeBlocked(models,x,y,side,toFeet,top,plane)) return 'obstacle';
  for (const other of tokens) {
    if (other.id === token.id || other.mapId !== map.id) continue;
    const ox = other.position.x / WORLD_UNITS_PER_CELL;
    const oy = other.position.y / WORLD_UNITS_PER_CELL;
    const os = spaceSquares(other.size);
    if (!(x < ox + os && x + side > ox && y < oy + os && y + side > oy)) continue;
    // Size-based vertical envelope: conservative approximation of creature height.
    // Below-surface tokens cannot be assigned a reliable layer yet; block overlapping footprints.
    if (other.elevation < 0) return 'occupied';
    const at = center(other);
    const ground = modelGroundFeet(hf,models,at.x,at.y);
    if (ground === undefined) return 'occupied';
    const bottom = ground + other.elevation;
    if (toFeet < bottom + os * FEET_PER_CELL && top > bottom) return 'occupied';
  }
  return undefined;
}

/** Compatibility wrapper for callers that only need a coarse rejection. */
export function terrainTeleportDestinationProblem(
  map:TerrainMap,hf:TerrainHeightfield,token:TerrainToken,destination:Point,
  tokens:readonly TerrainToken[],distanceFeet:number,models:readonly TeleportModelProxy[]=[],
):'bounds'|'range'|'blocked'|undefined{
  const issue=terrainTeleportLandingIssue(map,hf,token,destination,tokens,distanceFeet,models);
  return issue===undefined||issue==='bounds'||issue==='range'?issue:'blocked';
}

/** Actual caster-to-landing ray, with terrain and finite-height wall occlusion. */
export function terrainTeleportDestinationVisible(
  map: TerrainMap & Pick<GameMap, 'fog'>, hf: TerrainHeightfield, token: TerrainToken,
  destination: Point, profile: VisionProfile, light: MapLightGrid,
  models: readonly TeleportModelProxy[] = [],
): boolean {
  const from = center(token);
  const to = center(token, destination);
  const col = Math.floor(to.x), row = Math.floor(to.y);
  if (col < 0 || row < 0 || col >= map.width || row >= map.height ||
      light.width !== map.width || light.height !== map.height || light.layer !== 'surface') return false;
  if (getFogCell(decodeFogBits(map.fog.manual, map.width, map.height), map.width, col, row)) return false;
  // Same explicit manual-visibility mode as the rest of the tabletop.
  if(!map.fog.autoEnabled)return true;
  const fromGround = modelGroundFeet(hf,models,from.x,from.y);
  const toGround = modelGroundFeet(hf,models,to.x,to.y);
  if (fromGround === undefined || toGround === undefined) return false;
  const fromAlt = fromGround + token.elevation + Math.min(5, spaceSquares(token.size) * 5);
  const toAlt = toGround + 2.5;
  const fromElevation = fromAlt - sampleHeightFeet(hf,from.x,from.y);
  const toElevation = toAlt - sampleHeightFeet(hf,to.x,to.y);
  if (modelSightBlocked(models,{x:from.x,z:from.y,feet:fromAlt},{x:to.x,z:to.y,feet:toAlt})) return false;
  if (!hasTerrainLineOfSight3D(hf, { ...from, elevationFeet: fromElevation, layer: 'surface' },
    { ...to, elevationFeet: toElevation, layer: 'surface' })) return false;
  for (const wall of map.walls) {
    if (wall.layer !== 'surface' || (wall.kind==='terrain_wall'&&wall.source==='baked_3d') || !wallBlocksVision(wall) || !wallBlocksFromPoint(wall, from)) continue;
    const hit = segmentIntersectsSegment(from, to, { x: wall.x1, y: wall.y1 }, { x: wall.x2, y: wall.y2 });
    if (!hit || hit.t <= 1e-4 || hit.t >= 1 - 1e-4) continue;
    const x = from.x + (to.x - from.x) * hit.t;
    const y = from.y + (to.y - from.y) * hit.t;
    const ray = fromAlt + (toAlt - fromAlt) * hit.t;
    if (wall.heightFeet === undefined || ray <= sampleHeightFeet(hf, x, y) + wall.heightFeet) return false;
  }
  const kind = classifyPerception(profile, {
    distanceFeet: Math.hypot((to.x - from.x) * FEET_PER_CELL, (to.y - from.y) * FEET_PER_CELL, toAlt - fromAlt),
    light: lightLevelFromCode(light.levels[row * map.width + col] ?? 0),
    hasLineOfSight: true, targetGrounded: false,
  });
  return kind === 'darkvision_bw' || kind === 'dim_color' || kind === 'bright_color';
}
