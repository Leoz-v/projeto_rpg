import { type Mock, vi } from 'vitest';
import { Container3D } from '@pixi/3d';
import { TILE_SIZE_METERS } from '../../terrain/constants';
import type { Ray3 } from '../../terrain/raycast';
import { TerrainGrid } from '../../terrain/terrainGrid';
import {
  LightingManager,
  type LightingSceneHost,
} from '../../render/lightingSystem';
import type { AssetManager, PlacedAsset, WorldLabAssetEntry } from '../../render/assetManager';
import { ToolController } from '../toolController';
import type { LiquidRenderer } from '../../render/liquidRenderer';

export function makeLightingHost(): LightingSceneHost {
  return {
    sun: {
      position: { set: vi.fn() },
      lookAt: vi.fn(),
      color: 0xffffff,
      intensity: 1,
      visible: true,
      castShadow: false,
    } as unknown as LightingSceneHost['sun'],
    skybox: { applyLightingSettings: vi.fn() },
    setEnvironmentAndAtmosphere: vi.fn(),
    fitSunShadows: vi.fn(),
  };
}

function makeFakeCanvas() {
  const listeners = new Map<string, ((e: unknown) => void)[]>();
  const captured = new Set<number>();
  const canvas = {
    style: { cursor: '' },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
    addEventListener: vi.fn((type: string, fn: (e: unknown) => void) => {
      const list = listeners.get(type) ?? [];
      list.push(fn);
      listeners.set(type, list);
    }),
    setPointerCapture: vi.fn((id: number) => {
      captured.add(id);
    }),
    hasPointerCapture: vi.fn((id: number) => captured.has(id)),
    releasePointerCapture: vi.fn((id: number) => {
      captured.delete(id);
    }),
    dispatch(type: string, event: Record<string, unknown>) {
      for (const fn of listeners.get(type) ?? []) {
        fn(event);
      }
    },
  };
  return canvas;
}

export function makePropEntry(key = 'prop.crate'): WorldLabAssetEntry {
  return {
    key,
    name: 'Crate',
    pack: 'test',
    category: 'prop',
    glbUrl: 'vtt-3d://crate.glb',
    unitsPerTile: 1,
    nominalWidthTiles: 1,
    nominalLengthTiles: 1,
    fitFootprint: true,
    anchor: 'AUTHORED',
  };
}

