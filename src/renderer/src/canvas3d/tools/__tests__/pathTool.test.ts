// @vitest-environment happy-dom
import { Container3D, Mesh3D } from '@pixi/3d';
import { Assets } from 'pixi.js';
import { afterEach, expect, it, onTestFinished, vi } from 'vitest';
import { parseMapDocument } from '../../map/mapDocument';
import { AssetManager } from '../../render/assetManager';
import { LiquidRenderer } from '../../render/liquidRenderer';
import { TerrainRenderer } from '../../render/terrainRenderer';
import { buildObjSceneSource, parseObjText } from '../../render/loaders/objLoader';
import { TILE_SIZE_METERS } from '../../terrain/constants';
import { TerrainGrid, TILE_AUTO_UNDERLAY_OVERRIDE } from '../../terrain/terrainGrid';
import { EditorUI } from '../../ui/editorUI';
import { pathDefaults, pathCurve, planPathTerrain, type PathPreset } from '../pathTool';
import { createHarness, makePropEntry } from './editorHarness';

afterEach(() => { vi.restoreAllMocks(); });

it('keeps the cached draw range valid when a long route becomes a short paint brush', () => {
  const root = new Container3D();
  const renderer = new TerrainRenderer(new TerrainGrid(16, 16), new Container3D(), root);
  onTestFinished(() => { renderer.destroy(); });
  const edge = { x0: 2, z0: 2, x1: 8, z1: 8, color: [1, 1, 1] as const, groundOnly: true };
  renderer.setBrushPreview([], [], Array.from({ length: 350 }, () => edge));
  const mesh = root.children.find(m => m.label === 'brush_preview');
  if (!(mesh instanceof Mesh3D)) throw new Error('Missing preview');
  const cached = mesh.geometry.indexCount;
  renderer.setBrushPreview([], [{ tx: 1, tz: 1, color: [1, 1, 1] }]);
  const data = mesh.geometry.attributes.aPosition!.buffer.data as Float32Array;
  expect(data.slice(8 * 3, cached * 3).every(n => n === 0)).toBe(true);
  expect(mesh.geometry.indexCount).toBe(cached);
});

it('restores hover on the same tile after a layer switch and clears route lines when switching brushes', () => {
  const { controller, canvas } = setup('stone');
  const hover = () => { canvas.dispatch('pointermove', { clientX: 6, clientY: 7 }); };
  controller.setPathPoints(line);
  hover();
  controller.setActiveLayer('interior');
  const preview = vi.spyOn(controller.interiorRenderer, 'setBrushPreview');
  hover();
  expect(preview.mock.lastCall?.[0]).toHaveLength(1);
  controller.setPathPoints(line);
  controller.setActiveTool('PAINT');
  hover();
  expect(preview.mock.lastCall?.[2] ?? []).toHaveLength(0);
});

it('paints all 12 RedSol shapes across straight, sloped and tightly curved trails', () => {
  const grid = new TerrainGrid(16, 16);
  const start = { x: 2.5, z: 2.5 };
  const shapes = new Set<number>();
  const paint = (curve: typeof line, width: number) => {
    const planned = planPathTerrain(grid, curve, { ...pathDefaults('trail'), width });
    for (const t of planned.terrain.tiles) if (t.afterOverlay) shapes.add(t.afterShape);
    return planned.grid;
  };
  for (const rise of [0, 1, 2, 4, 6, 8, 11]) paint([start, { x: 12.5, z: 2.5 + rise }], 1);
  const straight = paint(line, 1);
  expect(straight.getTile(6, 7).overlayShape).toBe(1);
  expect(straight.getTile(6, 6).overlayId).toBe(0);
  expect(straight.getTile(6, 8).overlayId).toBe(0);
  const slope = paint([start, { x: 12.5, z: 7.5 }], 3.5);
  expect(slope.getTile(2, 0)).toMatchObject({ overlayShape: 6, overlayRotation: 2 });
  expect(slope.getTile(3, 1)).toMatchObject({ overlayShape: 10, overlayRotation: 1 });
  expect(slope.getTile(4, 1)).toMatchObject({ overlayShape: 8, overlayRotation: 3 });
  const turn = paint(pathCurve([start, { x: 10.5, z: 2.5 }, { x: 2.5, z: 13.5 }], true), 1);
  expect(turn.getTile(8, 3)).toMatchObject({ overlayShape: 9, overlayRotation: 0 });
  expect(shapes).toEqual(new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]));
});

