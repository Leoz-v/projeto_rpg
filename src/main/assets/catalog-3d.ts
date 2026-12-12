import { createHash } from 'node:crypto';
import { closeSync, fstatSync, lstatSync, openSync, readdirSync, readFileSync, readSync } from 'node:fs';
import { open, realpath, stat, type FileHandle } from 'node:fs/promises';
import { basename, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { inflateSync } from 'node:zlib';
import type { Asset3dCatalogStatus } from '../../shared/ipc';

/**
 * Protocolo `vtt-3d://` para servir os modelos 3D (GLB, FBX e OBJ) embutidos no app (`resources/3d-assets/`)
 * e o catálogo gerado a partir dos metadados dos modelos + arquivos `.model.json`.
 * Funciona de forma idêntica em desenvolvimento e no build empacotado.
 */

export const VTT_3D_SCHEME = 'vtt-3d';
// Limite por arquivo servido (modelos e texturas), independente do cache de assets da mesa.
export const MAX_3D_ASSET_BYTES = 512 * 1024 * 1024;

export type Model3dFormat = 'glb' | 'fbx' | 'obj';
type AssetCategory = 'architecture' | 'nature' | 'prop' | 'creature' | 'fx';
type PlacementRole = 'ground' | 'wall_decor' | 'elevated';

const SUPPORTED_MODEL_FORMATS: Record<string, Model3dFormat> = {
  '.glb': 'glb',
  '.fbx': 'fbx',
  '.obj': 'obj',
};

const CONTENT_TYPES_BY_EXT: Record<string, string> = {
  '.glb': 'model/gltf-binary',
  '.fbx': 'application/octet-stream',
  '.obj': 'text/plain; charset=utf-8',
  '.mtl': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
};

export interface Catalog3dEntry {
  key: string;
  pack: string;
  name: string;
  glbUrl: string;
  format: Model3dFormat;
  unitsPerTile: number;
  nominalWidthTiles: number;
  nominalLengthTiles: number;
  fitFootprint: boolean;
  anchor: string;
  assetKind: string;
  category: AssetCategory;
  placementRole: PlacementRole;
  rawBounds?: [number, number, number];
  rawMinY?: number;
  hasAnimation: boolean;
  animations?: string[];
}

interface ParsedCatalogMeta {
  widthTiles: number;
  lengthTiles: number;
  displayName?: string;
}

interface ModelHeaderInfo {
  bounds: [number, number, number];
  minY: number;
  animations: string[];
}

const ARCH_PACKS = new Set([
  'alderwatch',
  'barleyfold',
  'blackbeck',
  'borough',
  'dunmere',
  'dunmere_lower_ward',
  'greyvein',
  'reedbank',
]);

interface CatalogFileSet {
  models: { path: string; format: Model3dFormat }[];
  catalogs: string[];
}

function discover3dFiles(rootDir: string): CatalogFileSet {
  const files: CatalogFileSet = { models: [], catalogs: [] };
  const stack = [rootDir];
  for (let directory = stack.pop(); directory !== undefined; directory = stack.pop()) {
    try {
      for (const item of readdirSync(directory, { withFileTypes: true })) {
        const path = join(directory, item.name);
        if (item.isDirectory()) stack.push(path);
        if (!item.isFile()) continue;
        const name = item.name.toLowerCase();
        if (name === 'catalog.json') files.catalogs.push(path);
        const format = SUPPORTED_MODEL_FORMATS[extname(name)];
        if (format) files.models.push({ path, format });
      }
    } catch {
      // Pastas removidas ou inacessíveis não bloqueiam as restantes.
    }
  }
  return files;
}

const MAX_METADATA_BYTES = 32 * 1024 * 1024;

function readMetadataJson(path: string): unknown {
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.size > MAX_METADATA_BYTES) return undefined;
  return JSON.parse(readFileSync(path, 'utf8')) as unknown;
}

function loadCatalogFootprints(catalogs: readonly string[]): Map<string, ParsedCatalogMeta> {
  const index = new Map<string, ParsedCatalogMeta>();
  for (const full of catalogs) {
    try {
      const parsed = readMetadataJson(full) as { assets?: Record<string, unknown>[] } | null | undefined;
      for (const a of parsed?.assets ?? []) {
        const key = typeof a['key'] === 'string' ? a['key'] : '';
        if (!key) continue;
        const w =
          typeof a['width'] === 'number' && a['width'] > 0
            ? a['width']
            : typeof a['widthTiles'] === 'number' && a['widthTiles'] > 0
              ? a['widthTiles']
              : 0;
        const l =
          typeof a['length'] === 'number' && a['length'] > 0
            ? a['length']
            : typeof a['lengthTiles'] === 'number' && a['lengthTiles'] > 0
              ? a['lengthTiles']
              : 0;
        if (w > 0 || l > 0) {
          const displayName = typeof a['name'] === 'string' ? a['name'] : undefined;
          index.set(key, {
            widthTiles: w > 0 ? w : 1,
            lengthTiles: l > 0 ? l : 1,
            ...(displayName !== undefined ? { displayName } : {}),
          });
        }
      }
    } catch {
      // Ignora catalog.json malformado.
    }
  }
  return index;
}

