import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { MAX_MODEL_BYTES } from '../../shared/protocol';
import { glbProblem } from './glb';
import { AssetStore } from './store';
import { makeGlb } from './test-glb';

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

describe('GLB models', () => {
  it('accepts a self-contained model', () => {
    expect(glbProblem(makeGlb())).toBeNull();
    expect(glbProblem(makeGlb({ extensionsRequired: ['KHR_texture_transform'] }))).toBeNull();
  });

  it('refuses external files, unsupported compression, excess detail and damaged files', () => {
    expect(glbProblem(makeGlb({ images: [{ uri: 'https://example.com/a.png' }] }))).toContain('outros arquivos');
    expect(glbProblem(makeGlb({ images: [{ uri: 'texture.png' }] }))).toContain('outros arquivos');
    expect(glbProblem(makeGlb({ extensionsRequired: ['KHR_draco_mesh_compression'] }))).toContain('compressão');
    expect(glbProblem(makeGlb({ accessors: [{ count: 9_000_000 }] }))).toContain('triângulos');
    expect(glbProblem(makeGlb({ skins: [{ joints: Array.from({ length: 999 }, (_, i) => i) }] }))).toContain('ossos');
    expect(glbProblem(makeGlb({ meshes: [] }))).toContain('malha');
    expect(glbProblem(makeGlb().subarray(0, 60))).toContain('incompleto');
    expect(glbProblem(Buffer.from('not a model, just some text'))).toContain('GLB');
    expect(glbProblem(Buffer.alloc(MAX_MODEL_BYTES + 1))).toContain('MiB');
  });

  it('is stored and offered for download with its own type', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vtt-glb-'));
    dirs.push(dir);
    const store = new AssetStore(dir);
    const stored = store.put(makeGlb());
    expect(stored.mime).toBe('model/gltf-binary');
    expect(store.read(stored.sha256)?.mime).toBe('model/gltf-binary');
    const source = await store.openDownload(stored.sha256, new AbortController().signal);
    expect(source?.mime).toBe('model/gltf-binary');
    await source?.close();
    expect(() => store.put(makeGlb({ images: [{ uri: 'x.png' }] }))).toThrow();
  });
});