const line = [{ x: 2.5, z: 7.5 }, { x: 12.5, z: 7.5 }];
const bend = [...line, { x: 12.5, z: 13.5 }];

function setup(preset: PathPreset) {
  const source = buildObjSceneSource(
    parseObjText('o Box\nv 0 0 0\nv 1 0 0\nv 0 1 1\nf 1 2 3'), new Map(), new Map(),
  );
  const loader: { load(url: string): Promise<typeof source> } = Assets;
  const load = vi.spyOn(loader, 'load').mockResolvedValue(source);
  const grid = new TerrainGrid(16, 16);
  const assets = new AssetManager(grid, new Container3D());
  const catalog = ['barleyfold.green_shoots', 'blackbeck.oak_footbridge', 'blackbeck.retaining_wall', 'reedbank.two_rail_fence']
    .map(key => ({ ...makePropEntry(key), glbUrl: key + '.glb' }));
  vi.spyOn(assets, 'entries', 'get').mockReturnValue(catalog);
  const liquids = new LiquidRenderer(new Container3D(), new Container3D(), new Container3D(), grid);
  const { controller, canvas } = createHarness(assets, grid, liquids);
  onTestFinished(() => {
    controller.destroy();
    liquids.destroy();
    assets.destroy();
    source.destroy();
  });
  controller.setActiveTool('PATH');
  controller.setPathSettings(pathDefaults(preset));
  vi.spyOn(controller.scene, 'clientPointToRay').mockImplementation((x, z) => ({
    originX: x * TILE_SIZE_METERS, originY: 12, originZ: z * TILE_SIZE_METERS, dirX: 0, dirY: -1, dirZ: 0,
  }));
  return { grid, controller, assets, liquids, canvas, load, catalog };
}

it('drafts with clicks and hotkeys, previews without editing and discards stale points', () => {
  const { controller, grid, canvas } = setup('trail');
  const root = document.createElement('div');
  const ui = new EditorUI(root, controller);
  onTestFinished(() => { ui.destroy(); });
  const key = (code: string) => window.dispatchEvent(new KeyboardEvent('keydown', { code }));
  const click = (x: number) => { canvas.dispatch('pointerdown', { button: 0, clientX: x, clientY: 7.5 }); };
  const apply = () => root.querySelector<HTMLButtonElement>('#path-apply')!;
  key('Digit8');
  key('Digit9');
  expect(apply().disabled).toBe(true);
  click(2.5);
  click(2.5);
  click(12.5);
  expect(controller.pathPoints).toEqual(line);
  expect(apply().disabled).toBe(false);
  canvas.dispatch('pointermove', { clientX: 12.5, clientY: 12.5 });
  expect(grid.getTile(5, 7).overlayId).toBe(0);
  key('Backspace');
  expect(apply().disabled).toBe(true);
  key('Escape');
  expect(controller.pathPoints).toHaveLength(0);
  expect(controller.isDirty).toBe(false);
  click(2.5);
  click(12.5);
  key('Enter');
  expect(grid.getTile(5, 7).overlayId).toBe(106);
  expect(controller.pathPoints).toHaveLength(0);
  click(1.5);
  controller.setActiveLayer('interior');
  expect(controller.pathPoints).toHaveLength(0);
  const select = root.querySelector<HTMLSelectElement>('#path-preset')!;
  select.value = 'river';
  select.dispatchEvent(new Event('change'));
  expect(controller.path.preset).toBe('river');
  expect(root.querySelector('[data-range="depthFeet"]')).toBeTruthy();
});

it('fits bends and separate materials, grades and undoes roadside objects and tile metadata together', async () => {
  const { controller, grid, assets } = setup('stone');
  grid.setHeight(6, 7, 128);
  grid.setHole(4, 7, true);
  const before = grid.toSnapshot();
  controller.setPathSettings({ ...controller.path, width: 3, core: 101, shoulder: 2, verge: 8, decorate: true });
  controller.setPathPoints(bend);
  await controller.applyPath();
  expect(grid.getTile(4, 7).overlayId).toBe(0);
  expect(grid.getTile(6, 7).overlayId).toBe(101);
  expect(grid.getTile(6, 9).underlayId).toBe(2);
  expect(grid.getTile(6, 10).underlayId).toBe(8);
  expect(grid.getHeight(6, 7)).toBe(0);
  expect(grid.overlayShapes.some(s => s > 1)).toBe(true);
  const after = grid.toSnapshot();
  const ids = assets.placedAssets.map(p => p.id);
  expect(ids.length).toBeGreaterThan(0);
  expect(assets.placedAssets.every(p => p.decoration)).toBe(true);
  expect(controller.history.undoCount).toBe(1);
  await controller.undo();
  expect(grid.toSnapshot()).toEqual(before);
  expect(assets.placedAssets).toHaveLength(0);
  expect(controller.isDirty).toBe(false);
  await controller.redo();
  expect(grid.toSnapshot()).toEqual(after);
  expect(assets.placedAssets.map(p => p.id)).toEqual(ids);
});

