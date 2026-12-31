// @vitest-environment happy-dom
import { Container3D } from '@pixi/3d';
import { Assets } from 'pixi.js';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { AssetManager } from '../../render/assetManager';
import { buildObjSceneSource, parseObjText } from '../../render/loaders/objLoader';
import { TILE_SIZE_METERS } from '../../terrain/constants';
import { TerrainGrid } from '../../terrain/terrainGrid';
import { EditorUI } from '../../ui/editorUI';
import { createHarness, makePropEntry } from './editorHarness';

afterEach(() => { vi.restoreAllMocks(); });

async function setup() {
  const source = buildObjSceneSource(
    parseObjText('o Box\nv 0 0 0\nv 1 0 0\nv 0 1 1\nf 1 2 3'), new Map(), new Map(),
  );
  const loader: { load(url: string): Promise<typeof source> } = Assets;
  vi.spyOn(loader, 'load').mockResolvedValue(source);
  const grid = new TerrainGrid(16, 16);
  const assets = new AssetManager(grid, new Container3D());
  const entry = makePropEntry();
  vi.spyOn(assets, 'entries', 'get').mockReturnValue([entry]);
  const { controller, canvas } = createHarness(assets, grid);
  onTestFinished(() => {
    controller.destroy();
    assets.destroy();
    source.destroy();
  });
  controller.setActiveTool('ASSET');
  controller.setAssetSubMode('select');
  const a = await assets.placeAsset(entry, 4, 6, { rotationDegrees: 15, yOffsetFeet: 2 });
  const b = await assets.placeAsset(entry, 8, 6, { rotationDegrees: 90, yOffsetFeet: 0.05 });
  controller.setSelectedPlacedProps([a.id, b.id], a.id);
  vi.spyOn(controller.scene, 'clientPointToRay').mockImplementation((x, z) => ({
    originX: x * TILE_SIZE_METERS, originY: 12, originZ: z * TILE_SIZE_METERS,
    dirX: 0, dirY: -1, dirZ: 0,
  }));
  return { controller, canvas, grid, assets, entry, a, b };
}

describe('3D selection inspector', () => {
  it('aligns to the primary, repeats against a different primary and disables distribution for pairs', async () => {
    const { controller, assets, entry, a, b } = await setup();
    const c = await assets.placeAsset(entry, 9.5, 9, {});
    const root = document.createElement('div');
    const ui = new EditorUI(root, controller);
    onTestFinished(() => { ui.destroy(); });
    const button = (selector: string) => root.querySelector<HTMLButtonElement>(selector)!;
    expect(button('[data-arrange="distributeX"]').disabled).toBe(true);
    button('[data-arrange="alignX"]').click();
    expect(b.tileX).toBe(a.tileX);
    controller.setSelectedPlacedProps([c.id, b.id], c.id);
    button('#as-repeat-arrangement').click();
    expect(b.tileX).toBe(9.5);
    expect(a.tileX).toBe(4);
    button('[data-arrange="alignZ"]').click();
    expect(b.tileZ).toBe(9);
    button('[data-group-pivot="individual"]').click();
    button('#as-rot-90').click();
    expect(b.rotationDegrees).toBe(180);
    expect(controller.groupPivot).toBe('individual');
  });

  it('spaces fractional coordinates between fixed endpoints in one undoable edit per axis', async () => {
    const { controller, assets, entry, a, b } = await setup();
    const c = await assets.placeAsset(entry, 5.5, 8, {});
    assets.updatePlacedTransform(b.id, { tileZ: 11.5 });
    controller.setSelectedPlacedProps([b.id, a.id, c.id]);
    controller.arrangeSelectedProps('distributeX');
    controller.arrangeSelectedProps('distributeZ');
    controller.arrangeSelectedProps('distributeZ');
    expect(c).toMatchObject({ tileX: 6, tileZ: 8.75 });
    expect(controller.history.undoCount).toBe(2);
    await controller.undo();
    expect(c).toMatchObject({ tileX: 6, tileZ: 8 });
    await controller.redo();
    expect(c.tileZ).toBe(8.75);
    expect(a).toMatchObject({ tileX: 4, tileZ: 6 });
    expect(b).toMatchObject({ tileX: 8, tileZ: 11.5 });
  });

  it('rejects a centered alignment if any footprint overhangs, and allows free placement at the edge', async () => {
    const { controller, assets, entry, a, b } = await setup();
    const wide = await assets.placeAsset({ ...entry, nominalWidthTiles: 3 }, 10, 8, {});
    assets.updatePlacedTransform(a.id, { tileX: 0.5 });
    controller.setSelectedPlacedProps([a.id, b.id, wide.id], a.id);
    controller.arrangeSelectedProps('alignX');
    expect([b.tileX, wide.tileX]).toEqual([8, 10]);
    expect(controller.lastArrangement).toBeNull();
    expect(controller.history.undoCount).toBe(0);
    controller.assetTool.snapMode = 'free';
    controller.arrangeSelectedProps('alignX');
    expect([b.tileX, wide.tileX]).toEqual([0.5, 0.5]);
  });

  it('matches world elevation across slopes, rejects impossible offsets, and grounds single objects', async () => {
    const { controller, assets, grid, entry, a, b } = await setup();
    grid.setHeight(4, 6, 128);
    grid.setHeight(8, 6, 256);
    controller.arrangeSelectedProps('matchElevation');
    expect(b.yOffsetFeet).toBe(-3);
    expect(assets.getWorldRing(b).y).toBeCloseTo(assets.getWorldRing(a).y);
    const c = await assets.placeAsset(entry, 10, 10, {});
    grid.setHeight(10, 10, 1024);
    controller.setSelectedPlacedProps([b.id, c.id, a.id]);
    grid.setHeight(4, 6, 0);
    controller.arrangeSelectedProps('matchElevation');
    expect(b.yOffsetFeet).toBe(-3);
    expect(controller.history.undoCount).toBe(1);
    await controller.undo();
    expect(b.yOffsetFeet).toBe(0.05);
    controller.selectPlacedProp(b.id);
    controller.arrangeSelectedProps('ground');
    expect(b.yOffsetFeet).toBe(0);
    expect(controller.selectionTransform.yOffsetFeet).toBe(0);
    expect(a.yOffsetFeet).toBe(2);
  });
});

