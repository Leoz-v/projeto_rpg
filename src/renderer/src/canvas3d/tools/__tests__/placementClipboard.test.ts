import { Container3D } from '@pixi/3d';
import { Assets } from 'pixi.js';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { AssetManager } from '../../render/assetManager';
import { buildObjSceneSource, parseObjText } from '../../render/loaders/objLoader';
import { TILE_SIZE_METERS } from '../../terrain/constants';
import { TerrainGrid } from '../../terrain/terrainGrid';
import { createHarness, makePropEntry } from './editorHarness';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function setup() {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', { querySelector: () => null });
  const source = buildObjSceneSource(
    parseObjText('o Box\nv 0 0 0\nv 1 0 0\nv 0 1 1\nf 1 2 3'), new Map(), new Map(),
  );
  const loader: { load(url: string): Promise<typeof source> } = Assets;
  const load = vi.spyOn(loader, 'load').mockResolvedValue(source);
  const root = new Container3D();
  const grid = new TerrainGrid(16, 16);
  const assets = new AssetManager(grid, root);
  const chair = makePropEntry();
  const table = { ...makePropEntry('table'), glbUrl: 'table.glb', nominalWidthTiles: 2 };
  const catalog = [chair, table];
  vi.spyOn(assets, 'entries', 'get').mockReturnValue(catalog);
  const { controller, canvas } = createHarness(assets);
  onTestFinished(() => {
    controller.destroy();
    assets.destroy();
    source.destroy();
  });
  controller.setActiveTool('ASSET');
  controller.setAssetSubMode('select');
  const first = await assets.placeAsset(chair, 8.75, 7.5, {
    rotationDegrees: 32, rotationXDegrees: 10, rotationZDegrees: 15, flipX: true,
    scalePolicy: 'metric_1_0m', scaleX: 0.7, scaleY: 1.3, scaleZ: 2, yOffsetFeet: 4,
    wallDecorMode: 'straight_offset', wallSide: 'N', roofLayer: true, caveVoid: true,
    decoration: true, lightColor: '#ff8844',
  });
  const primary = await assets.placeAsset(table, 6.5, 8, { rotationDegrees: 90 });
  controller.setSelectedPlacedProps([first.id, primary.id], primary.id);
  vi.spyOn(controller.scene, 'clientPointToRay').mockImplementation((x, y) => ({
    originX: x * TILE_SIZE_METERS, originY: 12, originZ: y * TILE_SIZE_METERS,
    dirX: 0, dirY: -1, dirZ: 0,
  }));
  const hover = (x: number, z: number) => { canvas.dispatch('pointermove', { clientX: x, clientY: z }); };
  return { assets, controller, canvas, first, primary, hover, catalog, root, load, grid };
}

