import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import type { Asset3dCatalogStatus } from '../../shared/ipc';
import { create3dAssetController, create3dCatalogIndexer, type Catalog3dProgress, type Catalog3dScanner, type Catalog3dSnapshot } from './catalog-3d';

const dirs: string[] = [];
function directory(): string {
  const dir = mkdtempSync(join(tmpdir(), 'vtt-catalog-worker-'));
  dirs.push(dir);
  return dir;
}
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

it('reuses only unchanged models and reparses modified metadata and model files', () => {
  const root = directory();
  const path = join(root, 'chair.obj');
  const index = create3dCatalogIndexer();
  let progress: Catalog3dProgress | undefined;
  const scan = () => index({ root, custom: [] }, value => { progress = value; }).entries;
  writeFileSync(path, 'v 0 0 0\nv 1 2 1\n');
  expect(scan()[0]?.rawBounds).toEqual([1, 2, 1]);
  expect(progress).toMatchObject({ processed: 1, total: 1, reused: 0 });
  writeFileSync(join(root, 'chair.model.json'), '{"displayName":"Cadeira de teste"}');
  expect(scan()[0]).toMatchObject({ name: 'Cadeira de teste', rawBounds: [1, 2, 1] });
  expect(progress).toMatchObject({ processed: 1, total: 1, reused: 1 });
  writeFileSync(path, 'v 0 0 0\nv 11 3 1\n');
  expect(scan()[0]?.rawBounds).toEqual([11, 3, 1]);
  expect(progress).toMatchObject({ processed: 1, total: 1, reused: 0 });
  rmSync(path);
  expect(scan()).toEqual([]);
  writeFileSync(path, 'v 0 0 0\nv 1 2 1\n');
  expect(scan()).toHaveLength(1);
  expect(progress).toMatchObject({ reused: 0 });
});

it('bounds the GLB header read even if the file declares a very large JSON chunk', () => {
  const root = directory();
  const header = Buffer.alloc(20);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(0xffff_ffff, 12);
  writeFileSync(join(root, 'broken.glb'), header);
  const index = create3dCatalogIndexer();
  expect(index({ root, custom: [] }, () => undefined).entries[0]).toMatchObject({ name: 'broken', hasAnimation: false });
});

it('joins concurrent callers, ignores superseded scans, and serves model streams without waiting', async () => {
  const root = directory();
  const custom = directory();
  writeFileSync(join(root, 'chair.obj'), 'v 1 2 3\n');
  writeFileSync(join(custom, 'lamp.obj'), 'v 2 3 4\n');
  const request = new Request('vtt-3d://catalog.json');
  const index = create3dCatalogIndexer();
  let resume: () => void = () => undefined;
  const pause = new Promise<void>(resolve => { resume = resolve; });
  let emitOld: ((value: Catalog3dProgress) => void) | undefined;
  const scan = vi.fn<Catalog3dScanner>(async (input, report) => {
    if (input.custom.length === 0) {
      emitOld = report;
      await pause;
    }
    return index(input, report);
  });
  const events: Asset3dCatalogStatus[] = [];
  let folders: string[] = [];
  const controller = create3dAssetController(root, scan, () => folders, status => { events.push(status); });
  const first = controller.handler(request);
  const second = controller.handler(request);
  expect(scan).toHaveBeenCalledTimes(1);
  expect(controller.status()).toEqual({ phase: 'discovering' });
  expect(controller.getEntry('chair')).toBeUndefined();
  expect(await (await controller.handler(new Request('vtt-3d://models/chair.obj'))).text()).toBe('v 1 2 3\n');
  folders = [custom];
  controller.invalidate();
  emitOld?.({ phase: 'indexing', processed: 99, total: 99, reused: 99 });
  expect(events).toEqual([{ phase: 'discovering' }]);
  resume();
  for (const result of await Promise.all([first, second])) {
    expect(await result.json()).toMatchObject({ count: 2 });
  }
  expect(scan).toHaveBeenCalledTimes(2);
  expect(controller.getEntry('lamp')).toMatchObject({ name: 'lamp' });
  expect(events.at(-1)).toEqual({ phase: 'idle' });
  await controller.handler(request);
  expect(scan).toHaveBeenCalledTimes(2);
});

it('reports failure without replacing a good index, then retries on the next refresh', async () => {
  const root = directory();
  writeFileSync(join(root, 'chair.obj'), 'v 1 2 3\n');
  const index = create3dCatalogIndexer();
  let fail = false;
  const scan: Catalog3dScanner = (req, report): Promise<Catalog3dSnapshot> => fail
    ? Promise.reject(new Error('worker unavailable'))
    : Promise.resolve(index(req, report));
  const controller = create3dAssetController(root, scan);
  await controller.ready();
  fail = true;
  controller.invalidate();
  expect((await controller.handler(new Request('vtt-3d://catalog.json'))).status).toBe(503);
  expect(controller.status()).toEqual({ phase: 'failed' });
  expect(controller.getEntry('chair')).toMatchObject({ name: 'chair' });
  fail = false;
  await controller.ready();
  expect(controller.status()).toEqual({ phase: 'idle' });
});
