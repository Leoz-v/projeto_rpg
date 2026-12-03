import { describe, expect, it } from 'vitest';
import type { Token } from '../../../../../shared/protocol';
import { makeToken } from '../../../../../shared/protocol/test-fixtures';
import { HEIGHT_UNITS_PER_TILE, METERS_PER_FOOT, TILE_SIZE_METERS } from '../../terrain/constants';
import { TerrainGrid } from '../../terrain/terrainGrid';
import {
  buildBlockingObstacleCollider,
  buildWalkableSurfaceCollider,
  checkTokenMovement3d,
  type GroundSurfaceSampler,
  isWalkableGroundProp,
  pickGroundSurface,
  sampleGroundSurfaceY,
  type WalkableSurfaceCollider,
  type WalkableSurfacePropInput,
} from '../groundSurface3d';
import type { WorldLabAssetEntry } from '../modelScalePolicy';
import { pickToken3d, tokenTo3dFootprint } from '../tokenGeometry3d';

function makeEntry(overrides: Partial<WorldLabAssetEntry> = {}): WorldLabAssetEntry {
  return {
    key: 'alderwatch.floor_slab',
    pack: 'alderwatch',
    name: 'Floor slab',
    glbUrl: 'vtt-3d://alderwatch/floor_slab.glb',
    unitsPerTile: 1,
    nominalWidthTiles: 1,
    nominalLengthTiles: 1,
    fitFootprint: false,
    anchor: 'AUTHORED',
    category: 'architecture',
    ...overrides,
  };
}

function makeProp(overrides: Partial<WalkableSurfacePropInput> = {}): WalkableSurfacePropInput {
  return {
    id: 'prop-1',
    entry: makeEntry(),
    roofLayer: false,
    visible: true,
    tileX: 2.5,
    tileZ: 3.5,
    rotationDegrees: 0,
    rotationXDegrees: 0,
    rotationZDegrees: 0,
    baseScaleX: TILE_SIZE_METERS,
    baseScaleY: TILE_SIZE_METERS,
    baseScaleZ: TILE_SIZE_METERS,
    scaleX: 1,
    scaleY: 1,
    scaleZ: 1,
    yOffsetFeet: 0,
    localMinY: 0,
    localSizeX: 1,
    // 0.5 ft thick floor slab in tile units (1 tile = 5 ft => 0.1 tile = 0.5 ft)
    localSizeY: 0.1,
    localSizeZ: 1,
    ...overrides,
  };
}

function samplerOf(colliders: readonly (WalkableSurfaceCollider | null)[]): GroundSurfaceSampler {
  const valid = colliders.filter((c): c is WalkableSurfaceCollider => c !== null);
  return { getWalkableSurfaces: () => valid };
}

const makeTestToken = (overrides: Partial<Token> = {}): Token =>
  makeToken({ name: 'Thorin', position: { x: 200, y: 300 }, size: 'medium', elevation: 0, ...overrides });