function shortcut(code: string, options = {}) {
  const event = Object.assign(new Event('keydown', { cancelable: true }), { code, ctrlKey: true }, options);
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

describe('3D object clipboard', () => {
  it('anchors the primary under the cursor, preserves copied properties and undoes the entire paste', async () => {
    const { assets, controller, first, primary, hover } = await setup();
    const before = assets.snapshotPlaced(first.id);
    expect(shortcut('KeyC')).toBe(true);
    expect(controller.history.undoCount).toBe(0);
    assets.updatePlacedTransform(first.id, { tileX: 12, rotationDegrees: 180 });
    controller.selectPlacedProp(null);
    hover(3.25, 4.25);
    expect(shortcut('KeyV')).toBe(true);
    await vi.waitFor(() => { expect(controller.history.undoCount).toBe(1); });
    const [a, b] = controller.getSelectedPlacedProps();
    expect(a).toMatchObject({ tileX: 3.5, tileZ: 5, rotationDegrees: 90 });
    expect(controller.assetTool.selectedPlacedId).toBe(a!.id);
    const pasted = { ...before, id: b!.id, tileX: 5.75, tileZ: 4.5 };
    expect(assets.snapshotPlaced(b!.id)).toEqual(pasted);
    expect(new Set(assets.placedAssets.map(p => p.id)).size).toBe(4);
    await controller.undo();
    expect(assets.placedAssets.map(p => p.id)).toEqual([first.id, primary.id]);
    expect(controller.isDirty).toBe(false);
    await controller.redo();
    expect(assets.snapshotPlaced(b!.id)).toEqual(pasted);
    expect(assets.getById(a!.id)).toBeTruthy();
  });

  it('pastes repeatedly with new IDs even after deletion, using the active layer and free snap', async () => {
    const { controller, hover } = await setup();
    controller.copySelectedPlacedProps();
    controller.deleteSelectedPlacedProps();
    controller.setActiveLayer('interior');
    controller.assetTool.snapMode = 'free';
    hover(2.25, 3.75);
    const first = await controller.pastePlacedPropsAtCursor();
    expect(first).toMatchObject([
      { tileX: 2.25, tileZ: 3.75, layer: 'interior' },
      { tileX: 4.5, tileZ: 3.25, layer: 'interior' },
    ]);
    hover(5, 6);
    const second = await controller.pastePlacedPropsAtCursor();
    expect(new Set([...first, ...second].map(p => p.id)).size).toBe(4);
    await controller.undo();
    expect(controller.assets.placedAssets.map(p => p.id)).toEqual(first.map(p => p.id));
  });

  it('rejects a missing hit, overhanging primary, outlying member or missing definition without partial changes', async () => {
    const { controller, canvas, primary, hover, catalog, assets } = await setup();
    controller.copySelectedPlacedProps();
    const place = vi.spyOn(assets, 'placePropGroup');
    hover(4, 5);
    canvas.dispatch('pointerleave', {});
    expect(await controller.pastePlacedPropsAtCursor()).toEqual([]);
    hover(4, 15.5);
    expect(await controller.pastePlacedPropsAtCursor()).toEqual([]);
    hover(14, 4);
    expect(await controller.pastePlacedPropsAtCursor()).toEqual([]);
    catalog.shift();
    hover(4, 4);
    expect(await controller.pastePlacedPropsAtCursor()).toEqual([]);
    expect(place).not.toHaveBeenCalled();
    expect(assets.placedAssets).toHaveLength(2);
    expect(controller.assetTool.selectedPlacedId).toBe(primary.id);
    expect(controller.history.undoCount).toBe(0);
  });

  it('keeps the scene and history intact when a model fails to load', async () => {
    const { controller, hover, assets, root, load, catalog } = await setup();
    controller.copySelectedPlacedProps();
    catalog[0] = { ...catalog[0]!, glbUrl: 'unavailable.glb' };
    load.mockRejectedValueOnce(new Error('unavailable'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const children = [...root.children];
    hover(4, 4);
    expect(await controller.pastePlacedPropsAtCursor()).toEqual([]);
    expect(root.children).toEqual(children);
    expect(assets.placedAssets).toHaveLength(2);
    expect(controller.history.undoCount).toBe(0);
  });

  it('rolls back models, shadows and cave meshes if the second transform fails', async () => {
    const { controller, hover, assets, root, grid } = await setup();
    controller.copySelectedPlacedProps();
    hover(4, 4);
    const children = [...root.children];
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(grid, 'sampleHeightAtTileCoord').mockImplementation(x => {
      if (x > 6) throw new Error('terrain unavailable');
      return 0;
    });
    expect(await controller.pastePlacedPropsAtCursor()).toEqual([]);
    expect(root.children).toEqual(children);
    expect(assets.placedAssets).toHaveLength(2);
    expect(controller.history.undoCount).toBe(0);
  });

  it('can retry a failed group redo without leaving partial copies', async () => {
    const { controller, hover, assets, grid } = await setup();
    controller.copySelectedPlacedProps();
    hover(4, 4);
    const copies = await controller.pastePlacedPropsAtCursor();
    await controller.undo();
    const heights = vi.spyOn(grid, 'sampleHeightAtTileCoord').mockImplementation(x => {
      if (x > 6) throw new Error('terrain unavailable');
      return 0;
    });
    await expect(controller.redo()).rejects.toThrow('terrain unavailable');
    expect(assets.placedAssets).toHaveLength(2);
    expect(controller.history.canRedo).toBe(true);
    heights.mockRestore();
    await controller.redo();
    expect(assets.placedAssets.slice(2).map(p => p.id)).toEqual(copies.map(p => p.id));
  });

  it('leaves unrelated shortcuts, empty clipboards, dialogs and other tools alone', async () => {
    const { controller } = await setup();
    expect(shortcut('KeyV')).toBe(false);
    expect(shortcut('KeyC', { shiftKey: true })).toBe(false);
    controller.isModalOpen = () => true;
    expect(shortcut('KeyC')).toBe(false);
    controller.isModalOpen = () => false;
    expect(shortcut('KeyC', { ctrlKey: false, metaKey: true })).toBe(true);
    controller.setActiveTool('PAINT');
    expect(shortcut('KeyV')).toBe(false);
  });
});