/** Lê apenas o cabeçalho JSON de um arquivo GLB para extrair bounds, minY e animações. */
function readGlbInfo(filePath: string): ModelHeaderInfo | null {
  let fd: number | undefined;
  try {
    fd = openSync(filePath, 'r');
    const header = Buffer.alloc(20);
    const readHead = readSync(fd, header, 0, 20, 0);
    if (readHead < 20 || header.readUInt32LE(0) !== 0x46546c67) return null;
    const jsonLen = header.readUInt32LE(12);
    if (jsonLen > MAX_METADATA_BYTES || jsonLen > fstatSync(fd).size - 20) return null;
    const jsonBuf = Buffer.alloc(jsonLen);
    if (readSync(fd, jsonBuf, 0, jsonLen, 20) !== jsonLen) return null;

    const gltf = JSON.parse(jsonBuf.toString('utf8')) as {
      meshes?: { primitives?: { attributes?: { POSITION?: number } }[] }[];
      accessors?: { min?: number[]; max?: number[] }[];
      nodes?: { mesh?: number; scale?: [number, number, number]; children?: number[] }[];
      animations?: { name?: string }[];
    };

    const accessors = gltf.accessors ?? [];
    const meshes = gltf.meshes ?? [];
    const nodes = gltf.nodes ?? [];
    const animations = (gltf.animations ?? []).map((a, idx) => (a.name && a.name.length > 0 ? a.name : `anim_${idx}`));

    const meshBounds: ([number, number, number, number, number, number] | null)[] = meshes.map((mesh) => {
      let minX = Infinity;
      let minY = Infinity;
      let minZ = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      let maxZ = -Infinity;
      for (const prim of mesh.primitives ?? []) {
        const posIdx = prim.attributes?.POSITION;
        if (posIdx === undefined) continue;
        const acc = accessors[posIdx];
        if (!acc?.min || !acc.max || acc.min.length < 3 || acc.max.length < 3) continue;
        const [ax0, ay0, az0] = acc.min;
        const [ax1, ay1, az1] = acc.max;
        if (ax0 === undefined || ay0 === undefined || az0 === undefined || ax1 === undefined || ay1 === undefined || az1 === undefined) continue;
        minX = Math.min(minX, ax0);
        minY = Math.min(minY, ay0);
        minZ = Math.min(minZ, az0);
        maxX = Math.max(maxX, ax1);
        maxY = Math.max(maxY, ay1);
        maxZ = Math.max(maxZ, az1);
      }
      return Number.isFinite(minX) ? [minX, minY, minZ, maxX, maxY, maxZ] : null;
    });

    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;

    const visitNode = (nodeIdx: number, sx: number, sy: number, sz: number): void => {
      const node = nodes[nodeIdx];
      if (!node) return;
      const nsx = sx * (node.scale ? Math.abs(node.scale[0]) : 1);
      const nsy = sy * (node.scale ? Math.abs(node.scale[1]) : 1);
      const nsz = sz * (node.scale ? Math.abs(node.scale[2]) : 1);
      if (node.mesh !== undefined) {
        const b = meshBounds[node.mesh];
        if (b) {
          minX = Math.min(minX, b[0] * nsx);
          minY = Math.min(minY, b[1] * nsy);
          minZ = Math.min(minZ, b[2] * nsz);
          maxX = Math.max(maxX, b[3] * nsx);
          maxY = Math.max(maxY, b[4] * nsy);
          maxZ = Math.max(maxZ, b[5] * nsz);
        }
      }
      for (const child of node.children ?? []) {
        visitNode(child, nsx, nsy, nsz);
      }
    };

    if (nodes.length > 0) {
      const childSet = new Set<number>();
      for (const n of nodes) {
        for (const c of n.children ?? []) childSet.add(c);
      }
      for (let i = 0; i < nodes.length; i++) {
        if (!childSet.has(i)) visitNode(i, 1, 1, 1);
      }
    } else {
      for (const b of meshBounds) {
        if (!b) continue;
        minX = Math.min(minX, b[0]);
        minY = Math.min(minY, b[1]);
        minZ = Math.min(minZ, b[2]);
        maxX = Math.max(maxX, b[3]);
        maxY = Math.max(maxY, b[4]);
        maxZ = Math.max(maxZ, b[5]);
      }
    }

    if (!Number.isFinite(minX)) return null;
    return {
      bounds: [Number((maxX - minX).toFixed(3)), Number((maxY - minY).toFixed(3)), Number((maxZ - minZ).toFixed(3))],
      minY: Number(minY.toFixed(3)),
      animations,
    };
  } catch {
    return null;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** Lê os vértices (`v x y z`) de um arquivo OBJ para extrair bounds e minY. */
function readObjInfo(filePath: string): ModelHeaderInfo | null {
  try {
    const text = readFileSync(filePath, 'utf8');
    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;

    const lines = text.split(/\r?\n/);
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (line.length < 7 || line.charCodeAt(0) !== 118 /* 'v' */) continue;
      const second = line.charCodeAt(1);
      if (second !== 32 /* ' ' */ && second !== 9 /* '\t' */) continue;
      const parts = line.split(/\s+/);
      if (parts.length < 4) continue;
      const x = Number(parts[1]);
      const y = Number(parts[2]);
      const z = Number(parts[3]);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (z < minZ) minZ = z;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      if (z > maxZ) maxZ = z;
    }

    if (!Number.isFinite(minX)) return null;
    return {
      bounds: [Number((maxX - minX).toFixed(3)), Number((maxY - minY).toFixed(3)), Number((maxZ - minZ).toFixed(3))],
      minY: Number(minY.toFixed(3)),
      animations: [],
    };
  } catch {
    return null;
  }
}

const FBX_BINARY_MAGIC = 'Kaydara FBX Binary  \0';

function cleanFbxObjectName(raw: string): string {
  const nullIdx = raw.indexOf('\0');
  const head = nullIdx >= 0 ? raw.slice(0, nullIdx) : raw;
  const sepIdx = head.indexOf('::');
  return (sepIdx >= 0 ? head.slice(sepIdx + 2) : head).trim();
}

function readFbxBinaryInfo(buf: Buffer): ModelHeaderInfo | null {
  if (buf.length < 27) return null;
  const version = buf.readUInt32LE(23);
  const is64 = version >= 7500;
  const nullRecordSize = is64 ? 25 : 13;

  let unitScaleFactor = 1;
  let upAxis = 1;
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  const animations: string[] = [];

  const readOffset = (pos: number): number => {
    if (is64) {
      return Number(buf.readBigUInt64LE(pos));
    }
    return buf.readUInt32LE(pos);
  };

  const readProperty = (pos: number): { type: string; value: unknown; next: number } | null => {
    if (pos >= buf.length) return null;
    const typeCode = buf[pos];
    if (typeCode === undefined) return null;
    const type = String.fromCharCode(typeCode);
    let cursor = pos + 1;
    switch (type) {
      case 'Y':
        return { type, value: buf.readInt16LE(cursor), next: cursor + 2 };
      case 'C':
        return { type, value: (buf[cursor] ?? 0) !== 0, next: cursor + 1 };
      case 'I':
        return { type, value: buf.readInt32LE(cursor), next: cursor + 4 };
      case 'F':
        return { type, value: buf.readFloatLE(cursor), next: cursor + 4 };
      case 'D':
        return { type, value: buf.readDoubleLE(cursor), next: cursor + 8 };
      case 'L':
        return { type, value: Number(buf.readBigInt64LE(cursor)), next: cursor + 8 };
      case 'S':
      case 'R': {
        const len = buf.readUInt32LE(cursor);
        cursor += 4;
        const slice = buf.subarray(cursor, cursor + len);
        return {
          type,
          value: type === 'S' ? slice.toString('utf8') : slice,
          next: cursor + len,
        };
      }
      case 'f':
      case 'd':
      case 'l':
      case 'i':
      case 'b': {
        const arrayLen = buf.readUInt32LE(cursor);
        const encoding = buf.readUInt32LE(cursor + 4);
        const compressedLen = buf.readUInt32LE(cursor + 8);
        cursor += 12;
        const rawSlice = buf.subarray(cursor, cursor + compressedLen);
        return {
          type,
          value: { arrayLen, encoding, rawSlice, type },
          next: cursor + compressedLen,
        };
      }
      default:
        return null;
    }
  };

  const expandVertexArray = (prop: { arrayLen: number; encoding: number; rawSlice: Buffer; type: string }): Float64Array | Float32Array | null => {
    if (prop.type !== 'd' && prop.type !== 'f') return null;
    const elemSize = prop.type === 'd' ? 8 : 4;
    const bytes = prop.arrayLen * elemSize;
    if (bytes === 0 || bytes > MAX_3D_ASSET_BYTES) return null;
    const data = prop.encoding === 1 ? inflateSync(prop.rawSlice, { maxOutputLength: bytes }) : prop.rawSlice;
    if (data.byteLength < bytes) return null;
    const ab = data.buffer.slice(data.byteOffset, data.byteOffset + prop.arrayLen * elemSize);
    return prop.type === 'd' ? new Float64Array(ab) : new Float32Array(ab);
  };

  const scanVertices = (arr: Float64Array | Float32Array): void => {
    for (let i = 0; i + 2 < arr.length; i += 3) {
      const x = arr[i];
      const y = arr[i + 1];
      const z = arr[i + 2];
      if (x === undefined || y === undefined || z === undefined) continue;
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (z < minZ) minZ = z;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      if (z > maxZ) maxZ = z;
    }
  };

  const walk = (start: number, limit: number, parentName: string): void => {
    let pos = start;
    while (pos + nullRecordSize <= limit) {
      const endOffset = readOffset(pos);
      const numProps = readOffset(pos + (is64 ? 8 : 4));
      const propListLen = readOffset(pos + (is64 ? 16 : 8));
      const nameLen = buf[pos + (is64 ? 24 : 12)] ?? 0;
      if (endOffset === 0 && numProps === 0 && propListLen === 0 && nameLen === 0) break;
      if (endOffset <= pos || endOffset > buf.length) break;

      const nameStart = pos + nullRecordSize;
      const name = buf.subarray(nameStart, nameStart + nameLen).toString('utf8');
      const propsStart = nameStart + nameLen;
      const childrenStart = propsStart + propListLen;

      if (name === 'P' && parentName === 'Properties70' && numProps >= 5) {
        const p0 = readProperty(propsStart);
        if (p0 && typeof p0.value === 'string' && (p0.value === 'UnitScaleFactor' || p0.value === 'UpAxis')) {
          let cur = p0.next;
          let lastNum: number | null = null;
          for (let i = 1; i < numProps; i++) {
            const p = readProperty(cur);
            if (!p) break;
            if (typeof p.value === 'number') lastNum = p.value;
            cur = p.next;
          }
          if (p0.value === 'UnitScaleFactor' && lastNum !== null && lastNum > 0) {
            unitScaleFactor = lastNum;
          } else if (p0.value === 'UpAxis' && lastNum !== null) {
            upAxis = Math.round(lastNum);
          }
        }
      } else if (name === 'Vertices' && parentName === 'Geometry' && numProps >= 1) {
        const p0 = readProperty(propsStart);
        if (p0 && typeof p0.value === 'object' && p0.value !== null && 'rawSlice' in p0.value) {
          const arr = expandVertexArray(p0.value as { arrayLen: number; encoding: number; rawSlice: Buffer; type: string });
          if (arr) scanVertices(arr);
        }
      } else if (name === 'AnimationStack' && parentName === 'Objects' && numProps >= 2) {
        const p0 = readProperty(propsStart);
        const p1 = p0 ? readProperty(p0.next) : null;
        if (p1 && typeof p1.value === 'string') {
          const clean = cleanFbxObjectName(p1.value);
          animations.push(clean.length > 0 ? clean : `anim_${animations.length}`);
        }
      }

      if (childrenStart < endOffset && (name === 'GlobalSettings' || name === 'Properties70' || name === 'Objects' || name === 'Geometry')) {
        walk(childrenStart, endOffset, name);
      }

      pos = endOffset;
    }
  };

  walk(27, buf.length, '');

  if (!Number.isFinite(minX)) {
    return animations.length > 0 ? { bounds: [1, 1, 1], minY: 0, animations } : null;
  }

  const unitScale = unitScaleFactor * 0.01;
  if (upAxis === 2) {
    // Z-up -> Y-up (-90 deg around X): (x, y, z) -> (x, z, -y)
    const rMinX = minX * unitScale;
    const rMaxX = maxX * unitScale;
    const rMinY = minZ * unitScale;
    const rMaxY = maxZ * unitScale;
    const rMinZ = -maxY * unitScale;
    const rMaxZ = -minY * unitScale;
    return {
      bounds: [Number((rMaxX - rMinX).toFixed(3)), Number((rMaxY - rMinY).toFixed(3)), Number((rMaxZ - rMinZ).toFixed(3))],
      minY: Number(rMinY.toFixed(3)),
      animations,
    };
  }

  return {
    bounds: [
      Number(((maxX - minX) * unitScale).toFixed(3)),
      Number(((maxY - minY) * unitScale).toFixed(3)),
      Number(((maxZ - minZ) * unitScale).toFixed(3)),
    ],
    minY: Number((minY * unitScale).toFixed(3)),
    animations,
  };
}

function readFbxAsciiInfo(text: string): ModelHeaderInfo | null {
  let unitScaleFactor = 1;
  let upAxis = 1;
  const unitMatch = /P:\s*"UnitScaleFactor"\s*,[^,\n]*,[^,\n]*,[^,\n]*,\s*([-+0-9.eE]+)/.exec(text);
  if (unitMatch) {
    const v = Number(unitMatch[1]);
    if (Number.isFinite(v) && v > 0) unitScaleFactor = v;
  }
  const upMatch = /P:\s*"UpAxis"\s*,[^,\n]*,[^,\n]*,[^,\n]*,\s*([-+0-9]+)/.exec(text);
  if (upMatch) {
    const v = Number(upMatch[1]);
    if (Number.isFinite(v)) upAxis = Math.round(v);
  }

  const animations: string[] = [];
  const animRegex = /AnimationStack:\s*\d+\s*,\s*"([^"]*)"/g;
  let animMatch = animRegex.exec(text);
  while (animMatch !== null) {
    const clean = cleanFbxObjectName(animMatch[1] ?? '');
    animations.push(clean.length > 0 ? clean : `anim_${animations.length}`);
    animMatch = animRegex.exec(text);
  }

  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;

  const vertRegex = /Vertices:\s*\*\d+\s*\{\s*a:\s*([^}]+)\}/g;
  let vertMatch = vertRegex.exec(text);
  while (vertMatch !== null) {
    const nums = (vertMatch[1] ?? '').split(',');
    for (let i = 0; i + 2 < nums.length; i += 3) {
      const x = Number(nums[i]);
      const y = Number(nums[i + 1]);
      const z = Number(nums[i + 2]);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (z < minZ) minZ = z;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      if (z > maxZ) maxZ = z;
    }
    vertMatch = vertRegex.exec(text);
  }

  if (!Number.isFinite(minX)) {
    return animations.length > 0 ? { bounds: [1, 1, 1], minY: 0, animations } : null;
  }

  const unitScale = unitScaleFactor * 0.01;
  if (upAxis === 2) {
    const rMinX = minX * unitScale;
    const rMaxX = maxX * unitScale;
    const rMinY = minZ * unitScale;
    const rMaxY = maxZ * unitScale;
    const rMinZ = -maxY * unitScale;
    const rMaxZ = -minY * unitScale;
    return {
      bounds: [Number((rMaxX - rMinX).toFixed(3)), Number((rMaxY - rMinY).toFixed(3)), Number((rMaxZ - rMinZ).toFixed(3))],
      minY: Number(rMinY.toFixed(3)),
      animations,
    };
  }

  return {
    bounds: [
      Number(((maxX - minX) * unitScale).toFixed(3)),
      Number(((maxY - minY) * unitScale).toFixed(3)),
      Number(((maxZ - minZ) * unitScale).toFixed(3)),
    ],
    minY: Number((minY * unitScale).toFixed(3)),
    animations,
  };
}