describe('groundSurface3d', () => {
  it('places tokens on top of a 0.5 ft floor model and keeps D&D elevation relative to the floor', () => {
    const grid = new TerrainGrid(16, 16);
    const floorCollider = buildWalkableSurfaceCollider(grid, makeProp());
    expect(floorCollider).not.toBeNull();
    const sampler = samplerOf([floorCollider]);

    // Ground at 0, floor model 0.5 ft thick -> player at elevation 0 sits at 0.5 ft
    const player = makeTestToken({ position: { x: 200, y: 300 }, elevation: 0 });
    const playerFp = tokenTo3dFootprint(player, grid, sampler);
    expect(playerFp.groundY).toBeCloseTo(0.5 * METERS_PER_FOOT, 4);
    expect(player.elevation).toBe(0);

    // NPC with +5 ft elevation modifier -> mechanically 5 ft, visually 5.5 ft above ground 0
    const flyingNpc = makeTestToken({ id: 'npc-1', name: 'Harpy', position: { x: 200, y: 300 }, elevation: 5 });
    const npcFp = tokenTo3dFootprint(flyingNpc, grid, sampler);
    expect(npcFp.groundY).toBeCloseTo(5.5 * METERS_PER_FOOT, 4);
    expect(flyingNpc.elevation).toBe(5);

    // Token outside the floor slab still rests on terrain (y = 0)
    const outside = makeTestToken({ position: { x: 600, y: 600 }, elevation: 0 });
    expect(tokenTo3dFootprint(outside, grid, sampler).groundY).toBeCloseTo(0, 4);
  });

  it('stacks floor models on elevated terrain and picks the highest walkable surface', () => {
    const grid = new TerrainGrid(16, 16);
    // Raise terrain around tile (2, 3) to 5 ft (1 tile = 128 height units = 1.5 m)
    for (let vz = 2; vz <= 5; vz++) {
      for (let vx = 1; vx <= 4; vx++) {
        grid.setHeight(vx, vz, HEIGHT_UNITS_PER_TILE);
      }
    }

    const plinth = buildWalkableSurfaceCollider(
      grid,
      makeProp({
        id: 'plinth',
        entry: makeEntry({ key: 'alderwatch.terrace_plinth', name: 'Terrace plinth' }),
        localSizeY: 0.4, // 2 ft thick
      }),
    );
    const flagstones = buildWalkableSurfaceCollider(
      grid,
      makeProp({
        id: 'flags',
        entry: makeEntry({ key: 'alderwatch.coursed_flagstones', name: 'Coursed flagstones' }),
        yOffsetFeet: 2, // stacked on top of the 2 ft plinth
        localSizeY: 0.1, // 0.5 ft thick -> top at terrain (5 ft) + 2.5 ft = 7.5 ft
      }),
    );

    const token = makeTestToken({ position: { x: 200, y: 300 }, elevation: 0 });
    const fp = tokenTo3dFootprint(token, grid, samplerOf([plinth, flagstones]));
    expect(fp.groundY).toBeCloseTo(7.5 * METERS_PER_FOOT, 4);
  });

  it('excludes roofs, walls, arches, trees, wall decor, FX, creatures, hidden props, and thin non-floor walls', () => {
    const grid = new TerrainGrid(16, 16);
    const rejectedCases: Partial<WalkableSurfacePropInput>[] = [
      { roofLayer: true },
      { visible: false },
      { entry: makeEntry({ key: 'barleyfold.byre_roof_bay', name: 'Byre roof bay' }) },
      { entry: makeEntry({ key: 'alderwatch.curtain_wall', name: 'Curtain wall' }) },
      { entry: makeEntry({ key: 'alderwatch.carriage_arch', name: 'Carriage arch' }) },
      { entry: makeEntry({ key: 'alderwatch.postern_door', name: 'Postern door' }) },
      { entry: makeEntry({ key: 'alderwatch.arcade_column', name: 'Arcade column' }) },
      { entry: makeEntry({ key: 'nature.oak_tree', name: 'Oak tree', category: 'nature' }) },
      { entry: makeEntry({ key: 'props.wall_torch', name: 'Wall torch', placementRole: 'wall_decor' }) },
      { entry: makeEntry({ key: 'fx.fire_ember', name: 'Fire', category: 'fx' }) },
      { entry: makeEntry({ key: 'creatures.goblin', name: 'Goblin', category: 'creature' }) },
      { entry: makeEntry({ key: 'blackbeck.barrel_vault', name: 'Barrel vault' }) },
      // Unnamed thin vertical wall (0.15 tiles = 0.225 m < 0.35 m)
      {
        entry: makeEntry({ key: 'custom.divider_01', name: 'Divider 01', category: 'prop' }),
        localSizeX: 1,
        localSizeY: 2,
        localSizeZ: 0.15,
      },
    ];

    for (const overrides of rejectedCases) {
      const prop = makeProp(overrides);
      const collider = buildWalkableSurfaceCollider(grid, prop);
      expect(collider, `Expected ${prop.entry.key} (roof=${String(prop.roofLayer)}, vis=${String(prop.visible)}) to be excluded`).toBeNull();
    }

    // Custom wide platform/floor model IS accepted
    const customFloor = makeProp({
      entry: makeEntry({ key: 'custom.stone_platform_01', name: 'Stone platform 01', category: 'prop' }),
      localSizeX: 2,
      localSizeY: 0.2,
      localSizeZ: 2,
    });
    expect(isWalkableGroundProp(customFloor)).toBe(true);
    expect(buildWalkableSurfaceCollider(grid, customFloor)).not.toBeNull();
  });

  it('respects yaw rotation (OBB) and pitched slope surfaces', () => {
    const grid = new TerrainGrid(16, 16);

    // 2x0.5 plank rotated 45 deg around Y at tile (4, 4)
    const plank = buildWalkableSurfaceCollider(
      grid,
      makeProp({
        id: 'plank',
        tileX: 4,
        tileZ: 4,
        rotationDegrees: 45,
        localSizeX: 2,
        localSizeY: 0.2, // 1 ft thick
        localSizeZ: 0.5,
      }),
    );
    expect(plank).not.toBeNull();
    const plankColliders = [plank!];

    // Center of rotated plank hits 1 ft
    expect(sampleGroundSurfaceY(grid, 4 * TILE_SIZE_METERS, 4 * TILE_SIZE_METERS, plankColliders)).toBeCloseTo(
      1 * METERS_PER_FOOT,
      4,
    );
    // Corner of AABB outside the rotated plank misses (stays at terrain 0)
    expect(sampleGroundSurfaceY(grid, 4.9 * TILE_SIZE_METERS, 3.1 * TILE_SIZE_METERS, plankColliders)).toBeCloseTo(0, 4);

    // Pitched ramp (rotated around X so +Z side is higher than -Z side)
    const ramp = buildWalkableSurfaceCollider(
      grid,
      makeProp({
        id: 'ramp',
        entry: makeEntry({ key: 'custom.wood_ramp', name: 'Wood ramp' }),
        tileX: 8,
        tileZ: 8,
        rotationXDegrees: -20,
        localSizeX: 1,
        localSizeY: 0.1,
        localSizeZ: 2,
        yOffsetFeet: 2,
      }),
    );
    expect(ramp).not.toBeNull();
    const lowEndY = sampleGroundSurfaceY(grid, 8 * TILE_SIZE_METERS, 7.3 * TILE_SIZE_METERS, [ramp!]);
    const midY = sampleGroundSurfaceY(grid, 8 * TILE_SIZE_METERS, 8.0 * TILE_SIZE_METERS, [ramp!]);
    const highEndY = sampleGroundSurfaceY(grid, 8 * TILE_SIZE_METERS, 8.7 * TILE_SIZE_METERS, [ramp!]);
    expect(highEndY).toBeGreaterThan(midY);
    expect(midY).toBeGreaterThan(lowEndY);
  });

  it('prevents multi-tile tokens on seams from falling through and supports bridges over holes', () => {
    const grid = new TerrainGrid(16, 16);
    // Two adjacent 1x1 slabs with a tiny 5 mm seam gap between them at x = 3.0 tiles
    const slabA = buildWalkableSurfaceCollider(
      grid,
      makeProp({ id: 'a', tileX: 2.5, tileZ: 3.0, localSizeX: 0.99, localSizeZ: 2 }),
    );
    const slabB = buildWalkableSurfaceCollider(
      grid,
      makeProp({ id: 'b', tileX: 3.5, tileZ: 3.0, localSizeX: 0.99, localSizeZ: 2 }),
    );
    // Large token (2x2) at (200, 200) has center at tile (3.0, 3.0) right on the seam
    const largeToken = makeTestToken({ position: { x: 200, y: 200 }, size: 'large', elevation: 0 });
    const fp = tokenTo3dFootprint(largeToken, grid, samplerOf([slabA, slabB]));
    expect(fp.groundY).toBeCloseTo(0.5 * METERS_PER_FOOT, 4);

    // Bridge over a terrain hole
    grid.setHole(5, 5, true);
    const bridge = buildWalkableSurfaceCollider(
      grid,
      makeProp({
        id: 'bridge',
        entry: makeEntry({ key: 'blackbeck.oak_footbridge', name: 'Oak footbridge' }),
        tileX: 5.5,
        tileZ: 5.5,
        yOffsetFeet: -1,
        localSizeY: 0.2, // top at -1 ft + 1 ft = 0 ft? wait: 0.2 tile = 1 ft -> top at 0 ft; let's use yOffsetFeet = -2 => top at -1 ft
      }),
    );
    const recessedBridge = buildWalkableSurfaceCollider(
      grid,
      makeProp({
        id: 'recessed-bridge',
        entry: makeEntry({ key: 'blackbeck.oak_footbridge', name: 'Oak footbridge' }),
        tileX: 5.5,
        tileZ: 5.5,
        yOffsetFeet: -2,
        localSizeY: 0.2, // 1 ft thick -> top at -1 ft (below terrain 0, valid because tile is a hole)
      }),
    );
    expect(bridge).not.toBeNull();
    expect(recessedBridge).not.toBeNull();
    expect(sampleGroundSurfaceY(grid, 5.5 * TILE_SIZE_METERS, 5.5 * TILE_SIZE_METERS, [recessedBridge!])).toBeCloseTo(
      -1 * METERS_PER_FOOT,
      4,
    );
  });

  it('raycasts tokens and ground surfaces accurately at the floor model elevation', () => {
    const grid = new TerrainGrid(16, 16);
    const platform = buildWalkableSurfaceCollider(
      grid,
      makeProp({
        id: 'platform',
        tileX: 2.5,
        tileZ: 3.5,
        localSizeY: 1, // 5 ft tall platform (1.5 m)
      }),
    );
    expect(platform).not.toBeNull();
    const sampler = samplerOf([platform]);

    const token = makeTestToken({ position: { x: 200, y: 300 }, elevation: 0 });
    const fp = tokenTo3dFootprint(token, grid, sampler);
    expect(fp.groundY).toBeCloseTo(1.5, 4);

    // Horizontal ray at y = 2.0 m (0.5 m above the 1.5 m platform): hits token on platform, misses if no platform
    const ray = { originX: fp.centerX, originY: 2.0, originZ: fp.centerZ + 5, dirX: 0, dirY: 0, dirZ: -1 };
    expect(pickToken3d(ray, [token], grid, 'perspective')).toBeNull();
    expect(pickToken3d(ray, [token], grid, 'perspective', sampler)?.id).toBe(token.id);

    // Downward ray hits top of platform (y = 1.5 m) before terrain (y = 0 m)
    const downRay = { originX: fp.centerX, originY: 10, originZ: fp.centerZ, dirX: 0, dirY: -1, dirZ: 0 };
    const hit = pickGroundSurface(grid, downRay, [platform!]);
    expect(hit).not.toBeNull();
    expect(hit!.worldY).toBeCloseTo(1.5, 4);
  });

  it('blocks horizontal movement into walls and solid 3D objects while allowing pass-through arches and flying over them', () => {
    const grid = new TerrainGrid(16, 16);
    const wall = buildBlockingObstacleCollider(
      grid,
      makeProp({
        id: 'wall-1',
        entry: makeEntry({ key: 'alderwatch.curtain_wall', name: 'Curtain wall' }),
        tileX: 3.0,
        tileZ: 3.5,
        localSizeX: 0.25,
        localSizeY: 1.5, // 7.5 ft tall wall
        localSizeZ: 1.0,
      }),
    );
    const lowTable = buildBlockingObstacleCollider(
      grid,
      makeProp({
        id: 'table-1',
        entry: makeEntry({ key: 'reedbank.work_table', name: 'Work table', category: 'prop' }),
        tileX: 5.5,
        tileZ: 3.5,
        localSizeX: 0.8,
        localSizeY: 0.5, // 2.5 ft tall table (<= 4 ft step-up)
        localSizeZ: 0.8,
      }),
    );
    const tallBoulder = buildBlockingObstacleCollider(
      grid,
      makeProp({
        id: 'boulder-1',
        entry: makeEntry({ key: 'nature.tall_boulder', name: 'Tall boulder', category: 'nature' }),
        tileX: 7.5,
        tileZ: 3.5,
        localSizeX: 0.8,
        localSizeY: 1.0, // 5.0 ft tall boulder (> 4 ft step-up)
        localSizeZ: 0.8,
      }),
    );
    const arch = buildBlockingObstacleCollider(
      grid,
      makeProp({
        id: 'arch-1',
        entry: makeEntry({ key: 'alderwatch.carriage_arch', name: 'Carriage arch' }),
        tileX: 3.0,
        tileZ: 6.5,
        localSizeX: 0.4,
        localSizeY: 1.5,
        localSizeZ: 1.0,
      }),
    );
    expect(wall).not.toBeNull();
    expect(lowTable).not.toBeNull();
    expect(tallBoulder).not.toBeNull();
    expect(arch).toBeNull(); // Archways are pass-through!

    const obstacles = [wall!, lowTable!, tallBoulder!];

    // Walking from tile 2.5 -> 3.5 across the wall at x = 3.0 is blocked
    const wallCheck = checkTokenMovement3d({
      grid,
      fromX: 2.5 * TILE_SIZE_METERS,
      fromZ: 3.5 * TILE_SIZE_METERS,
      toX: 3.5 * TILE_SIZE_METERS,
      toZ: 3.5 * TILE_SIZE_METERS,
      sideMeters: TILE_SIZE_METERS,
      elevationFeet: 0,
      walkableSurfaces: [],
      blockingObstacles: obstacles,
    });
    expect(wallCheck).toEqual({ blocked: true, reason: 'obstacle' });

    // Walking onto a 2.5 ft table (<= 4 ft step-up) is NOT blocked
    const lowTableCheck = checkTokenMovement3d({
      grid,
      fromX: 4.5 * TILE_SIZE_METERS,
      fromZ: 3.5 * TILE_SIZE_METERS,
      toX: 5.5 * TILE_SIZE_METERS,
      toZ: 3.5 * TILE_SIZE_METERS,
      sideMeters: TILE_SIZE_METERS,
      elevationFeet: 0,
      walkableSurfaces: [],
      blockingObstacles: obstacles,
    });
    expect(lowTableCheck).toEqual({ blocked: false });

    // Walking into a 5.0 ft boulder (> 4 ft step-up) IS blocked
    const tallBoulderCheck = checkTokenMovement3d({
      grid,
      fromX: 6.5 * TILE_SIZE_METERS,
      fromZ: 3.5 * TILE_SIZE_METERS,
      toX: 7.5 * TILE_SIZE_METERS,
      toZ: 3.5 * TILE_SIZE_METERS,
      sideMeters: TILE_SIZE_METERS,
      elevationFeet: 0,
      walkableSurfaces: [],
      blockingObstacles: obstacles,
    });
    expect(tallBoulderCheck).toEqual({ blocked: true, reason: 'obstacle' });

    // Flying at +10 ft above ground clears the 7.5 ft wall
    const flyOverWall = checkTokenMovement3d({
      grid,
      fromX: 2.5 * TILE_SIZE_METERS,
      fromZ: 3.5 * TILE_SIZE_METERS,
      toX: 3.5 * TILE_SIZE_METERS,
      toZ: 3.5 * TILE_SIZE_METERS,
      sideMeters: TILE_SIZE_METERS,
      elevationFeet: 10,
      walkableSurfaces: [],
      blockingObstacles: obstacles,
    });
    expect(flyOverWall).toEqual({ blocked: false });

    // Standing on top of the table (placed by GM) allows stepping off without getting trapped
    const tableWalkable = buildWalkableSurfaceCollider(
      grid,
      makeProp({
        id: 'table-1',
        entry: makeEntry({ key: 'reedbank.work_table', name: 'Work table', category: 'prop' }),
        tileX: 5.5,
        tileZ: 3.5,
        localSizeX: 0.8,
        localSizeY: 0.5,
        localSizeZ: 0.8,
      }),
    );
    const stepOffTable = checkTokenMovement3d({
      grid,
      fromX: 5.5 * TILE_SIZE_METERS,
      fromZ: 3.5 * TILE_SIZE_METERS,
      toX: 4.5 * TILE_SIZE_METERS,
      toZ: 3.5 * TILE_SIZE_METERS,
      sideMeters: TILE_SIZE_METERS,
      elevationFeet: 0,
      walkableSurfaces: [tableWalkable!],
      blockingObstacles: obstacles,
    });
    expect(stepOffTable).toEqual({ blocked: false });
  });

  it('blocks stepping up onto platforms or terrain too tall relative to standing height, while allowing stepping down or flying', () => {
    const grid = new TerrainGrid(16, 16);
    const lowFloor = buildWalkableSurfaceCollider(
      grid,
      makeProp({ id: 'low', tileX: 2.5, tileZ: 2.5, localSizeY: 0.1 }), // 0.5 ft
    );
    const mediumPlinth = buildWalkableSurfaceCollider(
      grid,
      makeProp({ id: 'mid', tileX: 3.5, tileZ: 2.5, localSizeY: 0.5 }), // 2.5 ft
    );
    const tallPlatform = buildWalkableSurfaceCollider(
      grid,
      makeProp({ id: 'tall', tileX: 4.5, tileZ: 2.5, localSizeY: 1.0 }), // 5.0 ft
    );
    const surfaces = [lowFloor!, mediumPlinth!, tallPlatform!];

    // 0.5 ft floor -> 2.5 ft plinth (+2.0 ft <= 3.5 ft): ALLOWED
    expect(
      checkTokenMovement3d({
        grid,
        fromX: 2.5 * TILE_SIZE_METERS,
        fromZ: 2.5 * TILE_SIZE_METERS,
        toX: 3.5 * TILE_SIZE_METERS,
        toZ: 2.5 * TILE_SIZE_METERS,
        sideMeters: TILE_SIZE_METERS,
        elevationFeet: 0,
        walkableSurfaces: surfaces,
        blockingObstacles: [],
      }),
    ).toEqual({ blocked: false });

    // 0 ft ground -> 5.0 ft tall platform (+5.0 ft > 3.5 ft): BLOCKED
    expect(
      checkTokenMovement3d({
        grid,
        fromX: 4.5 * TILE_SIZE_METERS,
        fromZ: 1.5 * TILE_SIZE_METERS,
        toX: 4.5 * TILE_SIZE_METERS,
        toZ: 2.5 * TILE_SIZE_METERS,
        sideMeters: TILE_SIZE_METERS,
        elevationFeet: 0,
        walkableSurfaces: surfaces,
        blockingObstacles: [],
      }),
    ).toEqual({ blocked: true, reason: 'height' });

    // Stepping DOWN from 5.0 ft platform -> 0 ft ground: ALLOWED
    expect(
      checkTokenMovement3d({
        grid,
        fromX: 4.5 * TILE_SIZE_METERS,
        fromZ: 2.5 * TILE_SIZE_METERS,
        toX: 4.5 * TILE_SIZE_METERS,
        toZ: 1.5 * TILE_SIZE_METERS,
        sideMeters: TILE_SIZE_METERS,
        elevationFeet: 0,
        walkableSurfaces: surfaces,
        blockingObstacles: [],
      }),
    ).toEqual({ blocked: false });

    // Flying at +5 ft above 0 ft ground -> 5.0 ft platform: ALLOWED
    expect(
      checkTokenMovement3d({
        grid,
        fromX: 4.5 * TILE_SIZE_METERS,
        fromZ: 1.5 * TILE_SIZE_METERS,
        toX: 4.5 * TILE_SIZE_METERS,
        toZ: 2.5 * TILE_SIZE_METERS,
        sideMeters: TILE_SIZE_METERS,
        elevationFeet: 5,
        walkableSurfaces: surfaces,
        blockingObstacles: [],
      }),
    ).toEqual({ blocked: false });
  });

  it('uses exact mesh triangles for stairs, tree trunks under canopies, and flat custom floor models', () => {
    const grid = new TerrainGrid(16, 16);
    const identityInv = new Float32Array([
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ]);

    const addHorizontalQuad = (out: number[], x0: number, x1: number, z0: number, z1: number, y: number): void => {
      out.push(x0, y, z0, x1, y, z0, x1, y, z1);
      out.push(x0, y, z0, x1, y, z1, x0, y, z1);
    };
    const addVerticalQuadX = (out: number[], x: number, y0: number, y1: number, z0: number, z1: number): void => {
      out.push(x, y0, z0, x, y1, z0, x, y1, z1);
      out.push(x, y0, z0, x, y1, z1, x, y0, z1);
    };

    // 3-step staircase spanning x in [3.0, 6.0] m, z in [3.0, 4.5] m with steps at 1 ft, 2.5 ft, 4.5 ft
    const stairTris: number[] = [];
    addHorizontalQuad(stairTris, 3.0, 4.0, 3.0, 4.5, 1.0 * METERS_PER_FOOT);
    addHorizontalQuad(stairTris, 4.0, 5.0, 3.0, 4.5, 2.5 * METERS_PER_FOOT);
    addHorizontalQuad(stairTris, 5.0, 6.0, 3.0, 4.5, 4.5 * METERS_PER_FOOT);

    const stairCollider = buildWalkableSurfaceCollider(
      grid,
      makeProp({
        id: 'stair-mesh',
        entry: makeEntry({ key: 'alderwatch.storey_stair', name: 'Storey stair' }),
        tileX: 3.0,
        tileZ: 2.5,
        localSizeX: 2.0,
        localSizeY: 0.9, // 4.5 ft bounding box height
        localSizeZ: 1.0,
        mesh: { triangles: new Float32Array(stairTris), invWorldElements: identityInv },
      }),
    );
    expect(stairCollider).not.toBeNull();

    // Exact triangle heights per step (NOT flat 4.5 ft AABB ceiling!)
    expect(sampleGroundSurfaceY(grid, 3.5, 3.75, [stairCollider!])).toBeCloseTo(1.0 * METERS_PER_FOOT, 4);
    expect(sampleGroundSurfaceY(grid, 4.5, 3.75, [stairCollider!])).toBeCloseTo(2.5 * METERS_PER_FOOT, 4);
    expect(sampleGroundSurfaceY(grid, 5.5, 3.75, [stairCollider!])).toBeCloseTo(4.5 * METERS_PER_FOOT, 4);

    // Walking up step by step is allowed (1.0 -> 2.5 -> 4.5 ft), jumping 0 -> 4.5 ft is blocked
    expect(
      checkTokenMovement3d({
        grid,
        fromX: 2.5,
        fromZ: 3.75,
        toX: 3.5,
        toZ: 3.75,
        sideMeters: TILE_SIZE_METERS,
        elevationFeet: 0,
        walkableSurfaces: [stairCollider!],
        blockingObstacles: [],
      }),
    ).toEqual({ blocked: false });
    expect(
      checkTokenMovement3d({
        grid,
        fromX: 4.5,
        fromZ: 3.75,
        toX: 5.5,
        toZ: 3.75,
        sideMeters: TILE_SIZE_METERS,
        elevationFeet: 0,
        walkableSurfaces: [stairCollider!],
        blockingObstacles: [],
      }),
    ).toEqual({ blocked: false });
    expect(
      checkTokenMovement3d({
        grid,
        fromX: 5.5,
        fromZ: 2.0,
        toX: 5.5,
        toZ: 3.75,
        sideMeters: TILE_SIZE_METERS,
        elevationFeet: 0,
        walkableSurfaces: [stairCollider!],
        blockingObstacles: [],
      }),
    ).toEqual({ blocked: true, reason: 'height' });

    // Tree with narrow trunk at x = 9.0, z in [8.85, 9.15], y in [0, 3.0] and wide canopy at y = 2.5..4.0
    const treeTris: number[] = [];
    addVerticalQuadX(treeTris, 8.85, 0, 3.0, 8.85, 9.15);
    addVerticalQuadX(treeTris, 9.15, 0, 3.0, 8.85, 9.15);
    addHorizontalQuad(treeTris, 7.5, 10.5, 7.5, 10.5, 2.6);

    const treeCollider = buildBlockingObstacleCollider(
      grid,
      makeProp({
        id: 'oak-mesh',
        entry: makeEntry({ key: 'nature.oak_tree', name: 'Oak tree', category: 'nature' }),
        tileX: 6.0,
        tileZ: 6.0,
        localSizeX: 2.0,
        localSizeY: 2.7,
        localSizeZ: 2.0,
        mesh: { triangles: new Float32Array(treeTris), invWorldElements: identityInv },
      }),
    );
    expect(treeCollider).not.toBeNull();

    // Walking under the canopy (z = 8.0, 1 m away from trunk) is ALLOWED
    expect(
      checkTokenMovement3d({
        grid,
        fromX: 7.5,
        fromZ: 8.0,
        toX: 10.5,
        toZ: 8.0,
        sideMeters: TILE_SIZE_METERS,
        elevationFeet: 0,
        walkableSurfaces: [],
        blockingObstacles: [treeCollider!],
      }),
    ).toEqual({ blocked: false });

    // Walking directly into the trunk (z = 9.0) is BLOCKED
    expect(
      checkTokenMovement3d({
        grid,
        fromX: 7.5,
        fromZ: 9.0,
        toX: 10.5,
        toZ: 9.0,
        sideMeters: TILE_SIZE_METERS,
        elevationFeet: 0,
        walkableSurfaces: [],
        blockingObstacles: [treeCollider!],
      }),
    ).toEqual({ blocked: true, reason: 'obstacle' });

    // Flat custom slab model (height <= 35% of horizontal span) is walkable, NOT a horizontal barrier
    const customFlatSlab = makeProp({
      id: 'custom-slab',
      entry: makeEntry({ key: 'custom.dungeon_tile_01', name: 'Dungeon tile 01', category: 'prop' }),
      localSizeX: 1.0,
      localSizeY: 0.25, // 1.25 ft thick, ratio 0.25 <= 0.35
      localSizeZ: 1.0,
    });
    expect(buildWalkableSurfaceCollider(grid, customFlatSlab)).not.toBeNull();
    expect(buildBlockingObstacleCollider(grid, customFlatSlab)).toBeNull();
  });
});