it('leaves the map untouched on missing, failed or cancelled model loads', async () => {
  const { controller, grid, assets, load, catalog } = setup('dirt');
  controller.setPathSettings({ ...controller.path, decorate: true });
  controller.setPathPoints(line);
  const before = grid.toSnapshot();
  const missing = catalog.shift()!;
  await controller.applyPath();
  expect(controller.pathPoints).toEqual(line);
  catalog.push(missing);
  load.mockRejectedValueOnce(new Error('offline'));
  await controller.applyPath();
  expect(grid.toSnapshot()).toEqual(before);
  const pending = controller.applyPath();
  controller.setPathPoints([]);
  await pending;
  expect(grid.toSnapshot()).toEqual(before);
  expect(assets.placedAssets).toHaveLength(0);
  expect(controller.history.undoCount).toBe(0);
});

it('merges water runs, saves a bent river, and restores the exact layer and water IDs', async () => {
  const { controller, grid, liquids } = setup('river');
  const straight = planPathTerrain(grid, line, controller.path);
  expect(straight.water).toHaveLength(1);
  expect(grid.getHeight(5, 7)).toBe(0);
  controller.setActiveLayer('interior');
  const before = controller.grid.toSnapshot();
  controller.setPathPoints(bend);
  await controller.applyPath();
  const water = liquids.serializeSurfaces();
  expect(water.length).toBeGreaterThan(1);
  expect(water.every(s => s.layer === 'interior' && s.levelFeet === -0.75)).toBe(true);
  expect(controller.grid.getHeight(5, 7)).toBeLessThan(-80);
  expect(grid.getHeight(5, 7)).toBe(0);
  expect(parseMapDocument(controller.buildMapDocument()).liquids).toEqual(water);
  controller.setActiveLayer('surface');
  await controller.undo();
  expect(controller.interiorGrid.toSnapshot()).toEqual(before);
  expect(liquids.count).toBe(0);
  await controller.redo();
  expect(liquids.serializeSurfaces()).toEqual(water);
});

it('rolls back the entire channel if a water mesh fails', async () => {
  const { controller, grid, liquids } = setup('river');
  const before = grid.toSnapshot();
  const add = liquids.addSurface.bind(liquids);
  vi.spyOn(liquids, 'addSurface').mockImplementationOnce(add).mockImplementationOnce(() => { throw new Error('mesh'); });
  controller.setPathPoints(bend);
  await controller.applyPath();
  expect(liquids.count).toBe(0);
  expect(controller.isDirty).toBe(false);
  expect(grid.toSnapshot()).toEqual(before);
});

it.each(['wall', 'fence', 'hedge', 'bridge'] as const)('repeats and orients %s sections in one command', async preset => {
  const { controller, grid, assets } = setup(preset);
  grid.setHeight(6, 7, -128);
  controller.setPathPoints(bend);
  await controller.applyPath();
  const props = assets.placedAssets;
  expect(props.length).toBeGreaterThan(3);
  expect(props[0]!.rotationDegrees).toBe(0);
  expect(props.at(-1)!.rotationDegrees).toBe(270);
  if (preset === 'bridge') expect(props.some(p => p.yOffsetFeet > 0)).toBe(true);
  if (preset === 'wall') expect(props[1]!.tileX - props[0]!.tileX).toBeLessThanOrEqual(props[0]!.scaleX);
  const saved = assets.serializePlacedProps();
  await controller.undo();
  expect(assets.placedAssets).toHaveLength(0);
  await controller.redo();
  expect(assets.serializePlacedProps()).toEqual(saved);
});