describe('group yaw pivots', () => {
  it('rotates around the primary via R, preserves relative yaw via the slider and rejects turns outside the map', async () => {
    const { controller, a, b } = await setup();
    controller.setGroupPivot('active');
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR' }));
    expect(a).toMatchObject({ tileX: 4, tileZ: 6, rotationDegrees: 105 });
    expect(b).toMatchObject({ tileX: 4, tileZ: 2, rotationDegrees: 180 });
    await controller.undo();
    controller.setGroupPivot('individual');
    controller.applyAssetTransformChange({ rotationDegrees: 45 });
    expect(b).toMatchObject({ tileX: 8, tileZ: 6, rotationDegrees: 120 });
    controller.setGroupPivot({ tileX: 0.5, tileZ: 0.5 });
    controller.rotateAssetAxis('y', 90);
    expect(a).toMatchObject({ tileX: 4, tileZ: 6, rotationDegrees: 45 });
    expect(controller.selectionTransform.rotationDegrees).toBe(45);
    expect(controller.history.undoCount).toBe(1);
  });

  it('picks a tile without changing selection, supports Escape and turns single objects in place', async () => {
    const { controller, canvas, a, b } = await setup();
    controller.setGroupPivot('pick');
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape' }));
    expect(controller.groupPivot).toBe('median');
    expect(controller.pickingGroupPivot).toBe(false);
    controller.setGroupPivot('pick');
    canvas.dispatch('pointerdown', { button: 0, clientX: 5.1, clientY: 6.2 });
    expect(controller.groupPivot).toEqual({ tileX: 5.5, tileZ: 6.5 });
    expect(controller.assetTool.selectedPlacedIds).toEqual([a.id, b.id]);
    controller.rotateAssetAxis('y', 90);
    expect(a).toMatchObject({ tileX: 5, tileZ: 8 });
    expect(b).toMatchObject({ tileX: 5, tileZ: 4 });
    controller.selectPlacedProp(b.id);
    controller.rotateAssetAxis('y', 90);
    expect(b).toMatchObject({ tileX: 5, tileZ: 4, rotationDegrees: 270 });
    controller.setActiveLayer('interior');
    expect(controller.groupPivot).toBe('median');
  });

  it('uses the same pivot for gizmo picking, live updates and history', async () => {
    const { controller, canvas, a, b } = await setup();
    const render = vi.spyOn(controller.renderer, 'setRotationGizmo');
    controller.setGroupPivot('active');
    const gizmo = render.mock.lastCall![0]!;
    expect(gizmo.x).toBe(4 * TILE_SIZE_METERS);
    const radius = gizmo.radius / TILE_SIZE_METERS;
    canvas.dispatch('pointerdown', { button: 0, pointerId: 1, clientX: 4, clientY: 6 + radius });
    canvas.dispatch('pointermove', { clientX: 4 + radius, clientY: 6 });
    expect(b).toMatchObject({ tileX: 4, tileZ: 2, rotationDegrees: 180 });
    canvas.dispatch('pointermove', { clientX: 4, clientY: 6 + radius });
    expect(b).toMatchObject({ tileX: 8, tileZ: 6, rotationDegrees: 90 });
    canvas.dispatch('pointermove', { clientX: 4 + radius, clientY: 6 });
    window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1 }));
    expect(controller.history.undoCount).toBe(1);
    await controller.undo();
    expect(a.rotationDegrees).toBe(15);
    expect(b.tileX).toBe(8);
    await controller.redo();
    expect(b.tileZ).toBe(2);
  });

  it('discards a gizmo drag ending outside the map after a valid preview', async () => {
    const { controller, canvas, a, b } = await setup();
    const render = vi.spyOn(controller.renderer, 'setRotationGizmo');
    controller.setGroupPivot('active');
    const radius = render.mock.lastCall![0]!.radius / TILE_SIZE_METERS;
    canvas.dispatch('pointerdown', { button: 0, pointerId: 1, clientX: 4, clientY: 6 + radius });
    canvas.dispatch('pointermove', { clientX: 4 + radius, clientY: 6 });
    expect(b.tileZ).toBe(2);
    canvas.dispatch('pointermove', { clientX: 4, clientY: 6 - radius });
    window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1 }));
    expect(b).toMatchObject({ tileX: 8, tileZ: 6, rotationDegrees: 90 });
    expect(a.rotationDegrees).toBe(15);
    expect(controller.history.undoCount).toBe(0);
  });
});
