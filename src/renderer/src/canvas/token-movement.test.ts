import { describe, expect, it } from 'vitest';
import type { WallSegment } from '../../../shared/collision';
import { TILE_SIZE_METERS } from '../canvas3d/terrain/constants';
import { TerrainGrid } from '../canvas3d/terrain/terrainGrid';
import { canTraverseMap, mapMoveDirection, type TopDownMovementSurface } from './token-movement';

const token = { position: { x: 200, y: 300 }, size: 'medium', elevation: 0 } as const;
const dest = { x: 300, y: 300 };
const door: WallSegment = { id: 'door', x1: 3, x2: 3, y1: 3, y2: 4, kind: 'door', open: false, locked: false, source: 'manual', layer: 'surface' };

describe('movimento no mapa 2D', () => {
  it('interpreta setas e WASD da mesma maneira', () => {
    expect(mapMoveDirection('KeyA')).toEqual(mapMoveDirection('ArrowLeft'));
    expect(mapMoveDirection('KeyD')).toEqual(mapMoveDirection('ArrowRight'));
    expect(mapMoveDirection('KeyW')).toEqual(mapMoveDirection('ArrowUp'));
    expect(mapMoveDirection('KeyS')).toEqual(mapMoveDirection('ArrowDown'));
    expect(mapMoveDirection('Escape')).toBeNull();
  });

  it('respeita porta fechada em caminhada e arrasto de jogador, mas não em arrasto do mestre', () => {
    const map = { walls: [door], scene3d: null, propLightOverrides: {} };
    expect(canTraverseMap(map, token, dest, 'gm', 'walk')).toBe(false);
    expect(canTraverseMap(map, token, dest, 'player', 'walk')).toBe(false);
    expect(canTraverseMap(map, token, dest, 'player', 'drag')).toBe(false);
    expect(canTraverseMap(map, token, dest, 'gm', 'drag')).toBe(true);
    expect(canTraverseMap({ ...map, walls: [{ ...door, open: true }] }, token, dest, 'player', 'drag')).toBe(true);
  });

  it('usa a colisão 3D no mapa de topo e ignora adereços removidos', () => {
    const map = { walls: [], scene3d: 'scene', propLightOverrides: {} };
    const centerX = 3 * TILE_SIZE_METERS;
    const centerZ = 3.5 * TILE_SIZE_METERS;
    const surface: TopDownMovementSurface = {
      grid: new TerrainGrid(12, 12),
      walkableSurfaces: [],
      blockingObstacles: [{
        id: 'prop', minX: centerX - 0.1, maxX: centerX + 0.1, minY: 0, maxY: 3,
        minZ: centerZ - 1, maxZ: centerZ + 1, centerX, centerZ, centerY: 1.5,
        halfX: 0.1, halfY: 1.5, halfZ: 1, invQ: { x: 0, y: 0, z: 0, w: 1 },
        isStructuralBarrier: true,
      }],
      propLightByCollider: new Map([['prop', 'light']]),
    };
    expect(canTraverseMap(map, token, dest, 'player', 'walk')).toBe(false);
    expect(canTraverseMap(map, token, dest, 'player', 'drag', surface)).toBe(false);
    expect(canTraverseMap(map, token, dest, 'gm', 'walk', surface)).toBe(false);
    expect(canTraverseMap(map, token, dest, 'gm', 'drag', surface)).toBe(true);
    expect(canTraverseMap({ ...map, propLightOverrides: { light: 'removed' } }, token, dest, 'player', 'walk', surface)).toBe(true);
  });
});
