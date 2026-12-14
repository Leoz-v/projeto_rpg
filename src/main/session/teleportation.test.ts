import { describe, expect, it } from 'vitest';
import { DEFAULT_VISION_PROFILE } from 'rules-engine/vision';
import { makeToken } from '../../shared/protocol/test-fixtures';
import { defaultMapFog, encodeFogBits, fullFogBits, LIGHT_CODE_BRIGHT, LIGHT_CODE_DARKNESS, PERCEPTION_CODE_BRIGHT_COLOR, PERCEPTION_CODE_SENSE_ONLY, type VisionGrid, type WallSegment } from '../../shared/protocol';
import { supportsTerrainTeleport, teleportDestinationProblem, teleportDestinationVisible, teleportMapSight, terrainTeleportDestinationProblem, terrainTeleportDestinationVisible, terrainTeleportLandingIssue } from '../../shared/teleportation';

const token = makeToken({ id: 'caster', mapId: 'map', position: { x: 100, y: 100 } });
const map = { id: 'map', width: 20, height: 20, walls: [] as WallSegment[] };
const wall: WallSegment = { id: 'wall', x1: 3, y1: 0, x2: 3, y2: 10, kind: 'window', open: false, locked: false, layer: 'surface', source: 'manual' };
const check = (x: number, y: number, walls: WallSegment[] = [], tokens = [token]) =>
  teleportDestinationProblem({ ...map, walls }, token, { x, y }, tokens, 30);

describe('teleport landing geometry', () => {
  it('accepts the exact range, bypasses intervening movement barriers and rejects excess distance', () => {
    expect(check(700, 100, [wall])).toBeUndefined();
    expect(check(701, 100)).toBe('range');
    expect(check(600, 600)).toBe('range');
  });
  it('rejects a footprint over a wall but allows a wall at its edge', () => {
    expect(check(250, 100, [wall])).toBe('blocked');
    expect(check(300, 100, [wall])).toBeUndefined();
  });
  it('rejects occupied cells but accepts adjoining ones and ignores other maps', () => {
    const other = { ...token, id: 'other', position: { x: 400, y: 100 } };
    expect(check(350, 100, [], [token, other])).toBe('blocked');
    expect(check(300, 100, [], [token, other])).toBeUndefined();
    expect(check(400, 100, [], [token, { ...other, mapId: 'elsewhere' }])).toBeUndefined();
  });
  it('validates the full footprint, including a Large token near the map edge', () => {
    expect(check(-1, 100)).toBe('bounds');
    expect(teleportDestinationProblem(map, { ...token, size: 'large', position: { x: 1700, y: 100 } }, { x: 1900, y: 100 }, [], 30)).toBe('bounds');
  });
});

describe('teleport destination sight', () => {
  const vision = (code: number): VisionGrid => ({
    width: map.width, height: map.height, layer: 'surface',
    perception: new Uint8Array(map.width * map.height).fill(code),
    seenBits: new Uint8Array(Math.ceil(map.width * map.height / 8)),
  });
  it('uses revealed cells when automatic vision is disabled, even with a dark vision grid',()=>{
    const revealed={...map,fog:defaultMapFog(20,20)};
    const at={x:400,y:100};
    expect(teleportMapSight(revealed,token,at,vision(0))).toBe(true);
    expect(teleportMapSight({...revealed,fog:{...revealed.fog,autoEnabled:true}},token,at,vision(0))).toBe(false);
    expect(teleportMapSight({...revealed,fog:{...revealed.fog,manual:encodeFogBits(fullFogBits(20,20))}},token,at)).toBe(false);
  });
  it('requires actual sight, not a sensed or unseen cell', () => {
    expect(teleportDestinationVisible(map, token, { x: 400, y: 100 }, vision(PERCEPTION_CODE_BRIGHT_COLOR))).toBe(true);
    expect(teleportDestinationVisible(map, token, { x: 400, y: 100 }, vision(PERCEPTION_CODE_SENSE_ONLY))).toBe(false);
    expect(teleportDestinationVisible(map, token, { x: 400, y: 100 }, vision(0))).toBe(false);
  });
  it('allows sight through a window but not a solid wall even if the grid says visible', () => {
    expect(teleportDestinationVisible({ ...map, walls: [wall] }, token, { x: 400, y: 100 }, vision(PERCEPTION_CODE_BRIGHT_COLOR))).toBe(true);
    expect(teleportDestinationVisible({ ...map, walls: [{ ...wall, kind: 'wall' }] }, token, { x: 400, y: 100 }, vision(PERCEPTION_CODE_BRIGHT_COLOR))).toBe(false);
    expect(teleportDestinationVisible(map, token, { x: 2000, y: 100 }, vision(PERCEPTION_CODE_BRIGHT_COLOR))).toBe(false);
  });
});