/** Lê metadados (bounds, minY e animações) de um arquivo FBX binário ou ASCII. */
function readFbxInfo(filePath: string): ModelHeaderInfo | null {
  try {
    const buf = readFileSync(filePath);
    if (buf.length >= FBX_BINARY_MAGIC.length && buf.subarray(0, FBX_BINARY_MAGIC.length).toString('latin1') === FBX_BINARY_MAGIC) {
      return readFbxBinaryInfo(buf);
    }
    return readFbxAsciiInfo(buf.toString('utf8'));
  } catch {
    return null;
  }
}

function readModelInfo(filePath: string, format: Model3dFormat): ModelHeaderInfo | null {
  switch (format) {
    case 'glb':
      return readGlbInfo(filePath);
    case 'obj':
      return readObjInfo(filePath);
    case 'fbx':
      return readFbxInfo(filePath);
  }
}

function inferPlacementRole(stemAndName: string, anchor: string, minY: number | undefined): PlacementRole {
  const lower = stemAndName.toLowerCase();
  if (/wall_torch|wall_cresset|castle_banner|sun_pennon|forktower_pennon|fish_trade_sign|bracketed_canopy|sheared_wall_pipe|socketed_wall_pipe|shutter|wall_lantern|wall_banner/.test(lower)) {
    return 'wall_decor';
  }
  if (anchor === 'AUTHORED' && typeof minY === 'number' && minY > 0.25) {
    return 'elevated';
  }
  return 'ground';
}