it('rounds corners without overshooting the map, including repeated points', () => {
  const curve = pathCurve([...bend, bend[2]!], true);
  expect(curve.length).toBeGreaterThan(3);
  expect(curve.every(p => p.x >= 2.5 && p.x <= 12.5 && p.z >= 7.5 && p.z <= 13.5)).toBe(true);
});

it('selects without extending, drags and inserts points, and replaces a river without excavating it twice', async () => {
  const { controller, canvas, grid, liquids } = setup('river');
  controller.setPathPoints(line);
  await controller.applyPath();
  const before = grid.toSnapshot();
  const water = liquids.serializeSurfaces();
  controller.setPathMode('select');
  const click = (x: number, z: number, shiftKey = false) => {
    canvas.dispatch('pointerdown', { clientX: x, clientY: z, pointerId: 5, button: 0, shiftKey });
  };
  const preview = vi.spyOn(controller.renderer, 'setBrushPreview');
  click(6.5, 7.5);
  expect(controller.pathPoints).toEqual(line);
  const selectedEdges = preview.mock.lastCall?.[2];
  canvas.dispatch('pointermove', { clientX: 6.5, clientY: 12.5 });
  expect(preview.mock.lastCall?.[2]).toEqual(selectedEdges);
  click(6.5, 7.5, true);
  expect(controller.pathPoints).toHaveLength(3);
  click(12.5, 7.5);
  canvas.dispatch('pointermove', { clientX: 12.5, clientY: 12.5 });
  window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 5 }));
  expect(controller.pathPoints.at(-1)).toEqual({ x: 12.5, z: 12.5 });
  expect(grid.toSnapshot()).toEqual(before);
  await controller.applyPath();
  expect(controller.paths).toHaveLength(1);
  expect(liquids.getAll().every(s => s.levelFeet === -0.75)).toBe(true);
  expect(grid.getHeight(12, 7)).toBe(0);
  expect(grid.getHeight(12, 12)).toBeLessThan(0);
  await controller.undo();
  expect(grid.toSnapshot()).toEqual(before);
  expect(liquids.serializeSurfaces()).toEqual(water);
  expect(controller.paths[0]?.points).toEqual(line);
  await controller.redo();
  expect(controller.paths[0]?.points).toHaveLength(3);
});

it('replaces and deletes decorated paths as units, retaining later manual changes outside the new route', async () => {
  const { controller, grid, assets } = setup('stone');
  controller.setPathSettings({ ...controller.path, decorate: true });
  controller.setPathPoints(line);
  await controller.applyPath();
  const ids = assets.placedAssets.map(p => p.id);
  expect(ids.length).toBeGreaterThan(0);
  grid.setOverlay(5, 7, 102);
  controller.selectPath(controller.paths[0]!);
  controller.setPathPoints(line.map(p => ({ ...p, z: 1.5 })));
  await controller.applyPath();
  expect(grid.getTile(5, 7).overlayId).toBe(102);
  expect(grid.getTile(6, 7).overlayId).toBe(0);
  expect(assets.placedAssets.every(p => !ids.includes(p.id))).toBe(true);
  await controller.undo();
  expect(assets.placedAssets.map(p => p.id)).toEqual(ids);
  controller.selectPath(controller.paths[0]!);
  await controller.applyPath(true);
  expect(assets.placedAssets).toHaveLength(0);
  expect(controller.paths).toHaveLength(0);
  expect(grid.getTile(5, 7).overlayId).toBe(102);
  await controller.undo();
  expect(controller.paths).toHaveLength(1);
  expect(assets.placedAssets.map(p => p.id)).toEqual(ids);
});

it.each(['main', 'dirt'] as const)('keeps the newer %s crossing when deleting a road without resurrecting the removed one', async preset => {
  const { controller, grid } = setup('main');
  const before = grid.toSnapshot();
  controller.setPathPoints(line);
  await controller.applyPath();
  controller.setPathSettings(pathDefaults(preset));
  controller.setPathPoints([{ x: 7.5, z: 1.5 }, { x: 7.5, z: 14.5 }]);
  await controller.applyPath();
  controller.selectPath(controller.paths[0]!);
  await controller.applyPath(true);
  expect(grid.getTile(7, 7).overlayId).toBe(pathDefaults(preset).core);
  controller.selectPath(controller.paths[0]!);
  await controller.applyPath(true);
  expect(grid.toSnapshot()).toEqual(before);
});