describe('3D terrain teleport', () => {
  const hf = { width: 20, length: 20, heights: new Array<number>(441).fill(0), holes: new Array<number>(400).fill(0), interiorDepthFeet: 12 };
  const caster = { ...token, elevation: 0 };
  const destination = { x: 600, y: 100 };
  it('counts vertical distance and permits landing from elevation without walking speed', () => {
    expect(terrainTeleportDestinationProblem(map, hf, { ...caster, elevation: 15 }, destination, [], 30)).toBeUndefined();
    expect(terrainTeleportDestinationProblem(map, hf, { ...caster, elevation: 20 }, destination, [], 30)).toBe('range');
  });
  it('checks terrain height, not just the horizontal distance', () => {
    const plateau = { ...hf, heights: hf.heights.map((h, i) => i % 21 >= 6 ? 512 : h) };
    expect(terrainTeleportDestinationProblem(map, plateau, caster, destination, [], 30)).toBe('range');
    expect(terrainTeleportDestinationProblem(map, plateau, caster, destination, [], 35)).toBeUndefined();
  });
  it('rejects holes and partial support at a ledge', () => {
    const hole = { ...hf, holes: hf.holes.map((h, i) => i === 26 ? 1 : h) };
    expect(terrainTeleportDestinationProblem(map, hole, caster, destination, [], 30)).toBe('blocked');
    const cliff = { ...hf, heights: hf.heights.map((h, i) => i % 21 >= 7 ? 512 : h) };
    expect(terrainTeleportDestinationProblem(map, cliff, caster, destination, [], 30)).toBe('blocked');
  });
  it('rejects overlapping creatures at landing height but not creatures above it', () => {
    const other = { ...caster, id: 'other', position: destination };
    expect(terrainTeleportDestinationProblem(map, hf, caster, destination, [other], 30)).toBe('blocked');
    expect(terrainTeleportDestinationProblem(map, hf, caster, destination, [{ ...other, elevation: 10 }], 30)).toBeUndefined();
  });
  it('accepts gentle terrain slopes and diagnoses steep or missing support',()=>{
    const slope={...hf,heights:hf.heights.map((_,i)=>(i%21)*32)};
    expect(terrainTeleportLandingIssue(map,slope,caster,destination,[],30)).toBeUndefined();
    const hole={...hf,holes:hf.holes.map((h,i)=>i===26?1:h)};
    expect(terrainTeleportLandingIssue(map,hole,caster,destination,[],30)).toBe('destination_surface');
    expect(terrainTeleportLandingIssue(map,{...hf,width:19},caster,destination,[],30)).toBe('scene');
  });
  it('uses the same manual reveal policy for native 3D maps',()=>{
    const litMap={...map,fog:defaultMapFog(20,20)};
    const dark={width:20,height:20,layer:'surface' as const,levels:new Uint8Array(400).fill(LIGHT_CODE_DARKNESS),sources:[]};
    expect(terrainTeleportDestinationVisible(litMap,hf,caster,destination,DEFAULT_VISION_PROFILE,dark)).toBe(true);
    expect(terrainTeleportDestinationVisible({...litMap,fog:{...litMap.fog,autoEnabled:true}},hf,caster,destination,DEFAULT_VISION_PROFILE,dark)).toBe(false);
  });
  it('checks finite wall height and lighting from the elevated caster', () => {
    const litMap = { ...map, fog: {...defaultMapFog(20, 20),autoEnabled:true} };
    const light = { width: 20, height: 20, layer: 'surface' as const, levels: new Uint8Array(400).fill(LIGHT_CODE_BRIGHT), sources: [] };
    const lowWall = { ...wall, kind: 'wall' as const, heightFeet: 3 };
    const elevated = { ...caster, elevation: 10 };
    expect(terrainTeleportDestinationVisible({ ...litMap, walls: [lowWall] }, hf, elevated, destination, DEFAULT_VISION_PROFILE, light)).toBe(true);
    expect(terrainTeleportDestinationVisible({ ...litMap, walls: [{ ...lowWall, heightFeet: 30 }] }, hf, elevated, destination, DEFAULT_VISION_PROFILE, light)).toBe(false);
    expect(terrainTeleportDestinationVisible(litMap, hf, elevated, destination, DEFAULT_VISION_PROFILE, { ...light, levels: new Uint8Array(400).fill(LIGHT_CODE_DARKNESS) })).toBe(false);
  });
  it('uses the actual top of a baked platform and refuses partial support', () => {
    const platform = { minX:5,maxX:7,minZ:1,maxZ:3,minFeet:0,maxFeet:20,walkable:true,
      support:[{minX:5,maxX:7,minZ:1,maxZ:3,feet:20}] };
    expect(terrainTeleportDestinationProblem(map,hf,caster,destination,[],30,[platform])).toBe('range');
    expect(terrainTeleportDestinationProblem(map,hf,caster,destination,[],35,[platform])).toBeUndefined();
    expect(terrainTeleportDestinationProblem(map,hf,caster,{x:650,y:100},[],40,[platform])).toBe('blocked');
    const obstacle = {...platform,minFeet:20,maxFeet:30,walkable:false,support:[]};
    expect(terrainTeleportDestinationProblem(map,hf,caster,destination,[],35,[platform,obstacle])).toBe('blocked');
  });
  it('lands on a thin model floor with padded bounds and a beveled mesh slab',()=>{
    const floor={minX:5,maxX:7,minZ:1,maxZ:3,minFeet:-0.1,maxFeet:0.3,walkable:true,
      support:[{minX:5,maxX:7,minZ:1,maxZ:3,feet:0.15}]};
    expect(terrainTeleportLandingIssue(map,hf,caster,destination,[],30,[floor])).toBeUndefined();
    const slab={...floor,minFeet:0,maxFeet:3,support:[],mesh:[
      5.02,3,1.02,6.98,3,1.02,6.98,3,2.98,
      5.02,3,1.02,6.98,3,2.98,5.02,3,2.98,
    ]};
    expect(terrainTeleportLandingIssue(map,hf,caster,destination,[],30,[slab])).toBeUndefined();
  });
  it('does not treat unknown mesh collision or liquids as empty terrain', () => {
    expect(supportsTerrainTeleport({ props: [] })).toBe(true);
    expect(supportsTerrainTeleport({ props: [{ layer: 'interior' }, { decoration: true }] })).toBe(true);
    expect(supportsTerrainTeleport({ props: [{ key: 'platform' }] })).toBe(false);
    expect(supportsTerrainTeleport({ props: [], liquids: [{}] })).toBe(false);
    expect(supportsTerrainTeleport({})).toBe(false);
  });
});