function inferCategory(pack: string, name: string, assetKind: string): AssetCategory {
  const lowerPack = pack.toLowerCase();
  const lowerName = name.toLowerCase();
  const lowerKind = assetKind.toLowerCase();

  if (lowerPack === 'nature') return 'nature';
  if (lowerPack === 'characters' || lowerPack === 'creatures') return 'creature';
  if (lowerPack === 'spells' || lowerPack === 'common_fx' || lowerPack === 'ambient' || lowerPack === 'field_fury') {
    return 'fx';
  }
  if (/wall|roof|entrance|door|window|column|beam/.test(lowerKind)) return 'architecture';
  if (/tree|rock|shrub|stump|ground_detail/.test(lowerKind)) return 'nature';

  if (
    /wall|roof|floor|door|window|stair|ramp|pillar|column|arch|gable|parapet|foundation|gate|bridge|fence|dock|pier|beam|post|chimney|hearth|passage|tunnel|timber|plank|vault|tower|drum|buttress|canopy|bressummer|battlement|chamber|sump|pocket|drain|grille|corner|return|bay|crown|ridge|hatch|house|building|cottage|hall|shed|keep|fort|ruin/.test(
      lowerName,
    )
  ) {
    return 'architecture';
  }
  if (
    /tree|pine|oak|birch|willow|bush|shrub|rock|boulder|stump|log|fern|reed|grass|flower|hedge|cliff|stone|evergreen|cactus|vine|root|fungi|mushroom|ice_chunk|rockslide|snow|stalagmite|outcrop|flowstone|calcite/.test(
      lowerName,
    )
  ) {
    return 'nature';
  }
  if (
    ARCH_PACKS.has(lowerPack) &&
    !/barrel|crate|jug|stool|chair|table|bench|basket|sack|sheaf|lantern|torch|brazier|bed|cabbage|cart|well|stall|chest|trough|scarecrow|hopper|hayrick|wheat|shoots|tub|sign|box|pennon|banner|pennant|windlass|sail/.test(
      lowerName,
    )
  ) {
    return 'architecture';
  }
  return 'prop';
}