it('saves path references by document index and safely ignores malformed optional metadata', async () => {
  const { controller, assets } = setup('wall');
  controller.setPathPoints(line);
  await controller.applyPath();
  const doc = controller.buildMapDocument();
  const saved = parseMapDocument(doc).paths?.[0];
  expect(saved?.props).toEqual(assets.placedAssets.map((_, i) => i));
  expect(saved?.points).toEqual(line);
  expect(parseMapDocument({ ...doc, paths: [{ ...saved, points: [{ x: -1, z: 0 }] }] }).paths).toEqual([]);
});

it('recasts the path cursor when the camera moves under a stationary pointer', () => {
  const { controller, canvas } = setup('trail');
  const preview = vi.spyOn(controller.renderer, 'setBrushPreview');
  canvas.dispatch('pointermove', { clientX: 2.5, clientY: 7.5 });
  expect(preview.mock.lastCall?.[0][0]?.x).toBe(2.5 * TILE_SIZE_METERS);
  vi.spyOn(controller.scene, 'clientPointToRay').mockReturnValue({
    originX: 8.5 * TILE_SIZE_METERS, originY: 12, originZ: 7.5 * TILE_SIZE_METERS, dirX: 0, dirY: -1, dirZ: 0,
  });
  controller.syncPathCursor();
  expect(preview.mock.lastCall?.[0][0]?.x).toBe(8.5 * TILE_SIZE_METERS);
});

it('paints through the last tile of a fast drag and undoes it as a single stroke', async () => {
  const { controller, canvas, grid } = setup('trail');
  controller.setActiveTool('PAINT');
  Object.assign(controller.paint, { layer: 'OVERLAY', radius: 0, overlayId: 101, autoTile: true });
  vi.spyOn(performance, 'now').mockReturnValue(1000);
  canvas.dispatch('pointerdown', { button: 0, pointerId: 1, clientX: 2.5, clientY: 7.5 });
  canvas.dispatch('pointermove', { clientX: 3.5, clientY: 7.5 });
  canvas.dispatch('pointermove', { clientX: 7.5, clientY: 7.5 });
  window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1 }));
  for (let x = 2; x <= 7; x++) expect(grid.getTile(x, 7).overlayId).toBe(101);
  await controller.undo();
  expect(grid.overlayIds.every(id => id === 0)).toBe(true);
});

it('clips a main road at the border and replaces a temporary substrate with the chosen shoulder', () => {
  const grid = new TerrainGrid(16, 16);
  grid.setTileFull(0, 0, {
    underlayId: 16, autoBaseUnderlayId: 1, autoMetadata: TILE_AUTO_UNDERLAY_OVERRIDE,
    overlayId: 106, overlayShape: 1, overlayRotation: 0,
  });
  const edge = [{ x: 0.5, z: 0.5 }, { x: 0.5, z: 15.5 }];
  const settings = pathDefaults('main');
  const { terrain } = planPathTerrain(grid, edge, settings);
  expect(terrain.tiles.find(t => !t.tx && !t.tz)).toMatchObject({
    afterUnderlay: settings.shoulder, afterAutoBaseUnderlay: 0, afterOverlay: settings.core,
  });
  expect(terrain.tiles.every(t => t.tx < 5)).toBe(true);
  const trail = planPathTerrain(grid, edge, pathDefaults('trail'));
  expect(trail.terrain.tiles.length).toBeLessThan(terrain.tiles.length);
});

it('deduplicates river crossings and keeps all water rectangles within the grid', () => {
  const grid = new TerrainGrid(16, 16);
  const path = [{ x: 0.5, z: 0.5 }, { x: 15.5, z: 15.5 }, { x: 0.5, z: 15.5 }, { x: 15.5, z: 0.5 }];
  const { terrain, water } = planPathTerrain(grid, path, { ...pathDefaults('river'), depthFeet: 8 });
  const covered = new Set<number>();
  for (const rect of water) {
    for (let x = rect.x; x < rect.x + rect.width; x++) for (let z = rect.z; z < rect.z + rect.length; z++) {
      expect(grid.inTileBounds(x, z)).toBe(true);
      expect(covered.has(z * grid.width + x)).toBe(false);
      covered.add(z * grid.width + x);
    }
  }
  expect(covered.has(8 * grid.width + 8)).toBe(true);
  expect(terrain.heights.filter(h => h.vx === 8 && h.vz === 8)).toEqual([{ vx: 8, vz: 8, before: 0, after: -224 }]);
});
