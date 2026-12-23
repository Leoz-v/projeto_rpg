import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Container3D } from '@pixi/3d';
import { METERS_PER_FOOT, TILE_SIZE_METERS } from '../../terrain/constants';
import type { Ray3 } from '../../terrain/raycast';
import { TerrainGrid } from '../../terrain/terrainGrid';
import {
  LightingManager,
  intersectRaySphere,
  type LightingSceneHost,
} from '../../render/lightingSystem';
import type { PlacedAsset, WorldLabAssetEntry } from '../../render/assetManager';
import { ToolController } from '../toolController';

function makeLightingHost(): LightingSceneHost {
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

function makePropEntry(key = 'prop.crate'): WorldLabAssetEntry {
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

function createHarness() {
  const surfaceGrid = new TerrainGrid(16, 16);
  const interiorGrid = new TerrainGrid(16, 16);
  const canvas = makeFakeCanvas();

  let rayFactory: (x: number, y: number) => Ray3 = () => ({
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
    liquids as never,
    assets as never,
    lighting,
  );

  return {
    controller,
    canvas,
    surfaceGrid,
    surfaceRenderer,
    liquids,
    assets,
    lighting,
    placedMap,
    setRayFactory: (fn: (x: number, y: number) => Ray3) => {
      rayFactory = fn;
    },
  };
}

let mockWindowTarget: EventTarget;
const originalWindow = (globalThis as { window?: unknown }).window;

function installMockWindow(): void {
  mockWindowTarget = new EventTarget();
  (globalThis as { window?: unknown }).window = {
    addEventListener: mockWindowTarget.addEventListener.bind(mockWindowTarget),
    removeEventListener: mockWindowTarget.removeEventListener.bind(mockWindowTarget),
    dispatchEvent: mockWindowTarget.dispatchEvent.bind(mockWindowTarget),
  };
}

function restoreMockWindow(): void {
  if (originalWindow === undefined) {
    delete (globalThis as { window?: unknown }).window;
  } else {
    (globalThis as { window?: unknown }).window = originalWindow;
  }
}

describe('3D raycast picking for elevated custom lights', () => {
  it('intersects rays with elevated light spheres accurately', () => {
    const ray: Ray3 = { originX: 0, originY: 10, originZ: 0, dirX: 1, dirY: 0, dirZ: 0 };
    expect(intersectRaySphere(ray, 5, 10, 0, 0.5)).toBeCloseTo(4.5, 4);
    expect(intersectRaySphere(ray, 5, 12, 0, 0.5)).toBeNull();
    // Behind ray origin
    expect(intersectRaySphere(ray, -5, 10, 0, 0.5)).toBeNull();
  });

  it('picks an elevated custom light at an oblique angle even when the ray misses the terrain behind it', () => {
    const grid = new TerrainGrid(16, 16);
    const lighting = new LightingManager(makeLightingHost(), new Container3D());
    const highLight = lighting.addCustomLight({
      name: 'Candelabro alto',
      layer: 'surface',
      tileX: 5,
      tileZ: 5,
      elevationFeet: 25,
      color: '#ff9442',
      intensity: 14,
      brightFeet: 20,
      dimFeet: 20,
      flicker: false,
    });

    const wx = 5 * TILE_SIZE_METERS;
    const wy = 25 * METERS_PER_FOOT;
    const wz = 5 * TILE_SIZE_METERS;

    // Horizontal/upward-tilted oblique ray aimed directly at the elevated light sphere (never hits terrain y = 0!)
    const obliqueRay: Ray3 = {
      originX: wx - 8,
      originY: wy - 1,
      originZ: wz,
      dirX: 8,
      dirY: 1,
      dirZ: 0,
    };

    const picked = lighting.pickCustomLightByRay(obliqueRay, grid, 'surface', 0);
    expect(picked?.id).toBe(highLight.id);
  });

  it('selects the closer light along the ray when two elevated lights overlap in view', () => {
    const grid = new TerrainGrid(16, 16);
    const lighting = new LightingManager(makeLightingHost(), new Container3D());
    const nearLight = lighting.addCustomLight({
      name: 'Próxima',
      layer: 'surface',
      tileX: 4,
      tileZ: 4,
      elevationFeet: 15,
      color: '#ff9442',
      intensity: 14,
      brightFeet: 20,
      dimFeet: 20,
      flicker: false,
    });
    lighting.addCustomLight({
      name: 'Distante',
      layer: 'surface',
      tileX: 8,
      tileZ: 4,
      elevationFeet: 15,
      color: '#6ec6ff',
      intensity: 14,
      brightFeet: 20,
      dimFeet: 20,
      flicker: false,
    });

    const wy = 15 * METERS_PER_FOOT;
    const wz = 4 * TILE_SIZE_METERS;
    const ray: Ray3 = {
      originX: 0,
      originY: wy,
      originZ: wz,
      dirX: 1,
      dirY: 0,
      dirZ: 0,
    };

    expect(lighting.pickCustomLightByRay(ray, grid, 'surface', 0)?.id).toBe(nearLight.id);
  });
});

describe('ToolController placement vs selection transform separation', () => {
  beforeEach(installMockWindow);
  afterEach(restoreMockWindow);

  it('does not overwrite assetTool placement transform when selecting and editing an existing prop', () => {
    const { controller, placedMap } = createHarness();
    controller.setActiveTool('ASSET');

    // Configure placement ghost transform
    controller.assetTool.rotationDegrees = 45;
    controller.assetTool.rotationXDegrees = 10;
    controller.assetTool.rotationZDegrees = 15;
    controller.assetTool.flipX = true;
    controller.assetTool.decoration = false;
    controller.assetTool.scaleX = 1.5;
    controller.assetTool.scaleY = 1.5;
    controller.assetTool.scaleZ = 1.5;
    controller.assetTool.yOffsetFeet = 2.5;

    const existing: PlacedAsset = {
      id: 'prop_existing_1',
      entry: makePropEntry(),
      layer: 'surface',
      tileX: 4,
      tileZ: 4,
      rotationDegrees: 180,
      rotationXDegrees: 30,
      rotationZDegrees: 60,
      flipX: false,
      decoration: true,
      scalePolicy: 'metric_1_0m',
      scaleX: 0.6,
      scaleY: 0.8,
      scaleZ: 0.6,
      yOffsetFeet: 5,
      caveVoidEnabled: false,
    } as PlacedAsset;
    placedMap.set(existing.id, existing);

    // Switch to select mode and click existing prop
    controller.setAssetSubMode('select');
    controller.selectPlacedProp(existing.id);

    // Selection transform mirrors existing prop
    expect(controller.isEditingSelectedProps).toBe(true);
    expect(controller.getActiveAssetTransformState().rotationDegrees).toBe(180);
    expect(controller.getActiveAssetTransformState().scaleX).toBe(0.6);
    expect(controller.getActiveAssetTransformState().uniformScale).toBe(false);

    // Placement transform remains completely intact!
    expect(controller.assetTool.rotationDegrees).toBe(45);
    expect(controller.assetTool.rotationXDegrees).toBe(10);
    expect(controller.assetTool.rotationZDegrees).toBe(15);
    expect(controller.assetTool.flipX).toBe(true);
    expect(controller.assetTool.decoration).toBe(false);
    expect(controller.assetTool.scaleX).toBe(1.5);
    expect(controller.assetTool.yOffsetFeet).toBe(2.5);

    // Edit selected prop via rotate, flip, decoration, elevation, and transform patch
    controller.rotateAssetAxis('y', 90);
    controller.toggleAssetFlipX();
    controller.setAssetDecoration(false);
    controller.setAssetElevationFeet(10);
    controller.applyAssetTransformChange({ scaleX: 2.0, scaleY: 2.0, scaleZ: 2.0 });

    expect(existing.rotationDegrees).toBe(270);
    expect(existing.flipX).toBe(true);
    expect(existing.decoration).toBe(false);
    expect(existing.yOffsetFeet).toBe(10);
    expect(existing.scaleX).toBe(2.0);

    // Placement transform STILL untouched
    expect(controller.assetTool.rotationDegrees).toBe(45);
    expect(controller.assetTool.flipX).toBe(true);
    expect(controller.assetTool.scaleX).toBe(1.5);
    expect(controller.assetTool.yOffsetFeet).toBe(2.5);

    // Returning to place mode clears selection and exposes the original placement transform for ghost preview
    controller.setAssetSubMode('place');
    expect(controller.isEditingSelectedProps).toBe(false);
    expect(controller.getActiveAssetTransformState()).toBe(controller.assetTool);
    expect(controller.getActiveAssetTransformState().rotationDegrees).toBe(45);
    expect(controller.getActiveAssetTransformState().scaleX).toBe(1.5);

    controller.destroy();
  });
});

describe('ToolController pointer capture and pointerleave cleanup', () => {
  beforeEach(installMockWindow);
  afterEach(restoreMockWindow);

  it('captures pointer on drag start (sculpt & marquee) and clears hover overlays on pointerleave', () => {
    const { controller, canvas, surfaceRenderer, assets } = createHarness();
    const hoverEvents: unknown[] = [];
    controller.onHoverChange = (telemetry) => {
      hoverEvents.push(telemetry.hit);
    };

    // Start a sculpt stroke -> should capture pointer 7
    controller.setActiveTool('SCULPT');
    canvas.dispatch('pointerdown', { button: 0, pointerId: 7, clientX: 100, clientY: 100, shiftKey: false });
    expect(canvas.setPointerCapture).toHaveBeenCalledWith(7);

    // pointerleave during active drag must NOT wipe the stroke preview
    surfaceRenderer.setBrushPreview.mockClear();
    canvas.dispatch('pointerleave', { pointerId: 7 });
    expect(surfaceRenderer.setBrushPreview).not.toHaveBeenCalled();

    // Releasing pointer ends drag and releases capture
    mockWindowTarget.dispatchEvent(Object.assign(new Event('pointerup'), { pointerId: 7 }));
    expect(canvas.releasePointerCapture).toHaveBeenCalledWith(7);

    // pointerleave when idle clears brush preview, ghost preview, and emits null hover
    surfaceRenderer.setBrushPreview.mockClear();
    assets.hideGhostPreview.mockClear();
    hoverEvents.length = 0;
    canvas.dispatch('pointerleave', { pointerId: 7 });
    expect(surfaceRenderer.setBrushPreview).toHaveBeenCalledWith([], []);
    expect(assets.hideGhostPreview).toHaveBeenCalled();
    expect(hoverEvents.at(-1)).toBeNull();

    // Marquee selection in ASSET select mode also captures pointer
    controller.setActiveTool('ASSET');
    controller.setAssetSubMode('select');
    canvas.setPointerCapture.mockClear();
    canvas.dispatch('pointerdown', { button: 0, pointerId: 11, clientX: 50, clientY: 50, shiftKey: false, altKey: false, ctrlKey: false });
    expect(canvas.setPointerCapture).toHaveBeenCalledWith(11);

    controller.destroy();
    expect(canvas.releasePointerCapture).toHaveBeenCalledWith(11);
  });
});