function parseDimHintFromName(stem: string): [number, number] | null {
  const m = /(?:^|[_-])(\d+)x(\d+)(?:$|[_-])/.exec(stem.toLowerCase());
  if (!m) return null;
  const w = Number(m[1]);
  const l = Number(m[2]);
  if (w >= 1 && w <= 16 && l >= 1 && l <= 16) return [w, l];
  return null;
}

export interface Scan3dAssetsOptions {
  urlPrefix?: string;
  defaultPackName?: string;
}

function encodeRelPath(relPath: string): string {
  return relPath
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

export function folderIdFor(resolvedDir: string): string {
  return createHash('sha256').update(resolvedDir.toLowerCase()).digest('hex').slice(0, 12);
}

export function scan3dAssets(rootDir: string, options?: Scan3dAssetsOptions): Catalog3dEntry[] {
  return index3dFiles(rootDir, discover3dFiles(rootDir), options ?? {}, readModelInfo);
}

function index3dFiles(
  rootDir: string,
  files: CatalogFileSet,
  options: Scan3dAssetsOptions,
  loadModel: (path: string, format: Model3dFormat) => ModelHeaderInfo | null,
): Catalog3dEntry[] {
  const urlPrefix = options.urlPrefix ?? `${VTT_3D_SCHEME}://models/`;
  const defaultPackName = options.defaultPackName ?? 'general';
  const footprintIndex = loadCatalogFootprints(files.catalogs);
  const entries: Catalog3dEntry[] = [];
  const seenKeys = new Set<string>();

  for (const { path: fullPath, format } of files.models) {
    const ext = extname(fullPath);
    const relFromAssets = relative(rootDir, fullPath).replace(/\\/g, '/');
    const parts = relFromAssets.split('/');
    const packName = parts.length > 1 && parts[0] ? parts[0] : defaultPackName;
    const baseNoExt = fullPath.slice(0, -ext.length);
    const sidecarPath = `${baseNoExt}.model.json`;
    let meta: Record<string, unknown> = {};
    try {
      const value = readMetadataJson(sidecarPath);
      if (typeof value === 'object' && value !== null && !Array.isArray(value)) meta = value as Record<string, unknown>;
    } catch {
      // O modelo continua no catálogo mesmo sem metadados laterais.
    }

    const stem = basename(fullPath).slice(0, -ext.length);
    const relKey = relFromAssets.slice(0, -ext.length).replace(/\//g, '.');
    let key = typeof meta['key'] === 'string' && meta['key'].length > 0 ? meta['key'] : relKey;
    if (seenKeys.has(key)) {
      key = `${key}.${format}`;
    }
    seenKeys.add(key);
    const unitsPerTile = typeof meta['unitsPerTile'] === 'number' && meta['unitsPerTile'] > 0 ? meta['unitsPerTile'] : 1;
    const anchor = typeof meta['anchor'] === 'string' ? meta['anchor'].toUpperCase() : 'BOUNDS_MIN';
    const assetKind = typeof meta['assetKind'] === 'string' ? meta['assetKind'].toUpperCase() : 'AUTO';
    const fitFootprint = Boolean(meta['fitFootprint']);

    const catMeta = footprintIndex.get(key) ?? footprintIndex.get(relKey);
    const modelInfo = loadModel(fullPath, format);
    const rawBounds = modelInfo?.bounds;
    const rawMinY = modelInfo?.minY;
    const animations = modelInfo?.animations ?? [];

    let widthTiles = 1;
    let lengthTiles = 1;
    if (catMeta) {
      widthTiles = catMeta.widthTiles;
      lengthTiles = catMeta.lengthTiles;
    } else if (
      typeof meta['nominalWidthTiles'] === 'number' &&
      meta['nominalWidthTiles'] > 0 &&
      typeof meta['nominalLengthTiles'] === 'number' &&
      meta['nominalLengthTiles'] > 0
    ) {
      widthTiles = meta['nominalWidthTiles'];
      lengthTiles = meta['nominalLengthTiles'];
    } else {
      const hint = parseDimHintFromName(stem);
      if (hint) {
        widthTiles = hint[0];
        lengthTiles = hint[1];
      } else if (anchor === 'AUTHORED' && rawBounds) {
        const tilesX = rawBounds[0] / unitsPerTile;
        const tilesZ = rawBounds[2] / unitsPerTile;
        widthTiles = tilesX > 1.35 ? Math.round(tilesX) : 1;
        lengthTiles = tilesZ > 1.35 ? Math.round(tilesZ) : 1;
      }
    }

    const displayName =
      typeof meta['displayName'] === 'string' && meta['displayName'].trim().length > 0
        ? meta['displayName'].trim()
        : (catMeta?.displayName ?? stem.replace(/[_-]+/g, ' '));

    entries.push({
      key,
      pack: packName,
      name: displayName,
      glbUrl: `${urlPrefix}${encodeRelPath(relFromAssets)}`,
      format,
      unitsPerTile,
      nominalWidthTiles: widthTiles,
      nominalLengthTiles: lengthTiles,
      fitFootprint,
      anchor,
      assetKind,
      category: inferCategory(packName, `${stem} ${displayName}`, assetKind),
      placementRole: inferPlacementRole(`${stem} ${displayName}`, anchor, rawMinY),
      ...(rawBounds !== undefined ? { rawBounds } : {}),
      ...(rawMinY !== undefined ? { rawMinY } : {}),
      hasAnimation: animations.length > 0,
      ...(animations.length > 0 ? { animations } : {}),
    });
  }

  entries.sort((a, b) => a.pack.localeCompare(b.pack) || a.name.localeCompare(b.name));
  return entries;
}

export interface Catalog3dScanRequest {
  root: string;
  custom: [id: string, directory: string][];
}

export interface Catalog3dSnapshot {
  json: string;
  entries: Catalog3dEntry[];
}

export type Catalog3dProgress = Extract<Asset3dCatalogStatus, { phase: 'indexing' }>;
export type Catalog3dScanner = (request: Catalog3dScanRequest, report: (progress: Catalog3dProgress) => void) => Promise<Catalog3dSnapshot>;

/** Uma instância por worker: reaproveita os cabeçalhos dos modelos que não mudaram. */
export function create3dCatalogIndexer() {
  let cache = new Map<string, { fingerprint: string; info: ModelHeaderInfo | null }>();
  return (request: Catalog3dScanRequest, report: (progress: Catalog3dProgress) => void): Catalog3dSnapshot => {
    const folders = [[null, request.root] as const, ...request.custom]
      .map(([id, directory]) => ({ id, directory, files: discover3dFiles(directory) }));
    const total = folders.reduce((sum, folder) => sum + folder.files.models.length, 0);
    let processed = 0;
    let reused = 0;
    let reportedAt = 0;
    const nextCache = new Map<string, { fingerprint: string; info: ModelHeaderInfo | null }>();
    const progress = () => {
      reportedAt = Date.now();
      report({ phase: 'indexing', processed, total, reused });
    };
    const loadModel = (path: string, format: Model3dFormat): ModelHeaderInfo | null => {
      try {
        const stat = lstatSync(path);
        if (!stat.isFile() || stat.size > MAX_3D_ASSET_BYTES) return null;
        const fingerprint = `${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`;
        const cached = cache.get(path);
        if (cached?.fingerprint === fingerprint) {
          reused++;
          nextCache.set(path, cached);
          return cached.info;
        }
        const info = readModelInfo(path, format);
        nextCache.set(path, { fingerprint, info });
        return info;
      } catch {
        return null;
      } finally {
        processed++;
        if (processed === total || Date.now() - reportedAt >= 100) progress();
      }
    };
    progress();
    const entries: Catalog3dEntry[] = [];
    const keys = new Set<string>();
    for (const { id, directory, files } of folders) {
      const options = id === null ? {} : {
        urlPrefix: `${VTT_3D_SCHEME}://custom/${id}/`,
        defaultPackName: basename(directory) || 'custom',
      };
      for (const entry of index3dFiles(directory, files, options, loadModel)) {
        let key = entry.key;
        if (id !== null && keys.has(key)) key = `${id}.${key}`;
        keys.add(key);
        entries.push(key === entry.key ? entry : { ...entry, key });
      }
    }
    entries.sort((a, b) => a.pack.localeCompare(b.pack) || a.name.localeCompare(b.name));
    cache = nextCache;
    return { entries, json: JSON.stringify({ root: request.root, roots: folders.map(folder => folder.directory), count: entries.length, assets: entries }) };
  };
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Cache-Control': 'public, max-age=3600',
};

const CATALOG_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Cache-Control': 'no-cache',
};

export interface Catalog3dController {
  handler: (request: Request) => Promise<Response>;
  getEntry: (key: string) => Catalog3dEntry | undefined;
  invalidate: () => void;
  ready: () => Promise<void>;
  status: () => Asset3dCatalogStatus;
}

function isWithinRoot(root: string, target: string): boolean {
  const rel = relative(root, target);
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

function decodeAssetPath(path: string): string | undefined {
  try {
    const decoded = decodeURIComponent(path);
    return decoded.includes('\0') ? undefined : decoded;
  } catch {
    return undefined;
  }
}

async function serveFileFromRoot(rootResolved: string, relPath: string): Promise<Response> {
  const target = resolve(rootResolved, relPath);
  if (!isWithinRoot(rootResolved, target)) {
    return new Response('Forbidden', { status: 403 });
  }

  let file: FileHandle | undefined;
  try {
    // Verifica também o caminho real para não servir arquivos fora da pasta por symlinks.
    const realRoot = await realpath(rootResolved);
    const realTarget = await realpath(target);
    if (!isWithinRoot(realRoot, realTarget)) return new Response('Forbidden', { status: 403 });
    if (!(await stat(realTarget)).isFile()) return new Response('Not found', { status: 404 });

    file = await open(realTarget, 'r');
    const info = await file.stat();
    if (!info.isFile()) return new Response('Not found', { status: 404 });
    if (info.size > MAX_3D_ASSET_BYTES) {
      return new Response('File too large', { status: 413, headers: CORS_HEADERS });
    }

    const ext = extname(target).toLowerCase();
    const contentType = CONTENT_TYPES_BY_EXT[ext] ?? 'application/octet-stream';
    const headers = { 'Content-Type': contentType, 'Content-Length': String(info.size), ...CORS_HEADERS };
    if (info.size === 0) return new Response(null, { status: 200, headers });

    // O stream assume o descritor, fecha no fim/erro/cancelamento e respeita a pressão do consumidor.
    // Limita a leitura ao tamanho verificado, mesmo que o arquivo cresça durante a transferência.
    const stream = file.createReadStream({ autoClose: true, end: info.size - 1, highWaterMark: 64 * 1024 });
    file = undefined;
    try {
      const body = Readable.toWeb(stream, { strategy: { highWaterMark: 1 } });
      return new Response(body, { status: 200, headers });
    } catch (error) {
      stream.destroy();
      throw error;
    }
  } catch (error) {
    const errorCode = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
    if (errorCode === 'ENOENT' || errorCode === 'ENOTDIR') return new Response('Not found', { status: 404 });
    if (errorCode === 'EACCES' || errorCode === 'EPERM' || errorCode === 'ELOOP') {
      return new Response('Forbidden', { status: 403 });
    }
    return new Response('Unable to read file', { status: 500 });
  } finally {
    // Nos retornos antecipados, o descritor ainda pertence a esta função.
    await file?.close().catch(() => undefined);
  }
}

/**
 * Responde às URLs `vtt-3d://catalog.json`, `vtt-3d://models/<pack>/<arquivo>`
 * e `vtt-3d://custom/<folderId>/<arquivo>` para pastas adicionadas pelo usuário.
 */
export function create3dAssetController(
  rootDir: string,
  scan: Catalog3dScanner,
  getExtraDirs?: () => readonly string[],
  onStatus?: (value: Asset3dCatalogStatus) => void,
): Catalog3dController {
  const rootResolved = resolve(rootDir);
  let revision = 0;
  let current: { revision: number; byKey: Map<string, Catalog3dEntry>; json: string } | undefined;
  let pending: Promise<void> | undefined;
  let status: Asset3dCatalogStatus = { phase: 'idle' };
  const report = (value: Asset3dCatalogStatus): void => {
    status = value;
    onStatus?.(value);
  };

  const resolveExtraDirs = (): Map<string, string> => {
    const map = new Map<string, string>();
    const seen = new Set<string>([rootResolved.toLowerCase()]);
    for (const raw of getExtraDirs?.() ?? []) {
      const resolved = resolve(raw);
      const lower = resolved.toLowerCase();
      if (seen.has(lower)) continue;
      seen.add(lower);
      map.set(folderIdFor(resolved), resolved);
    }
    return map;
  };

  const scanLatest = async (): Promise<void> => {
    while (current?.revision !== revision) {
      const scanning = revision;
      report({ phase: 'discovering' });
      try {
        const snapshot = await scan({ root: rootResolved, custom: [...resolveExtraDirs()] }, value => {
          if (scanning === revision) report(value);
        });
        if (scanning !== revision) continue;
        current = { revision: scanning, json: snapshot.json, byKey: new Map(snapshot.entries.map(entry => [entry.key, entry])) };
        report({ phase: 'idle' });
      } catch (err) {
        if (scanning !== revision) continue;
        report({ phase: 'failed' });
        throw err;
      }
    }
  };

  const ready = async (): Promise<void> => {
    while (current?.revision !== revision) {
      pending ??= scanLatest().finally(() => { pending = undefined; });
      await pending;
    }
  };

  const handler = async (request: Request): Promise<Response> => {
    if (request.method !== 'GET') return new Response(null, { status: 405 });
    let parsed: URL;
    try {
      parsed = new URL(request.url);
    } catch {
      return new Response(null, { status: 400 });
    }
    if (parsed.protocol !== `${VTT_3D_SCHEME}:`) return new Response(null, { status: 400 });

    if (parsed.hostname === 'catalog.json' && (parsed.pathname === '' || parsed.pathname === '/')) {
      try {
        await ready();
        if (current) return new Response(current.json, {
          status: 200,
          headers: { 'Content-Type': 'application/json; charset=utf-8', ...CATALOG_HEADERS },
        });
      } catch {
        // O último índice permanece intacto; a tela pode tentar novamente.
      }
      return new Response('Catalog unavailable', { status: 503, headers: CATALOG_HEADERS });
    }

    if (parsed.hostname === 'models') {
      const rel = decodeAssetPath(parsed.pathname.replace(/^\/+/, ''));
      if (rel === undefined) return new Response('Bad request', { status: 400 });
      return serveFileFromRoot(rootResolved, rel);
    }

    if (parsed.hostname === 'custom') {
      const trimmed = parsed.pathname.replace(/^\/+/, '');
      const slashIdx = trimmed.indexOf('/');
      if (slashIdx <= 0) return new Response('Not found', { status: 404 });
      const folderId = trimmed.slice(0, slashIdx);
      const rel = decodeAssetPath(trimmed.slice(slashIdx + 1));
      if (rel === undefined) return new Response('Bad request', { status: 400 });
      const extraDir = resolveExtraDirs().get(folderId);
      if (!extraDir) return new Response('Not found', { status: 404 });
      return serveFileFromRoot(extraDir, rel);
    }

    return new Response('Not found', { status: 404 });
  };

  return {
    handler,
    getEntry: (key) => current?.byKey.get(key),
    invalidate: () => { revision++; },
    ready,
    status: () => status,
  };
}