export function createHarness(assetManager?: AssetManager, surfaceGrid = new TerrainGrid(16, 16), liquidRenderer?: LiquidRenderer): {
  controller: ToolController;
  canvas: ReturnType<typeof makeFakeCanvas>;
  surfaceRenderer: { setBrushPreview: Mock };
  assets: { hideGhostPreview: Mock };
  placedMap: Map<string, PlacedAsset>;
} {
  const interiorGrid = new TerrainGrid(16, 16);
  const canvas = makeFakeCanvas();

  const rayFactory: (x: number, y: number) => Ray3 = () => ({
    originX: 4 * TILE_SIZE_METERS,
    originY: 12,
    originZ: 4 * TILE_SIZE_METERS,
    dirX: 0,
    dirY: -1,
    dirZ: 0,
  });

  const scene = {
    app: { canvas },
    surfaceRoot: { visible: true },
    interiorRoot: { visible: false },
    overlayRoot: { position: { y: 0 } },
    setInteriorOffsetY: vi.fn(),
    shiftCameraElevation: vi.fn(),
    setLeftButtonOrbitMode: vi.fn(),
    setSelectionBox: vi.fn(),
    setRulerLabel: vi.fn(),
    fitSunShadows: vi.fn(),
    clientPointToRay: vi.fn((x: number, y: number) => rayFactory(x, y)),
    worldToCanvasPoint: vi.fn(() => ({ x: 100, y: 100 })),
  };

  const makeRenderer = () => ({
    syncDirtyChunks: vi.fn(),
    setGhostOpacity: vi.fn(),
    setGridSuppressed: vi.fn(),
    setShadingMode: vi.fn(),
    setGridVisible: vi.fn(),
    setRulerLine: vi.fn(),
    setSelectionRing: vi.fn(),
    setSelectionRings: vi.fn(),
    setRotationGizmo: vi.fn(),
    setBrushPreview: vi.fn(),
    setHoleMarkersVisible: vi.fn(),
    currentShadingMode: 'pbr_shadows' as const,
    gridVisible: true,
    triangleCount: 0,
  });

  const surfaceRenderer = makeRenderer();
  const interiorRenderer = makeRenderer();

  const liquids = {
    refreshDepths: vi.fn(),
    setSurfaceGhost: vi.fn(),
    setShadingMode: vi.fn(),
    setOverlayState: vi.fn(),
    getById: vi.fn(() => null),
    getForLayer: vi.fn(() => []),
    addSurface: vi.fn(),
    updateSurface: vi.fn(),
    removeSurface: vi.fn(),
    serializeSurfaces: vi.fn(() => []),
    count: 0,
  };

  const placedMap = new Map<string, PlacedAsset>();
  const assets = {
    entries: [makePropEntry()],
    placedAssets: [] as PlacedAsset[],
    setInteriorOffsetY: vi.fn(),
    setActiveLayer: vi.fn(),
    setSurfaceGhost: vi.fn(),
    hideGhostPreview: vi.fn(),
    updateGhostPreview: vi.fn(),
    reseatAllOnTerrain: vi.fn(),
    getPlacedForLayer: vi.fn((layer: string) => [...placedMap.values()].filter((p) => p.layer === layer)),
    getById: vi.fn((id: string | null) => (id ? (placedMap.get(id) ?? null) : null)),
    snapshotPlaced: vi.fn((id: string) => {
      const p = placedMap.get(id);
      if (!p) return null;
      return {
        id: p.id,
        entry: p.entry,
        layer: p.layer,
        tileX: p.tileX,
        tileZ: p.tileZ,
        rotationDegrees: p.rotationDegrees,
        rotationXDegrees: p.rotationXDegrees,
        rotationZDegrees: p.rotationZDegrees,
        flipX: p.flipX,
        decoration: p.decoration,
        scalePolicy: p.scalePolicy,
        scaleX: p.scaleX,
        scaleY: p.scaleY,
        scaleZ: p.scaleZ,
        yOffsetFeet: p.yOffsetFeet,
        caveVoidEnabled: p.caveVoidEnabled,
      };
    }),
    updatePlacedTransform: vi.fn((id: string, patch: Partial<PlacedAsset>) => {
      const p = placedMap.get(id);
      if (!p) return null;
      Object.assign(p, patch);
      return p;
    }),
    setPropDecoration: vi.fn((id: string, decoration: boolean) => {
      const p = placedMap.get(id);
      if (p) p.decoration = decoration;
    }),
    getWorldRing: vi.fn((p: PlacedAsset) => ({ x: p.tileX * TILE_SIZE_METERS, y: 0, z: p.tileZ * TILE_SIZE_METERS, radius: 1 })),
    getWorldGizmoAnchor: vi.fn((p: PlacedAsset) => ({
      x: p.tileX * TILE_SIZE_METERS,
      y: 1,
      z: p.tileZ * TILE_SIZE_METERS,
      radius: 1,
      rotationXDegrees: p.rotationXDegrees,
      rotationDegrees: p.rotationDegrees,
      rotationZDegrees: p.rotationZDegrees,
    })),
    pickPlacedByRay: vi.fn(() => null),
    findNearest: vi.fn(() => null),
    getStackablePropBounds: vi.fn(() => []),
    getWallSupportCandidates: vi.fn(() => []),
  };

  const lighting = new LightingManager(makeLightingHost(), new Container3D());

  const controller = new ToolController(
    surfaceGrid,
    interiorGrid,
    scene as never,
    surfaceRenderer as never,
    interiorRenderer as never,
    liquidRenderer ?? (liquids as never),
    assetManager ?? (assets as never),
    lighting,
  );

  return { controller, canvas, surfaceRenderer, assets, placedMap };
}
