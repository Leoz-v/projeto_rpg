import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { ASSET_CHUNK_BYTES, MAX_ASSET_BYTES } from '../../shared/protocol';
import { type ChunkPayload, ChunkAssembler, toChunks } from './chunks';
import { assetHashOf, assetResponse } from './protocol';
import { create3dAssetController, create3dCatalogIndexer, MAX_3D_ASSET_BYTES, scan3dAssets } from './catalog-3d';
import { AssetError, AssetStore, sha256Hex, sniffMime } from './store';

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG = [0xff, 0xd8, 0xff, 0xe0];
const WEBP = [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50];
const WEBM = [0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0x42, 0x82, 0x84, 0x77, 0x65, 0x62, 0x6d];
const MP4 = [0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d];
const image = (signature: number[], size = 100): Buffer => Buffer.concat([Buffer.from(signature), randomBytes(size)]);

const dirs: string[] = [];
const store = (): AssetStore => {
  const dir = mkdtempSync(join(tmpdir(), 'vtt-assets-'));
  dirs.push(dir);
  return new AssetStore(dir);
};

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('sniffMime', () => {
  it('recognizes PNG, JPEG, WebP and JSON objects by content, not by name', () => {
    expect(sniffMime(image(PNG))).toBe('image/png');
    expect(sniffMime(image(JPEG))).toBe('image/jpeg');
    expect(sniffMime(image(WEBP))).toBe('image/webp');
    expect(sniffMime(Buffer.from('{"schemaVersion":1}'))).toBe('application/json');
    expect(sniffMime(Buffer.from('  \n{"ok":true}'))).toBe('application/json');
    expect(sniffMime(Buffer.from('[1,2,3]'))).toBeUndefined();
    expect(sniffMime(Buffer.from('{invalid'))).toBeUndefined();
    expect(sniffMime(Buffer.from('GIF89a…'))).toBeUndefined();
    expect(sniffMime(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBe('image/svg+xml');
    expect(sniffMime(image(WEBM))).toBe('video/webm');
    expect(sniffMime(image(MP4))).toBe('video/mp4');
    expect(sniffMime(Buffer.alloc(0))).toBeUndefined();
  });

  it('serves WebM and MP4 videos with byte-range (206) and HEAD support on vtt-asset://', async () => {
    const s = store();
    const video = image(MP4, 200);
    const { sha256, mime } = s.put(video);
    expect(mime).toBe('video/mp4');
    const resolve = (hash: string) => Promise.resolve(s.read(hash));

    const head = await assetResponse(new Request(`vtt-asset://${sha256}`, { method: 'HEAD' }), resolve);
    expect(head.status).toBe(200);
    expect(head.headers.get('content-type')).toBe('video/mp4');
    expect(head.headers.get('accept-ranges')).toBe('bytes');
    expect(head.headers.get('content-length')).toBe(String(video.length));

    const partial = await assetResponse(new Request(`vtt-asset://${sha256}`, { headers: { Range: 'bytes=10-29' } }), resolve);
    expect(partial.status).toBe(206);
    expect(partial.headers.get('content-range')).toBe(`bytes 10-29/${video.length}`);
    expect(Buffer.from(await partial.arrayBuffer())).toEqual(video.subarray(10, 30));

    const oob = await assetResponse(new Request(`vtt-asset://${sha256}`, { headers: { Range: 'bytes=9999-10000' } }), resolve);
    expect(oob.status).toBe(416);
  });
});

describe('AssetStore', () => {
  it('stores by content hash, reads it back and ignores duplicates', () => {
    const s = store();
    const bytes = image(PNG);
    const stored = s.put(bytes);
    expect(stored).toEqual({ sha256: sha256Hex(bytes), mime: 'image/png', size: bytes.length });
    expect(s.has(stored.sha256)).toBe(true);
    expect(s.read(stored.sha256)?.bytes.equals(bytes)).toBe(true);
    expect(s.put(bytes)).toEqual(stored);
  });

  it('opens stored assets asynchronously and reads only the requested slices', async () => {
    const s = store();
    const signal = new AbortController().signal;
    const bytes = Buffer.from(' '.repeat(5_000) + '{"scene":{}}');
    const { sha256 } = s.put(bytes);
    const asset = await s.openDownload(sha256, signal);
    if (!asset) throw new Error('expected asset');
    try {
      expect(asset.mime).toBe('application/json');
      expect(asset.size).toBe(bytes.length);
      expect(await asset.read(4_999, 8)).toEqual(bytes.subarray(4_999, 5_007));
    } finally {
      await asset.close();
    }
    await expect(s.openDownload('0'.repeat(64), signal)).resolves.toBeUndefined();
  });

  it('refuses unsupported formats, empty files and content that does not match the hash', () => {
    const s = store();
    expect(() => s.put(Buffer.from('GIF89a'))).toThrow('Formato não suportado');
    expect(() => s.put(Buffer.alloc(0))).toThrow('Arquivo vazio');
    expect(() => s.put(image(PNG), 'e'.repeat(64))).toThrow('não confere');
    expect(s.has('e'.repeat(64))).toBe(false);
  });

  it('never leaves temporary files behind and rejects invalid hashes', () => {
    const s = store();
    const { sha256 } = s.put(image(JPEG));
    const folder = join(dirs[0] ?? '', sha256.slice(0, 2));
    expect(readdirSync(folder)).toEqual([sha256]);
    expect(s.has('../../etc/passwd')).toBe(false);
    expect(s.read('ABC')).toBeUndefined();
  });

  it('refuses images over 32 MiB', () => {
    expect(() => store().put(Buffer.concat([Buffer.from(PNG), Buffer.alloc(MAX_ASSET_BYTES)]))).toThrow('32 MiB');
  });
});

describe('chunks', () => {
  /** O pedaço `i`; falha o teste se não existir. */
  const at = (chunks: ChunkPayload[], i: number): ChunkPayload => {
    const chunk = chunks[i];
    if (!chunk) throw new Error(`sem o pedaço ${i}`);
    return chunk;
  };
  const big = image(PNG, ASSET_CHUNK_BYTES * 2 + 10);
  const sha = sha256Hex(big);

  it('splits into 512 KiB pieces and reassembles them', () => {
    const chunks = toChunks(sha, 'image/png', big);
    expect(chunks.map((c) => c.index)).toEqual([0, 1, 2]);
    expect(chunks.every((c) => c.count === 3 && c.totalSize === big.length)).toBe(true);
    const assembler = new ChunkAssembler(sha);
    expect(assembler.add(at(chunks, 0))).toBeUndefined();
    expect(assembler.add(at(chunks, 1))).toBeUndefined();
    expect(assembler.add(at(chunks, 2))?.bytes.equals(big)).toBe(true);
  });

  it('rejects out-of-order pieces, changed headers, extra data and a wrong hash', () => {
    const chunks = toChunks(sha, 'image/png', big);
    expect(() => new ChunkAssembler(sha).add(at(chunks, 1))).toThrow('fora de ordem');

    const headers = new ChunkAssembler(sha);
    headers.add(at(chunks, 0));
    expect(() => headers.add({ ...at(chunks, 1), totalSize: big.length + 1 })).toThrow('cabeçalhos diferentes');

    const lying = toChunks(sha, 'image/png', big).map((c) => ({ ...c, totalSize: 10 }));
    expect(() => new ChunkAssembler(sha).add(at(lying, 0))).toThrow('Mais dados');

    const other = image(PNG);
    const forged = toChunks(sha, 'image/png', other);
    expect(() => new ChunkAssembler(sha).add(at(forged, 0))).toThrow('não confere');
    expect(() => new ChunkAssembler(sha).add({ ...at(chunks, 0), sha256: 'f'.repeat(64) })).toThrow(AssetError);
  });
});

describe('vtt-asset protocol', () => {
  const sha = 'a'.repeat(64);

  it('reads the hash from vtt-asset://<sha256> only', () => {
    expect(assetHashOf(`vtt-asset://${sha}`)).toBe(sha);
    expect(assetHashOf(`vtt-asset://${sha}/`)).toBe(sha);
    expect(assetHashOf(`vtt-asset://${sha}/../x`)).toBeUndefined();
    expect(assetHashOf(`vtt-asset://${sha}?x=1`)).toBeUndefined();
    expect(assetHashOf('vtt-asset://nao-e-hash')).toBeUndefined();
    expect(assetHashOf(`https://${sha}`)).toBeUndefined();
  });

  it('answers with the bytes and type, 404 when missing and 400 for bad URLs', async () => {
    const bytes = image(WEBP);
    const resolve = (s: string) => Promise.resolve(s === sha ? { bytes, mime: 'image/webp' } : undefined);
    const ok = await assetResponse(new Request(`vtt-asset://${sha}`), resolve);
    expect(ok.status).toBe(200);
    expect(ok.headers.get('Content-Type')).toBe('image/webp');
    expect(ok.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(Buffer.from(await ok.arrayBuffer()).equals(bytes)).toBe(true);
    expect((await assetResponse(new Request(`vtt-asset://${'b'.repeat(64)}`), resolve)).status).toBe(404);
    expect((await assetResponse(new Request('vtt-asset://x'), resolve)).status).toBe(400);
    expect((await assetResponse(new Request(`vtt-asset://${sha}`, { method: 'POST' }), resolve)).status).toBe(405);
    expect((await assetResponse(new Request(`vtt-asset://${sha}`), () => Promise.reject(new Error('rede')))).status).toBe(502);
  });
});

describe('vtt-3d protocol', () => {
  const controllerFor = (dir: string, getExtraDirs?: () => readonly string[]) => {
    const index = create3dCatalogIndexer();
    return create3dAssetController(dir, (...args) => Promise.resolve(index(...args)), getExtraDirs);
  };
  const create3dAssetHandler = (dir: string) => controllerFor(dir).handler;

  it('serves the bundled 3D catalog and blocks path traversal', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vtt-3d-'));
    dirs.push(dir);
    const handler = create3dAssetHandler(dir);

    const catalogRes = await handler(new Request('vtt-3d://catalog.json'));
    expect(catalogRes.status).toBe(200);
    expect(catalogRes.headers.get('Content-Type')).toContain('application/json');
    const body = (await catalogRes.json()) as { count: number; assets: unknown[] };
    expect(body.count).toBe(0);
    expect(body.assets).toEqual([]);

    expect((await handler(new Request('vtt-3d://models/%2e%2e%2f%2e%2e%2fsecret.glb'))).status).toBe(403);
    expect((await handler(new Request('vtt-3d://models/missing.glb'))).status).toBe(404);
    expect((await handler(new Request('vtt-3d://catalog.json', { method: 'POST' }))).status).toBe(405);
  });

  it('serves assets from user-added folders, invalidates cache, and blocks traversal', async () => {
    const bundledDir = mkdtempSync(join(tmpdir(), 'vtt-3d-bundled-'));
    const customDir = mkdtempSync(join(tmpdir(), 'vtt-3d-custom-'));
    dirs.push(bundledDir, customDir);

    const glbBytes = Buffer.from('glTF-dummy-bytes');
    writeFileSync(join(customDir, 'my chair.glb'), glbBytes);

    let extraDirs: string[] = [join(tmpdir(), 'vtt-3d-nonexistent-folder')];
    const controller = controllerFor(bundledDir, () => extraDirs);

    // Nonexistent extra folder is skipped gracefully.
    const emptyBody = (await (await controller.handler(new Request('vtt-3d://catalog.json'))).json()) as { count: number };
    expect(emptyBody.count).toBe(0);

    // Add custom folder and invalidate cache.
    extraDirs = [customDir];
    controller.invalidate();

    const catalogRes = await controller.handler(new Request('vtt-3d://catalog.json'));
    expect(catalogRes.status).toBe(200);
    const body = (await catalogRes.json()) as { count: number; assets: { name: string; glbUrl: string; pack: string }[] };
    expect(body.count).toBe(1);
    const entry = body.assets[0];
    expect(entry).toBeDefined();
    if (!entry) throw new Error('expected entry');
    expect(entry.name).toBe('my chair');
    expect(entry.glbUrl).toMatch(/^vtt-3d:\/\/custom\/[a-f0-9]{12}\/my%20chair\.glb$/);

    // Serves the GLB file from the custom folder.
    const glbRes = await controller.handler(new Request(entry.glbUrl));
    expect(glbRes.status).toBe(200);
    expect(glbRes.headers.get('Content-Type')).toBe('model/gltf-binary');
    expect(Buffer.from(await glbRes.arrayBuffer())).toEqual(glbBytes);

    // Blocks path traversal on custom folder.
    const folderId = entry.glbUrl.split('/')[3];
    expect((await controller.handler(new Request(`vtt-3d://custom/${folderId}/%2e%2e%2fsecret.glb`))).status).toBe(403);
    expect((await controller.handler(new Request('vtt-3d://custom/unknownid/my%20chair.glb'))).status).toBe(404);
  });

  it('scans OBJ and FBX (ASCII & binary) alongside GLB and serves companion MTL/textures with proper MIME types', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vtt-3d-formats-'));
    dirs.push(dir);
    const packDir = join(dir, 'custom_pack');
    mkdirSync(packDir, { recursive: true });

    // 1. OBJ + MTL + sidecar + texture
    writeFileSync(
      join(packDir, 'stone_pillar.obj'),
      'mtllib stone_pillar.mtl\nv -0.5 0 -0.5\nv 0.5 0 -0.5\nv 0.5 2.0 0.5\nv -0.5 2.0 0.5\nf 1 2 3 4\n',
      'utf8'
    );
    writeFileSync(join(packDir, 'stone_pillar.mtl'), 'newmtl Stone\nKd 0.6 0.6 0.6\nmap_Kd stone.png\n', 'utf8');
    writeFileSync(join(packDir, 'stone.png'), image(PNG));

    // 2. ASCII FBX with AnimationStack and cm coordinates (200cm tall -> 2.0m)
    writeFileSync(
      join(packDir, 'banner_wave.fbx'),
      `; FBX 7.4.0 project file
GlobalSettings:  {
  Properties70:  {
    P: "UnitScaleFactor", "double", "Number", "", 1
    P: "UpAxis", "int", "Integer", "", 1
  }
}
Objects:  {
  Geometry: 100, "Geometry::Banner", "Mesh" {
    Vertices: *12 {
      a: -50,0,-10, 50,0,-10, 50,200,10, -50,200,10
    }
    PolygonVertexIndex: *4 {
      a: 0,1,2,-4
    }
  }
  AnimationStack: 200, "AnimStack::WindWave", "" {
  }
}
`,
      'utf8'
    );

    // 3. Binary FBX v7400 with zlib-compressed Vertices and AnimationStack
    const buildBinNode = (name: string, props: Buffer[], children: Buffer[], startOffset: number): Buffer => {
      const nameBuf = Buffer.from(name, 'utf8');
      const propsBuf = Buffer.concat(props);
      const headerSize = 13 + nameBuf.length + propsBuf.length;
      const childrenBuf = children.length > 0 ? Buffer.concat([...children, Buffer.alloc(13)]) : Buffer.alloc(0);
      const endOffset = startOffset + headerSize + childrenBuf.length;
      const head = Buffer.alloc(13);
      head.writeUInt32LE(endOffset, 0);
      head.writeUInt32LE(props.length, 4);
      head.writeUInt32LE(propsBuf.length, 8);
      head.writeUInt8(nameBuf.length, 12);
      return Buffer.concat([head, nameBuf, propsBuf, childrenBuf]);
    };
    const propStr = (s: string): Buffer => {
      const b = Buffer.from(s, 'utf8');
      const out = Buffer.alloc(5 + b.length);
      out.writeUInt8(0x53, 0); // 'S'
      out.writeUInt32LE(b.length, 1);
      b.copy(out, 5);
      return out;
    };
    const propI64 = (v: bigint): Buffer => {
      const out = Buffer.alloc(9);
      out.writeUInt8(0x4c, 0); // 'L'
      out.writeBigInt64LE(v, 1);
      return out;
    };
    const propF64ArrCompressed = (vals: number[]): Buffer => {
      const raw = Buffer.alloc(vals.length * 8);
      vals.forEach((v, i) => raw.writeDoubleLE(v, i * 8));
      const comp = deflateSync(raw);
      const out = Buffer.alloc(13 + comp.length);
      out.writeUInt8(0x64, 0); // 'd'
      out.writeUInt32LE(vals.length, 1);
      out.writeUInt32LE(1, 5); // zlib encoding
      out.writeUInt32LE(comp.length, 9);
      comp.copy(out, 13);
      return out;
    };
    // Build minimal Binary FBX: Objects -> [Geometry -> [Vertices], AnimationStack]
    const magic = Buffer.concat([Buffer.from('Kaydara FBX Binary  \0\x1a\0', 'latin1'), Buffer.alloc(4)]);
    magic.writeUInt32LE(7400, 23);
    const objectsHeaderLen = 13 + 'Objects'.length;
    const geomStart = 27 + objectsHeaderLen;
    const geomHeaderLen = 13 + 'Geometry'.length + 9 + (5 + 4) + (5 + 4);
    const vertsNode = buildBinNode(
      'Vertices',
      [propF64ArrCompressed([-100, 50, -100, 100, 50, -100, 100, 350, 100])],
      [],
      geomStart + geomHeaderLen
    );
    const geomNode = buildBinNode('Geometry', [propI64(1n), propStr('Mesh'), propStr('Mesh')], [vertsNode], geomStart);
    const animNode = buildBinNode(
      'AnimationStack',
      [propI64(2n), propStr('AnimStack::Spin\0\x01AnimStack'), propStr('')],
      [],
      geomStart + geomNode.length
    );
    const objectsNode = buildBinNode('Objects', [], [geomNode, animNode], 27);
    const binFbx = Buffer.concat([magic, objectsNode, Buffer.alloc(13)]);
    writeFileSync(join(packDir, 'crystal_orb.fbx'), binFbx);

    const entries = scan3dAssets(dir);
    expect(entries).toHaveLength(3);

    const objEntry = entries.find((e) => e.key === 'custom_pack.stone_pillar');
    expect(objEntry).toBeDefined();
    expect(objEntry?.format).toBe('obj');
    expect(objEntry?.glbUrl).toBe('vtt-3d://models/custom_pack/stone_pillar.obj');
    expect(objEntry?.rawBounds).toEqual([1, 2, 1]);
    expect(objEntry?.rawMinY).toBe(0);
    expect(objEntry?.hasAnimation).toBe(false);

    const asciiFbxEntry = entries.find((e) => e.key === 'custom_pack.banner_wave');
    expect(asciiFbxEntry).toBeDefined();
    expect(asciiFbxEntry?.format).toBe('fbx');
    expect(asciiFbxEntry?.rawBounds).toEqual([1, 2, 0.2]);
    expect(asciiFbxEntry?.hasAnimation).toBe(true);
    expect(asciiFbxEntry?.animations).toEqual(['WindWave']);

    const binFbxEntry = entries.find((e) => e.key === 'custom_pack.crystal_orb');
    expect(binFbxEntry).toBeDefined();
    expect(binFbxEntry?.format).toBe('fbx');
    expect(binFbxEntry?.rawBounds).toEqual([2, 3, 2]);
    expect(binFbxEntry?.rawMinY).toBe(0.5);
    expect(binFbxEntry?.hasAnimation).toBe(true);
    expect(binFbxEntry?.animations).toEqual(['Spin']);

    // Verify vtt-3d:// handler serves OBJ, MTL, FBX, and PNG with expected Content-Types
    const handler = create3dAssetHandler(dir);
    for (const [name, mime] of [
      ['stone_pillar.obj', 'text/plain'],
      ['stone_pillar.mtl', 'text/plain'],
      ['stone.png', 'image/png'],
      ['crystal_orb.fbx', 'application/octet-stream'],
    ] as const) {
      const response = await handler(new Request(`vtt-3d://models/custom_pack/${name}`));
      expect(response.status).toBe(200);
      expect(response.headers.get('Content-Type')).toContain(mime);
      await response.arrayBuffer();
    }
  });

  it('streams large files in chunks with the original bytes and headers, and supports cancellation', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vtt-3d-stream-'));
    dirs.push(dir);
    const bytes = randomBytes(256 * 1024 + 13);
    writeFileSync(join(dir, 'model.glb'), bytes);
    const handler = create3dAssetHandler(dir);
    const url = 'vtt-3d://models/model.glb';

    const response = await handler(new Request(url));
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('model/gltf-binary');
    expect(response.headers.get('Content-Length')).toBe(String(bytes.length));
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=3600');
    if (!response.body) throw new Error('expected a stream');
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      const value: unknown = chunk.value;
      if (!(value instanceof Uint8Array)) throw new Error('expected a binary chunk');
      chunks.push(value);
    }
    expect(chunks.length).toBeGreaterThan(1);
    expect(Buffer.concat(chunks)).toEqual(bytes);

    const canceled = await handler(new Request(url));
    await canceled.body?.cancel();
    const next = await handler(new Request(url));
    expect(Buffer.from(await next.arrayBuffer())).toEqual(bytes);
  });

  it('rejects oversized files, directories and invalid paths, and serves empty files', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vtt-3d-limits-'));
    dirs.push(dir);
    const large = join(dir, 'large.glb');
    writeFileSync(large, '');
    truncateSync(large, MAX_3D_ASSET_BYTES + 1);
    writeFileSync(join(dir, 'empty.obj'), '');
    mkdirSync(join(dir, 'folder.glb'));
    const handler = create3dAssetHandler(dir);

    expect((await handler(new Request('vtt-3d://models/large.glb'))).status).toBe(413);
    expect((await handler(new Request('vtt-3d://models/folder.glb'))).status).toBe(404);
    expect((await handler(new Request('vtt-3d://models/%ZZ.glb'))).status).toBe(400);
    expect((await handler(new Request('vtt-3d://models/%00.glb'))).status).toBe(400);
    const empty = await handler(new Request('vtt-3d://models/empty.obj'));
    expect(empty.status).toBe(200);
    expect(empty.headers.get('Content-Length')).toBe('0');
    expect((await empty.arrayBuffer()).byteLength).toBe(0);
  });

  it('rejects symlinked directories that escape the asset root', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vtt-3d-root-'));
    const outside = mkdtempSync(join(tmpdir(), 'vtt-3d-outside-'));
    dirs.push(dir, outside);
    writeFileSync(join(outside, 'secret.glb'), 'not an asset');
    symlinkSync(outside, join(dir, 'linked'), 'junction');
    const handler = create3dAssetHandler(dir);
    expect((await handler(new Request('vtt-3d://models/linked/secret.glb'))).status).toBe(403);
  });
});
