/**
 * Autodesk FBX (Binary v7100–7700+ & ASCII) loader for `@pixi/3d`, producing a full
 * `Scene3DSource` with parity to `@pixi/3d`'s built-in `loadGlb` loader.
 *
 * Supports:
 *  - Binary FBX (32-bit offsets for v<7500, 64-bit offsets for v>=7500) with zlib decompression
 *    via native Web Streams `DecompressionStream('deflate')`
 *  - ASCII FBX
 *  - GlobalSettings coordinate system (`UnitScaleFactor` cm->m and Z-up -> Y-up conversion)
 *  - Mesh geometry (`Vertices`, `PolygonVertexIndex`, n-gon fan triangulation, `LayerElementNormal`
 *    with automatic flat normal fallback, `LayerElementUV` with V flip, `LayerElementColor`,
 *    `LayerElementMaterial` multi-primitive splitting, `GeometricTranslation/Rotation/Scaling`)
 *  - PBR & Phong/Lambert materials + embedded (`Video.Content`) and external textures
 *  - Full node hierarchy (`Lcl Translation`, `PreRotation`, `Lcl Rotation`, `PostRotation`,
 *    `RotationOrder`, `Lcl Scaling`)
 *  - Skeletal skinning (`Skin` + `Cluster` -> `JOINTS_0`/`WEIGHTS_0` + `Scene3DSkin`)
 *  - Morph targets / blendshapes (`BlendShape` + `BlendShapeChannel` + `Shape`)
 *  - Embedded animations (`AnimationStack` -> `@pixi/3d` `Animation` with `Vector3Track`,
 *    `QuaternionTrack`, and morph `Track`)
 */

import {
  Animation,
  Box,
  Geometry3D,
  Material3D,
  Matrix4,
  Quaternion,
  QuaternionTrack,
  Scene3DSource,
  Track,
  Vector3,
  Vector3Track,
  type Material3DOptions,
  type Scene3DDescriptor,
  type Scene3DNode,
  type Scene3DSkin,
} from '@pixi/3d';
import {
  ExtensionType,
  checkDataUrl,
  checkExtension,
  type Loader,
  type LoaderParser,
  type Texture,
} from 'pixi.js';

export type FbxProperty =
  | number
  | boolean
  | string
  | Uint8Array
  | Int32Array
  | Float32Array
  | Float64Array
  | number[];

export interface FbxNode {
  readonly name: string;
  readonly properties: FbxProperty[];
  readonly children: FbxNode[];
}

const FBX_BINARY_MAGIC = 'Kaydara FBX Binary  \0';
const FBX_TICKS_PER_SECOND = 46186158000;
const DEG_TO_RAD = Math.PI / 180;

const textDecoder = new TextDecoder('utf-8');

/** Inflates a zlib (RFC 1950) compressed byte slice using the Web Streams API. */
async function inflateZlib(compressed: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate');
  const writer = ds.writable.getWriter();
  const copy = new Uint8Array(compressed.byteLength);
  copy.set(compressed);
  const writePromise = writer.write(copy).then(() => writer.close());
  const readPromise = new Response(ds.readable).arrayBuffer();
  const [, ab] = await Promise.all([writePromise, readPromise]);
  return new Uint8Array(ab);
}

/** Parses a Binary FBX (v7100–7700+) buffer into a tree of `FbxNode`s. */
export async function parseFbxBinary(buffer: ArrayBuffer): Promise<FbxNode[]> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  if (bytes.byteLength < 27) {
    throw new Error('Invalid FBX binary: file too short');
  }
  const version = view.getUint32(23, true);
  const is64 = version >= 7500;
  const nullRecordSize = is64 ? 25 : 13;

  const readOffset = (pos: number): number => {
    if (is64) {
      return Number(view.getBigUint64(pos, true));
    }
    return view.getUint32(pos, true);
  };

  const readProperty = async (pos: number): Promise<{ value: FbxProperty; next: number }> => {
    const type = String.fromCharCode(bytes[pos]!);
    let cursor = pos + 1;
    switch (type) {
      case 'Y':
        return { value: view.getInt16(cursor, true), next: cursor + 2 };
      case 'C':
        return { value: bytes[cursor]! !== 0, next: cursor + 1 };
      case 'I':
        return { value: view.getInt32(cursor, true), next: cursor + 4 };
      case 'F':
        return { value: view.getFloat32(cursor, true), next: cursor + 4 };
      case 'D':
        return { value: view.getFloat64(cursor, true), next: cursor + 8 };
      case 'L':
        return { value: Number(view.getBigInt64(cursor, true)), next: cursor + 8 };
      case 'S':
      case 'R': {
        const len = view.getUint32(cursor, true);
        cursor += 4;
        const slice = bytes.subarray(cursor, cursor + len);
        return {
          value: type === 'S' ? textDecoder.decode(slice) : new Uint8Array(slice),
          next: cursor + len,
        };
      }
      case 'f':
      case 'd':
      case 'l':
      case 'i':
      case 'b': {
        const arrayLen = view.getUint32(cursor, true);
        const encoding = view.getUint32(cursor + 4, true);
        const compressedLen = view.getUint32(cursor + 8, true);
        cursor += 12;
        const rawSlice = bytes.subarray(cursor, cursor + compressedLen);
        const data = encoding === 1 ? await inflateZlib(rawSlice) : rawSlice;
        const ab = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
        let value: FbxProperty;
        if (type === 'f') {
          value = new Float32Array(ab, 0, Math.min(arrayLen, Math.floor(ab.byteLength / 4)));
        } else if (type === 'd') {
          value = new Float64Array(ab, 0, Math.min(arrayLen, Math.floor(ab.byteLength / 8)));
        } else if (type === 'i') {
          value = new Int32Array(ab, 0, Math.min(arrayLen, Math.floor(ab.byteLength / 4)));
        } else if (type === 'b') {
          value = new Uint8Array(ab, 0, Math.min(arrayLen, ab.byteLength));
        } else {
          const dv = new DataView(ab);
          const count = Math.min(arrayLen, Math.floor(ab.byteLength / 8));
          const nums: number[] = new Array<number>(count);
          for (let k = 0; k < count; k++) {
            nums[k] = Number(dv.getBigInt64(k * 8, true));
          }
          value = nums;
        }
        return { value, next: cursor + compressedLen };
      }
      default:
        throw new Error(`Unknown FBX property type "${type}" at offset ${pos}`);
    }
  };

  const readNodes = async (start: number, limit: number): Promise<FbxNode[]> => {
    const out: FbxNode[] = [];
    let pos = start;
    while (pos + nullRecordSize <= limit) {
      const endOffset = readOffset(pos);
      const numProps = readOffset(pos + (is64 ? 8 : 4));
      const propListLen = readOffset(pos + (is64 ? 16 : 8));
      const nameLen = bytes[pos + (is64 ? 24 : 12)]!;
      if (endOffset === 0 && numProps === 0 && propListLen === 0 && nameLen === 0) break;
      if (endOffset <= pos || endOffset > bytes.byteLength) break;

      const nameStart = pos + nullRecordSize;
      const name = textDecoder.decode(bytes.subarray(nameStart, nameStart + nameLen));
      let propCursor = nameStart + nameLen;
      const propsEnd = propCursor + propListLen;

      const properties: FbxProperty[] = [];
      for (let i = 0; i < numProps && propCursor < propsEnd; i++) {
        const prop = await readProperty(propCursor);
        properties.push(prop.value);
        propCursor = prop.next;
      }

      const children = propsEnd < endOffset ? await readNodes(propsEnd, endOffset) : [];
      out.push({ name, properties, children });
      pos = endOffset;
    }
    return out;
  };

  return readNodes(27, bytes.byteLength);
}

/** Parses an ASCII FBX text document into the same `FbxNode` tree as Binary FBX. */
export function parseFbxAscii(text: string): FbxNode[] {
  const root: FbxNode[] = [];
  const stack: FbxNode[] = [];
  const lines = text.split(/\r?\n/);

  let inArrayNode: { target: FbxNode; values: number[] } | null = null;

  const parseValueToken = (tok: string): FbxProperty => {
    const t = tok.trim();
    if (t.startsWith('"') && t.endsWith('"') && t.length >= 2) {
      return t.slice(1, -1);
    }
    if (t === 'T' || t === 'true') return true;
    if (t === 'F' || t === 'false') return false;
    const num = Number(t);
    if (t.length > 0 && Number.isFinite(num)) return num;
    return t;
  };

  const splitTopLevelCommas = (raw: string): string[] => {
    const result: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i]!;
      if (ch === '"') {
        inQuotes = !inQuotes;
        current += ch;
      } else if (ch === ',' && !inQuotes) {
        result.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    if (current.trim().length > 0) result.push(current.trim());
    return result;
  };

  for (const rawLine of lines) {
    // Strip ';' comments outside quotes
    let clean = '';
    let inQ = false;
    for (let i = 0; i < rawLine.length; i++) {
      const ch = rawLine[i]!;
      if (ch === '"') inQ = !inQ;
      if (ch === ';' && !inQ) break;
      clean += ch;
    }
    const line = clean.trim();
    if (!line) continue;

    if (inArrayNode) {
      const closeIdx = line.indexOf('}');
      const dataPart = (closeIdx >= 0 ? line.slice(0, closeIdx) : line).replace(/^a:\s*/, '');
      if (dataPart.trim().length > 0) {
        for (const piece of dataPart.split(',')) {
          const n = Number(piece.trim());
          if (Number.isFinite(n)) inArrayNode.values.push(n);
        }
      }
      if (closeIdx >= 0) {
        inArrayNode.target.properties.push(inArrayNode.values);
        inArrayNode = null;
      }
      continue;
    }

    if (line === '}') {
      stack.pop();
      continue;
    }

    const colonIdx = line.indexOf(':');
    if (colonIdx < 0) continue;
    const name = line.slice(0, colonIdx).trim();
    let rest = line.slice(colonIdx + 1).trim();

    // Handle inline array block: `Vertices: *24 { a: 1,2,3... }` or multi-line `*24 {`
    const arrayStartMatch = /^\*(\d+)\s*\{(.*)$/.exec(rest);
    if (arrayStartMatch) {
      const node: FbxNode = { name, properties: [], children: [] };
      const parent = stack[stack.length - 1];
      if (parent) parent.children.push(node);
      else root.push(node);

      const trailing = arrayStartMatch[2] ?? '';
      const closeIdx = trailing.indexOf('}');
      const values: number[] = [];
      const dataPart = (closeIdx >= 0 ? trailing.slice(0, closeIdx) : trailing).replace(/^\s*a:\s*/, '');
      if (dataPart.trim().length > 0) {
        for (const piece of dataPart.split(',')) {
          const n = Number(piece.trim());
          if (Number.isFinite(n)) values.push(n);
        }
      }
      if (closeIdx >= 0) {
        node.properties.push(values);
      } else {
        inArrayNode = { target: node, values };
      }
      continue;
    }

    let opensBlock = false;
    let closesBlock = false;
    if (rest.endsWith('{')) {
      opensBlock = true;
      rest = rest.slice(0, -1).trim();
    } else if (rest.endsWith('{}')) {
      rest = rest.slice(0, -2).trim();
    } else if (rest.endsWith('}')) {
      closesBlock = true;
      rest = rest.slice(0, -1).trim();
    }

    const properties = rest.length > 0 ? splitTopLevelCommas(rest).map(parseValueToken) : [];
    const node: FbxNode = { name, properties, children: [] };
    const parent = stack[stack.length - 1];
    if (parent) parent.children.push(node);
    else root.push(node);

    if (opensBlock) {
      stack.push(node);
    }
    if (closesBlock) {
      stack.pop();
    }
  }

  return root;
}

/** Auto-detects Binary vs ASCII FBX and parses into `FbxNode[]`. */
export async function parseFbxBuffer(buffer: ArrayBuffer): Promise<FbxNode[]> {
  const bytes = new Uint8Array(buffer);
  if (bytes.byteLength >= FBX_BINARY_MAGIC.length) {
    let isBinary = true;
    for (let i = 0; i < FBX_BINARY_MAGIC.length; i++) {
      if (bytes[i] !== FBX_BINARY_MAGIC.charCodeAt(i)) {
        isBinary = false;
        break;
      }
    }
    if (isBinary) {
      return parseFbxBinary(buffer);
    }
  }
  return parseFbxAscii(textDecoder.decode(bytes));
}

function findChild(node: FbxNode, name: string): FbxNode | undefined {
  return node.children.find((c) => c.name === name);
}

function asNumberArray(prop: FbxProperty | undefined): ArrayLike<number> | null {
  if (!prop) return null;
  if (
    prop instanceof Float64Array ||
    prop instanceof Float32Array ||
    prop instanceof Int32Array ||
    prop instanceof Uint8Array ||
    Array.isArray(prop)
  ) {
    return prop;
  }
  return null;
}

function cleanFbxName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const nullIdx = raw.indexOf('\0');
  const head = nullIdx >= 0 ? raw.slice(0, nullIdx) : raw;
  const sepIdx = head.indexOf('::');
  return (sepIdx >= 0 ? head.slice(sepIdx + 2) : head).trim();
}

function extractProperties70(node: FbxNode): Map<string, FbxProperty[]> {
  const map = new Map<string, FbxProperty[]>();
  const p70 = findChild(node, 'Properties70') ?? findChild(node, 'Properties60');
  if (!p70) return map;
  for (const child of p70.children) {
    if (child.name !== 'P' && child.name !== 'Property') continue;
    const key = child.properties[0];
    if (typeof key !== 'string') continue;
    // Standard Properties70 layout: [name, type, type2, flags, ...values]
    const values = child.name === 'P' ? child.properties.slice(4) : child.properties.slice(3);
    map.set(key, values);
  }
  return map;
}

function propNumber(props: Map<string, FbxProperty[]>, key: string, fallback: number): number {
  const vals = props.get(key);
  if (!vals || vals.length === 0) return fallback;
  const v = vals[0];
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function propVec3(
  props: Map<string, FbxProperty[]>,
  key: string,
  fallback: readonly [number, number, number]
): [number, number, number] {
  const vals = props.get(key);
  if (!vals || vals.length < 3) return [fallback[0], fallback[1], fallback[2]];
  const x = typeof vals[0] === 'number' && Number.isFinite(vals[0]) ? vals[0] : fallback[0];
  const y = typeof vals[1] === 'number' && Number.isFinite(vals[1]) ? vals[1] : fallback[1];
  const z = typeof vals[2] === 'number' && Number.isFinite(vals[2]) ? vals[2] : fallback[2];
  return [x, y, z];
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function rgbFloatsToHex(rgb: readonly [number, number, number]): number {
  const r = Math.round(clamp01(rgb[0]) * 255);
  const g = Math.round(clamp01(rgb[1]) * 255);
  const b = Math.round(clamp01(rgb[2]) * 255);
  return (r << 16) | (g << 8) | b;
}

function axisAngleQuat(ax: number, ay: number, az: number, rad: number): Quaternion {
  const half = rad * 0.5;
  const s = Math.sin(half);
  return new Quaternion(ax * s, ay * s, az * s, Math.cos(half));
}

/**
 * Converts FBX Euler angles (in degrees) to a quaternion following FBX's RotationOrder enum:
 * 0 = XYZ, 1 = XZY, 2 = YZX, 3 = YXZ, 4 = ZXY, 5 = ZYX.
 */
function fbxEulerToQuaternion(rxDeg: number, ryDeg: number, rzDeg: number, order = 0): Quaternion {
  const qx = axisAngleQuat(1, 0, 0, rxDeg * DEG_TO_RAD);
  const qy = axisAngleQuat(0, 1, 0, ryDeg * DEG_TO_RAD);
  const qz = axisAngleQuat(0, 0, 1, rzDeg * DEG_TO_RAD);

  const out = new Quaternion();
  switch (order) {
    case 1: // XZY: R = Ry * Rz * Rx
      out.copyFrom(qy).multiply(qz).multiply(qx);
      break;
    case 2: // YZX: R = Rx * Rz * Ry
      out.copyFrom(qx).multiply(qz).multiply(qy);
      break;
    case 3: // YXZ: R = Rz * Rx * Ry
      out.copyFrom(qz).multiply(qx).multiply(qy);
      break;
    case 4: // ZXY: R = Ry * Rx * Rz
      out.copyFrom(qy).multiply(qx).multiply(qz);
      break;
    case 5: // ZYX: R = Rx * Ry * Rz
      out.copyFrom(qx).multiply(qy).multiply(qz);
      break;
    case 0: // XYZ: R = Rz * Ry * Rx
    default:
      out.copyFrom(qz).multiply(qy).multiply(qx);
      break;
  }
  return out.normalize();
}

function composeFbxRotation(
  preRot: readonly [number, number, number],
  lclRot: readonly [number, number, number],
  postRot: readonly [number, number, number],
  order: number
): Quaternion {
  const qPre = fbxEulerToQuaternion(preRot[0], preRot[1], preRot[2], 0);
  const qLcl = fbxEulerToQuaternion(lclRot[0], lclRot[1], lclRot[2], order);
  const qPost = fbxEulerToQuaternion(postRot[0], postRot[1], postRot[2], 0);
  // FBX spec: R = Rpre * Rlcl * inverse(Rpost) (inverse of unit quaternion = conjugate)
  qPost.set(-qPost.x, -qPost.y, -qPost.z, qPost.w);
  return qPre.multiply(qLcl).multiply(qPost).normalize();
}

function sniffImageMime(bytes: Uint8Array): string {
  if (bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'image/png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  if (bytes.length >= 3 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
    return 'image/gif';
  }
  if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
    return 'image/bmp';
  }
  return 'image/png';
}

interface FbxConnection {
  readonly type: 'OO' | 'OP';
  readonly childId: number;
  readonly parentId: number;
  readonly property?: string;
}

interface FbxLayerInfo {
  readonly mapping: string;
  readonly reference: string;
  readonly data: ArrayLike<number>;
  readonly indices: ArrayLike<number> | null;
}

function readLayerElement(geomNode: FbxNode, elementName: string, dataChildName: string, indexChildName: string): FbxLayerInfo | null {
  const el = findChild(geomNode, elementName);
  if (!el) return null;
  const mappingNode = findChild(el, 'MappingInformationType');
  const refNode = findChild(el, 'ReferenceInformationType');
  const dataNode = findChild(el, dataChildName);
  if (!dataNode) return null;
  const data = asNumberArray(dataNode.properties[0]);
  if (!data || data.length === 0) return null;
  const idxNode = findChild(el, indexChildName);
  const indices = idxNode ? asNumberArray(idxNode.properties[0]) : null;
  return {
    mapping: typeof mappingNode?.properties[0] === 'string' ? mappingNode.properties[0] : 'ByPolygonVertex',
    reference: typeof refNode?.properties[0] === 'string' ? refNode.properties[0] : 'Direct',
    data,
    indices,
  };
}

function sampleLayerIndex(
  layer: FbxLayerInfo,
  controlPointIdx: number,
  polygonVertexIdx: number,
  polygonIdx: number
): number {
  let elemIdx: number;
  if (layer.mapping === 'ByControlPoint' || layer.mapping === 'ByVertice') {
    elemIdx = controlPointIdx;
  } else if (layer.mapping === 'ByPolygonVertex') {
    elemIdx = polygonVertexIdx;
  } else if (layer.mapping === 'ByPolygon') {
    elemIdx = polygonIdx;
  } else {
    elemIdx = 0; // AllSame
  }

  if (layer.reference === 'IndexToDirect' || layer.reference === 'Index') {
    if (layer.indices && elemIdx < layer.indices.length) {
      return layer.indices[elemIdx]!;
    }
  }
  return elemIdx;
}

interface SkinInfluenceData {
  readonly jointIndices: Uint16Array; // 4 per control point
  readonly jointWeights: Float32Array; // 4 per control point
}

interface MorphShapeDelta {
  readonly name: string;
  readonly channelId: number;
  readonly defaultWeight: number;
  readonly posDeltasByControlPoint: Map<number, [number, number, number]>;
  readonly normDeltasByControlPoint: Map<number, [number, number, number]>;
}

interface BuiltFbxMesh {
  readonly geometries: Geometry3D[];
  readonly materialSlots: number[];
  readonly hasVertexColors: boolean;
  readonly morphChannelIds: number[];
  readonly morphDefaultWeights: number[];
}

function buildFbxMesh(
  geomNode: FbxNode,
  geoMatrix: Matrix4 | null,
  skinInfluences: SkinInfluenceData | null,
  morphShapes: readonly MorphShapeDelta[]
): BuiltFbxMesh | null {
  const vertsNode = findChild(geomNode, 'Vertices');
  const polyNode = findChild(geomNode, 'PolygonVertexIndex');
  const rawVerts = asNumberArray(vertsNode?.properties[0]);
  const rawPolys = asNumberArray(polyNode?.properties[0]);
  if (!rawVerts || !rawPolys || rawVerts.length < 9 || rawPolys.length < 3) return null;

  const normalLayer = readLayerElement(geomNode, 'LayerElementNormal', 'Normals', 'NormalsIndex');
  const uvLayer = readLayerElement(geomNode, 'LayerElementUV', 'UV', 'UVIndex');
  const colorLayer = readLayerElement(geomNode, 'LayerElementColor', 'Colors', 'ColorIndex');
  const matLayer = readLayerElement(geomNode, 'LayerElementMaterial', 'Materials', 'Materials');

  // Pre-transform control points if a Geometric* transform exists on the Model node
  const cpCount = Math.floor(rawVerts.length / 3);
  const cpPositions = new Float32Array(cpCount * 3);
  const tmpVec = new Vector3();
  for (let i = 0; i < cpCount; i++) {
    const x = rawVerts[i * 3]!;
    const y = rawVerts[i * 3 + 1]!;
    const z = rawVerts[i * 3 + 2]!;
    if (geoMatrix) {
      tmpVec.set(x, y, z).applyMatrix4(geoMatrix);
      cpPositions[i * 3] = tmpVec.x;
      cpPositions[i * 3 + 1] = tmpVec.y;
      cpPositions[i * 3 + 2] = tmpVec.z;
    } else {
      cpPositions[i * 3] = x;
      cpPositions[i * 3 + 1] = y;
      cpPositions[i * 3 + 2] = z;
    }
  }

  interface PrimBucket {
    readonly slot: number;
    readonly positions: number[];
    readonly normals: number[];
    readonly uvs: number[];
    readonly colors: number[];
    readonly joints: number[];
    readonly weights: number[];
    readonly indices: number[];
    readonly controlPoints: number[];
    hasUvs: boolean;
    hasColors: boolean;
    minX: number;
    minY: number;
    minZ: number;
    maxX: number;
    maxY: number;
    maxZ: number;
  }

  const buckets = new Map<number, PrimBucket>();
  const getBucket = (slot: number): PrimBucket => {
    let b = buckets.get(slot);
    if (!b) {
      b = {
        slot,
        positions: [],
        normals: [],
        uvs: [],
        colors: [],
        joints: [],
        weights: [],
        indices: [],
        controlPoints: [],
        hasUvs: false,
        hasColors: false,
        minX: Infinity,
        minY: Infinity,
        minZ: Infinity,
        maxX: -Infinity,
        maxY: -Infinity,
        maxZ: -Infinity,
      };
      buckets.set(slot, b);
    }
    return b;
  };

  let polyIdx = 0;
  let polyVerts: { cp: number; pvIdx: number }[] = [];

  for (let pvIdx = 0; pvIdx < rawPolys.length; pvIdx++) {
    const rawIdx = rawPolys[pvIdx]!;
    const isEnd = rawIdx < 0;
    const cp = isEnd ? ~rawIdx : rawIdx;
    if (cp >= 0 && cp < cpCount) {
      polyVerts.push({ cp, pvIdx });
    }

    if (isEnd) {
      if (polyVerts.length >= 3) {
        let matSlot = 0;
        if (matLayer) {
          const mIdx = matLayer.mapping === 'ByPolygon' ? polyIdx : 0;
          const rawSlot = matLayer.data[mIdx];
          if (rawSlot !== undefined && rawSlot >= 0) matSlot = rawSlot;
        }
        const bucket = getBucket(matSlot);
        const v0 = polyVerts[0]!;

        for (let i = 1; i + 1 < polyVerts.length; i++) {
          const v1 = polyVerts[i]!;
          const v2 = polyVerts[i + 1]!;
          const tri = [v0, v1, v2] as const;

          // Compute flat fallback normal
          const x0 = cpPositions[v0.cp * 3]!;
          const y0 = cpPositions[v0.cp * 3 + 1]!;
          const z0 = cpPositions[v0.cp * 3 + 2]!;
          const e1x = cpPositions[v1.cp * 3]! - x0;
          const e1y = cpPositions[v1.cp * 3 + 1]! - y0;
          const e1z = cpPositions[v1.cp * 3 + 2]! - z0;
          const e2x = cpPositions[v2.cp * 3]! - x0;
          const e2y = cpPositions[v2.cp * 3 + 1]! - y0;
          const e2z = cpPositions[v2.cp * 3 + 2]! - z0;
          let fnx = e1y * e2z - e1z * e2y;
          let fny = e1z * e2x - e1x * e2z;
          let fnz = e1x * e2y - e1y * e2x;
          const flen = Math.hypot(fnx, fny, fnz);
          if (flen > 1e-8) {
            fnx /= flen;
            fny /= flen;
            fnz /= flen;
          } else {
            fnx = 0;
            fny = 1;
            fnz = 0;
          }

          for (const corner of tri) {
            const outIdx = bucket.positions.length / 3;
            const px = cpPositions[corner.cp * 3]!;
            const py = cpPositions[corner.cp * 3 + 1]!;
            const pz = cpPositions[corner.cp * 3 + 2]!;
            bucket.positions.push(px, py, pz);
            bucket.controlPoints.push(corner.cp);

            if (px < bucket.minX) bucket.minX = px;
            if (py < bucket.minY) bucket.minY = py;
            if (pz < bucket.minZ) bucket.minZ = pz;
            if (px > bucket.maxX) bucket.maxX = px;
            if (py > bucket.maxY) bucket.maxY = py;
            if (pz > bucket.maxZ) bucket.maxZ = pz;

            if (normalLayer) {
              const ni = sampleLayerIndex(normalLayer, corner.cp, corner.pvIdx, polyIdx);
              const nx = normalLayer.data[ni * 3] ?? fnx;
              const ny = normalLayer.data[ni * 3 + 1] ?? fny;
              const nz = normalLayer.data[ni * 3 + 2] ?? fnz;
              const nlen = Math.hypot(nx, ny, nz) || 1;
              bucket.normals.push(nx / nlen, ny / nlen, nz / nlen);
            } else {
              bucket.normals.push(fnx, fny, fnz);
            }

            if (uvLayer) {
              const ui = sampleLayerIndex(uvLayer, corner.cp, corner.pvIdx, polyIdx);
              const u = uvLayer.data[ui * 2] ?? 0;
              const v = uvLayer.data[ui * 2 + 1] ?? 0;
              bucket.hasUvs = true;
              // Flip V from FBX bottom-left origin to WebGL/glTF top-left origin
              bucket.uvs.push(u, 1 - v);
            } else {
              bucket.uvs.push(0, 0);
            }

            if (colorLayer) {
              const ci = sampleLayerIndex(colorLayer, corner.cp, corner.pvIdx, polyIdx);
              const r = colorLayer.data[ci * 4] ?? 1;
              const g = colorLayer.data[ci * 4 + 1] ?? 1;
              const b = colorLayer.data[ci * 4 + 2] ?? 1;
              const a = colorLayer.data[ci * 4 + 3] ?? 1;
              bucket.hasColors = true;
              bucket.colors.push(clamp01(r), clamp01(g), clamp01(b), clamp01(a));
            } else {
              bucket.colors.push(1, 1, 1, 1);
            }

            if (skinInfluences) {
              const base = corner.cp * 4;
              bucket.joints.push(
                skinInfluences.jointIndices[base]!,
                skinInfluences.jointIndices[base + 1]!,
                skinInfluences.jointIndices[base + 2]!,
                skinInfluences.jointIndices[base + 3]!
              );
              bucket.weights.push(
                skinInfluences.jointWeights[base]!,
                skinInfluences.jointWeights[base + 1]!,
                skinInfluences.jointWeights[base + 2]!,
                skinInfluences.jointWeights[base + 3]!
              );
            }

            bucket.indices.push(outIdx);
          }
        }
      }
      polyIdx++;
      polyVerts = [];
    }
  }

  const sortedBuckets = Array.from(buckets.values()).sort((a, b) => a.slot - b.slot);
  if (sortedBuckets.length === 0) return null;

  const geometries: Geometry3D[] = [];
  const materialSlots: number[] = [];
  let hasVertexColors = false;

  for (const b of sortedBuckets) {
    if (b.indices.length === 0 || !Number.isFinite(b.minX)) continue;
    const vertCount = b.positions.length / 3;
    const indices = vertCount > 65535 ? new Uint32Array(b.indices) : new Uint16Array(b.indices);
    if (b.hasColors) hasVertexColors = true;

    const morphTargets =
      morphShapes.length > 0
        ? morphShapes.map((shape) => {
            const posDeltas = new Float32Array(vertCount * 3);
            let hasNorm = false;
            const normDeltas = new Float32Array(vertCount * 3);
            for (let vi = 0; vi < vertCount; vi++) {
              const cp = b.controlPoints[vi]!;
              const dp = shape.posDeltasByControlPoint.get(cp);
              if (dp) {
                posDeltas[vi * 3] = dp[0];
                posDeltas[vi * 3 + 1] = dp[1];
                posDeltas[vi * 3 + 2] = dp[2];
              }
              const dn = shape.normDeltasByControlPoint.get(cp);
              if (dn) {
                hasNorm = true;
                normDeltas[vi * 3] = dn[0];
                normDeltas[vi * 3 + 1] = dn[1];
                normDeltas[vi * 3 + 2] = dn[2];
              }
            }
            return hasNorm ? { positions: posDeltas, normals: normDeltas } : { positions: posDeltas };
          })
        : undefined;

    const geo = new Geometry3D({
      positions: new Float32Array(b.positions),
      normals: new Float32Array(b.normals),
      ...(b.hasUvs ? { uvs: new Float32Array(b.uvs) } : {}),
      ...(b.hasColors ? { colors: new Float32Array(b.colors) } : {}),
      ...(skinInfluences
        ? {
            joints: new Uint16Array(b.joints),
            weights: new Float32Array(b.weights),
          }
        : {}),
      ...(morphTargets ? { morphTargets } : {}),
      indices,
      bounds3D: new Box(
        new Vector3(b.minX, b.minY, b.minZ),
        new Vector3(b.maxX, b.maxY, b.maxZ)
      ),
      topology: 'triangle-list',
    });
    geometries.push(geo);
    materialSlots.push(b.slot);
  }

  if (geometries.length === 0) return null;

  return {
    geometries,
    materialSlots,
    hasVertexColors,
    morphChannelIds: morphShapes.map((s) => s.channelId),
    morphDefaultWeights: morphShapes.map((s) => s.defaultWeight),
  };
}

function sampleCurveAt(times: readonly number[], values: readonly number[], t: number, fallback: number): number {
  const n = times.length;
  if (n === 0) return fallback;
  if (n === 1 || t <= times[0]!) return values[0]!;
  if (t >= times[n - 1]!) return values[n - 1]!;
  let lo = 0;
  let hi = n - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid]! <= t) lo = mid;
    else hi = mid;
  }
  const t0 = times[lo]!;
  const t1 = times[hi]!;
  const span = t1 - t0;
  const alpha = span > 1e-9 ? (t - t0) / span : 0;
  return values[lo]! + (values[hi]! - values[lo]!) * alpha;
}

function mergeSortedTimes(lists: readonly (readonly number[])[]): number[] {
  const all: number[] = [];
  for (const list of lists) {
    for (const t of list) all.push(t);
  }
  all.sort((a, b) => a - b);
  const unique: number[] = [];
  for (const t of all) {
    if (unique.length === 0 || t - unique[unique.length - 1]! > 1e-6) {
      unique.push(t);
    }
  }
  return unique;
}

/**
 * Builds a `@pixi/3d` `Scene3DSource` from a parsed FBX node tree and optional loaded textures.
 */
export function buildFbxSceneSource(
  rootNodes: readonly FbxNode[],
  loadedTexturesById: ReadonlyMap<number, Texture> = new Map()
): Scene3DSource {
  // 1. Read GlobalSettings (UnitScaleFactor & UpAxis)
  let unitScaleFactor = 1;
  let upAxis = 1;
  const globalSettings = rootNodes.find((n) => n.name === 'GlobalSettings');
  if (globalSettings) {
    const gsProps = extractProperties70(globalSettings);
    const usf = propNumber(gsProps, 'UnitScaleFactor', 1);
    if (usf > 0) unitScaleFactor = usf;
    upAxis = Math.round(propNumber(gsProps, 'UpAxis', 1));
  }
  const unitScale = unitScaleFactor * 0.01;

  // 2. Index Objects by numeric ID
  const objectsNode = rootNodes.find((n) => n.name === 'Objects');
  const objectsById = new Map<number, FbxNode>();
  const models: FbxNode[] = [];
  const materials: FbxNode[] = [];
  const animStacks: FbxNode[] = [];

  if (objectsNode) {
    for (const child of objectsNode.children) {
      const id = child.properties[0];
      if (typeof id !== 'number') continue;
      objectsById.set(id, child);
      if (child.name === 'Model') models.push(child);
      else if (child.name === 'Material') materials.push(child);
      else if (child.name === 'AnimationStack') animStacks.push(child);
    }
  }

  // 3. Parse Connections (child -> parent, parent -> children)
  const connectionsNode = rootNodes.find((n) => n.name === 'Connections');
  const childrenByParent = new Map<number, FbxConnection[]>();
  const parentsByChild = new Map<number, FbxConnection[]>();

  if (connectionsNode) {
    for (const c of connectionsNode.children) {
      if (c.name !== 'C' && c.name !== 'Connect') continue;
      const type = c.properties[0];
      const childId = c.properties[1];
      const parentId = c.properties[2];
      const property = typeof c.properties[3] === 'string' ? c.properties[3] : undefined;
      if ((type !== 'OO' && type !== 'OP') || typeof childId !== 'number' || typeof parentId !== 'number') {
        continue;
      }
      const conn: FbxConnection = {
        type,
        childId,
        parentId,
        ...(property !== undefined ? { property } : {}),
      };
      let list = childrenByParent.get(parentId);
      if (!list) {
        list = [];
        childrenByParent.set(parentId, list);
      }
      list.push(conn);

      let pList = parentsByChild.get(childId);
      if (!pList) {
        pList = [];
        parentsByChild.set(childId, pList);
      }
      pList.push(conn);
    }
  }

  // 4. Create Scene3DDescriptor with a root coordinate-system wrapper node (node 0)
  const sceneNodes: Scene3DNode[] = [];
  const rootChildren: number[] = [];

  const rootRot = upAxis === 2 ? axisAngleQuat(1, 0, 0, -Math.PI / 2) : new Quaternion(0, 0, 0, 1);
  sceneNodes.push({
    label: 'fbx_root',
    children: rootChildren,
    position: new Float32Array([0, 0, 0]),
    rotation: new Float32Array([rootRot.x, rootRot.y, rootRot.z, rootRot.w]),
    scale: new Float32Array([unitScale, unitScale, unitScale]),
  });

  const descriptor: Scene3DDescriptor = {
    scenes: [{ name: 'Scene', children: [0] }],
    defaultScene: 0,
    nodes: sceneNodes,
    skins: [],
  };

  const source = new Scene3DSource(descriptor);

  for (const [texId, tex] of loadedTexturesById) {
    source.textures.push(tex);
    const texNode = objectsById.get(texId);
    const name = cleanFbxName(texNode?.properties[1]);
    if (name) source.texture[name] = tex;
  }

  // 5. Build Materials
  const materialIdxByFbxId = new Map<number, number>();
  for (const matNode of materials) {
    const matId = matNode.properties[0] as number;
    const matName = cleanFbxName(matNode.properties[1]) || `material_${source.materials.length}`;
    const props = extractProperties70(matNode);

    const baseColorRgb = props.has('BaseColor')
      ? propVec3(props, 'BaseColor', [1, 1, 1])
      : propVec3(props, 'DiffuseColor', [0.8, 0.8, 0.8]);
    const diffuseFactor = propNumber(props, 'DiffuseFactor', 1);
    const effectiveDiffuse: [number, number, number] = [
      clamp01(baseColorRgb[0] * diffuseFactor),
      clamp01(baseColorRgb[1] * diffuseFactor),
      clamp01(baseColorRgb[2] * diffuseFactor),
    ];

    const emissiveRgb = propVec3(props, 'EmissiveColor', [0, 0, 0]);
    const emissiveFactor = propNumber(props, 'EmissiveFactor', 1);
    const effectiveEmissive: [number, number, number] = [
      Math.max(0, emissiveRgb[0] * emissiveFactor),
      Math.max(0, emissiveRgb[1] * emissiveFactor),
      Math.max(0, emissiveRgb[2] * emissiveFactor),
    ];

    let alpha = propNumber(props, 'Opacity', 1);
    if (props.has('TransparencyFactor') && !props.has('Opacity')) {
      const tf = propNumber(props, 'TransparencyFactor', 0);
      if (tf > 0 && tf < 1) alpha = clamp01(1 - tf);
    }

    let roughness = 0.9;
    if (props.has('Roughness')) {
      roughness = clamp01(propNumber(props, 'Roughness', 0.9));
    } else if (props.has('ShininessExponent') || props.has('Shininess')) {
      const shininess = propNumber(props, 'ShininessExponent', propNumber(props, 'Shininess', 20));
      roughness = Math.max(0.05, Math.min(1, 1 - Math.sqrt(Math.max(0, shininess) / 1000)));
    }
    const metallic = clamp01(propNumber(props, 'Metallic', 0));

    let baseColorTexture: Texture | undefined;
    let normalTexture: Texture | undefined;
    let emissiveTexture: Texture | undefined;
    let hasTransparencyTex = false;

    for (const conn of childrenByParent.get(matId) ?? []) {
      const childObj = objectsById.get(conn.childId);
      if (!childObj || childObj.name !== 'Texture') continue;
      const tex = loadedTexturesById.get(conn.childId);
      if (!tex) continue;
      const propName = (conn.property ?? '').toLowerCase();
      if (propName.includes('normal') || propName.includes('bump')) {
        normalTexture ??= tex;
      } else if (propName.includes('emissive')) {
        emissiveTexture ??= tex;
      } else if (propName.includes('transparent') || propName.includes('opacity')) {
        hasTransparencyTex = true;
      } else if (propName.includes('diffuse') || propName.includes('basecolor') || propName === '') {
        baseColorTexture ??= tex;
      }
    }

    const hasEmissiveColor =
      effectiveEmissive[0] > 1e-4 || effectiveEmissive[1] > 1e-4 || effectiveEmissive[2] > 1e-4;

    const matOptions: Material3DOptions = {
      label: matName,
      baseColor: baseColorTexture ? 0xffffff : rgbFloatsToHex(effectiveDiffuse),
      alpha: clamp01(alpha),
      alphaMode: alpha < 0.99 ? 'blend' : hasTransparencyTex ? 'mask' : 'opaque',
      roughness,
      metallic,
      vertexColors: true,
      ...(baseColorTexture ? { baseColorTexture } : {}),
      ...(normalTexture ? { normalTexture } : {}),
      ...(hasEmissiveColor || emissiveTexture
        ? {
            emissive: {
              color: hasEmissiveColor ? rgbFloatsToHex(effectiveEmissive) : 0xffffff,
              strength: 1,
              ...(emissiveTexture ? { texture: emissiveTexture } : {}),
            },
          }
        : {}),
    };

    const mat = new Material3D(matOptions);
    const idx = source.materials.length;
    source.materials.push(mat);
    source.material[matName] = mat;
    materialIdxByFbxId.set(matId, idx);
  }

  let defaultMatIndex: number | null = null;
  const getDefaultMaterialIndex = (): number => {
    if (defaultMatIndex !== null) return defaultMatIndex;
    defaultMatIndex = source.materials.length;
    source.materials.push(
      new Material3D({
        label: 'default',
        baseColor: 0xffffff,
        roughness: 0.9,
        metallic: 0,
        vertexColors: true,
      })
    );
    return defaultMatIndex;
  };

  // 6. Build Model Nodes (node index 1..N)
  interface ModelTransformInfo {
    readonly nodeIndex: number;
    readonly lclTrans: [number, number, number];
    readonly lclRot: [number, number, number];
    readonly lclScale: [number, number, number];
    readonly preRot: [number, number, number];
    readonly postRot: [number, number, number];
    readonly rotOrder: number;
  }

  const nodeIdxByModelId = new Map<number, number>();
  const modelInfoById = new Map<number, ModelTransformInfo>();

  for (const modelNode of models) {
    const modelId = modelNode.properties[0] as number;
    const label = cleanFbxName(modelNode.properties[1]) || `node_${sceneNodes.length}`;
    const props = extractProperties70(modelNode);

    const lclTrans = propVec3(props, 'Lcl Translation', [0, 0, 0]);
    const lclRot = propVec3(props, 'Lcl Rotation', [0, 0, 0]);
    const lclScale = propVec3(props, 'Lcl Scaling', [1, 1, 1]);
    const preRot = propVec3(props, 'PreRotation', [0, 0, 0]);
    const postRot = propVec3(props, 'PostRotation', [0, 0, 0]);
    const rotOrder = Math.round(propNumber(props, 'RotationOrder', 0));
    const q = composeFbxRotation(preRot, lclRot, postRot, rotOrder);

    const nodeIdx = sceneNodes.length;
    sceneNodes.push({
      label,
      children: [],
      position: new Float32Array(lclTrans),
      rotation: new Float32Array([q.x, q.y, q.z, q.w]),
      scale: new Float32Array(lclScale),
    });
    nodeIdxByModelId.set(modelId, nodeIdx);
    modelInfoById.set(modelId, {
      nodeIndex: nodeIdx,
      lclTrans,
      lclRot,
      lclScale,
      preRot,
      postRot,
      rotOrder,
    });
  }

  // Wire up parent-child model hierarchy
  const parentNodeIdx = new Int32Array(sceneNodes.length).fill(-1);
  for (const modelNode of models) {
    const modelId = modelNode.properties[0] as number;
    const childIdx = nodeIdxByModelId.get(modelId)!;
    let parentModelIdx = 0; // fbx_root by default
    for (const pConn of parentsByChild.get(modelId) ?? []) {
      if (pConn.type !== 'OO') continue;
      const pIdx = nodeIdxByModelId.get(pConn.parentId);
      if (pIdx !== undefined) {
        parentModelIdx = pIdx;
        break;
      }
    }
    sceneNodes[parentModelIdx]!.children.push(childIdx);
    parentNodeIdx[childIdx] = parentModelIdx;
  }

  // 7. Attach Geometries, Skinning, and Morph Targets to Model Nodes
  const morphChannelToNodeSlot = new Map<number, { nodeIdx: number; slotIdx: number; totalWeights: number }>();

  for (const modelNode of models) {
    const modelId = modelNode.properties[0] as number;
    const nodeIdx = nodeIdxByModelId.get(modelId)!;
    const sceneNode = sceneNodes[nodeIdx]!;

    let geomNode: FbxNode | null = null;
    let geomId = -1;
    const connectedMatIds: number[] = [];

    for (const conn of childrenByParent.get(modelId) ?? []) {
      if (conn.type !== 'OO') continue;
      const obj = objectsById.get(conn.childId);
      if (!obj) continue;
      if (obj.name === 'Geometry' && geomNode === null) {
        geomNode = obj;
        geomId = conn.childId;
      } else if (obj.name === 'Material') {
        connectedMatIds.push(conn.childId);
      }
    }

    if (!geomNode) continue;

    // Optional GeometricTranslation/Rotation/Scaling (applies ONLY to this mesh's geometry)
    const modelProps = extractProperties70(modelNode);
    const geoT = propVec3(modelProps, 'GeometricTranslation', [0, 0, 0]);
    const geoR = propVec3(modelProps, 'GeometricRotation', [0, 0, 0]);
    const geoS = propVec3(modelProps, 'GeometricScaling', [1, 1, 1]);
    const hasGeoTransform =
      Math.abs(geoT[0]) > 1e-6 ||
      Math.abs(geoT[1]) > 1e-6 ||
      Math.abs(geoT[2]) > 1e-6 ||
      Math.abs(geoR[0]) > 1e-6 ||
      Math.abs(geoR[1]) > 1e-6 ||
      Math.abs(geoR[2]) > 1e-6 ||
      Math.abs(geoS[0] - 1) > 1e-6 ||
      Math.abs(geoS[1] - 1) > 1e-6 ||
      Math.abs(geoS[2] - 1) > 1e-6;
    const geoMatrix = hasGeoTransform
      ? new Matrix4().compose(
          new Vector3(geoT[0], geoT[1], geoT[2]),
          fbxEulerToQuaternion(geoR[0], geoR[1], geoR[2], 0),
          new Vector3(geoS[0], geoS[1], geoS[2])
        )
      : null;

    // Check for Deformers (Skin & BlendShape) connected to this Geometry
    let skinInfluences: SkinInfluenceData | null = null;
    let skinIndex: number | undefined;
    const morphShapes: MorphShapeDelta[] = [];

    const rawVerts = asNumberArray(findChild(geomNode, 'Vertices')?.properties[0]);
    const cpCount = rawVerts ? Math.floor(rawVerts.length / 3) : 0;

    for (const gConn of childrenByParent.get(geomId) ?? []) {
      const defObj = objectsById.get(gConn.childId);
      if (!defObj || defObj.name !== 'Deformer') continue;
      const defType = typeof defObj.properties[2] === 'string' ? defObj.properties[2] : '';

      if (defType === 'Skin' && cpCount > 0 && skinInfluences === null) {
        const clusters: {
          boneNodeIdx: number;
          indexes: ArrayLike<number>;
          weights: ArrayLike<number>;
          invBind: Matrix4;
        }[] = [];

        for (const sConn of childrenByParent.get(gConn.childId) ?? []) {
          const clusterObj = objectsById.get(sConn.childId);
          if (!clusterObj || clusterObj.name !== 'Deformer') continue;
          let boneNodeIdx: number | undefined;
          for (const cConn of childrenByParent.get(sConn.childId) ?? []) {
            const candidate = nodeIdxByModelId.get(cConn.childId);
            if (candidate !== undefined) {
              boneNodeIdx = candidate;
              break;
            }
          }
          if (boneNodeIdx === undefined) continue;

          const indexes = asNumberArray(findChild(clusterObj, 'Indexes')?.properties[0]) ?? [];
          const weights = asNumberArray(findChild(clusterObj, 'Weights')?.properties[0]) ?? [];
          const transformArr = asNumberArray(findChild(clusterObj, 'Transform')?.properties[0]);
          const transformLinkArr = asNumberArray(findChild(clusterObj, 'TransformLink')?.properties[0]);

          const invBind = new Matrix4();
          if (transformLinkArr && transformLinkArr.length >= 16) {
            const linkMat = new Matrix4().fromArray(transformLinkArr);
            const invLink = new Matrix4().getInverse(linkMat);
            if (transformArr && transformArr.length >= 16) {
              const meshBindMat = new Matrix4().fromArray(transformArr);
              invBind.multiplyMatrices(invLink, meshBindMat);
            } else {
              invBind.copyFrom(invLink);
            }
          }
          clusters.push({ boneNodeIdx, indexes, weights, invBind });
        }

        if (clusters.length > 0) {
          const perCp: { joint: number; weight: number }[][] = Array.from({ length: cpCount }, () => []);
          for (let j = 0; j < clusters.length; j++) {
            const cl = clusters[j]!;
            const len = Math.min(cl.indexes.length, cl.weights.length);
            for (let k = 0; k < len; k++) {
              const cp = cl.indexes[k]!;
              const w = cl.weights[k]!;
              if (cp >= 0 && cp < cpCount && w > 1e-6) {
                perCp[cp]!.push({ joint: j, weight: w });
              }
            }
          }

          const jointIndices = new Uint16Array(cpCount * 4);
          const jointWeights = new Float32Array(cpCount * 4);
          for (let cp = 0; cp < cpCount; cp++) {
            const list = perCp[cp]!;
            list.sort((a, b) => b.weight - a.weight);
            const top = list.slice(0, 4);
            let sum = 0;
            for (const item of top) sum += item.weight;
            const norm = sum > 1e-6 ? 1 / sum : 0;
            for (let slot = 0; slot < top.length; slot++) {
              jointIndices[cp * 4 + slot] = top[slot]!.joint;
              jointWeights[cp * 4 + slot] = top[slot]!.weight * norm;
            }
            if (top.length === 0) {
              jointWeights[cp * 4] = 1;
            }
          }
          skinInfluences = { jointIndices, jointWeights };

          // Build Scene3DSkin under fbx_root (node 0)
          const jointNodes = clusters.map((c) => c.boneNodeIdx);
          const skelSet = new Set<number>();
          for (const jn of jointNodes) {
            let curr = jn;
            while (curr !== -1 && curr !== 0 && !skelSet.has(curr)) {
              skelSet.add(curr);
              curr = parentNodeIdx[curr] ?? -1;
            }
          }
          const getDepth = (idx: number): number => {
            let d = 0;
            let curr = idx;
            while (curr !== -1 && curr !== 0) {
              d++;
              curr = parentNodeIdx[curr] ?? -1;
            }
            return d;
          };
          const orderedSkel = Array.from(skelSet).sort((a, b) => getDepth(a) - getDepth(b));
          const globalToLocal = new Map<number, number>();
          orderedSkel.forEach((gIdx, lIdx) => globalToLocal.set(gIdx, lIdx));

          const skelParent = new Int16Array(orderedSkel.length);
          const skelNodes = new Int32Array(orderedSkel.length);
          const skelLabels: string[] = [];
          for (let i = 0; i < orderedSkel.length; i++) {
            const gIdx = orderedSkel[i]!;
            skelNodes[i] = gIdx;
            const gp = parentNodeIdx[gIdx] ?? -1;
            const lp = globalToLocal.get(gp);
            skelParent[i] = lp !== undefined ? lp : -1;
            skelLabels.push(sceneNodes[gIdx]?.label ?? `node_${gIdx}`);
            // Mark joint-only nodes as joints
            const jointNode = sceneNodes[gIdx];
            if (jointNode && jointNode.geometry === undefined) {
              jointNode.isJoint = true;
            }
          }

          const skelJoints = new Int16Array(clusters.length);
          const invBindBuf = new Float32Array(clusters.length * 16);
          for (let i = 0; i < clusters.length; i++) {
            skelJoints[i] = globalToLocal.get(clusters[i]!.boneNodeIdx) ?? 0;
            invBindBuf.set(clusters[i]!.invBind.elements, i * 16);
          }

          const skins = descriptor.skins ?? [];
          descriptor.skins = skins;
          const skin: Scene3DSkin = {
            name: cleanFbxName(defObj.properties[1]) || `skin_${skins.length}`,
            inverseBindMatrices: invBindBuf,
            skeletonParent: skelParent,
            skeletonNodes: skelNodes,
            skeletonJoints: skelJoints,
            skeletonLabels: skelLabels,
            parentNode: 0,
          };
          skinIndex = skins.length;
          skins.push(skin);
        }
      } else if (defType === 'BlendShape') {
        for (const bsConn of childrenByParent.get(gConn.childId) ?? []) {
          const chanObj = objectsById.get(bsConn.childId);
          if (!chanObj || chanObj.name !== 'Deformer') continue;
          const chanId = bsConn.childId;
          const chanProps = extractProperties70(chanObj);
          const defaultPercent = propNumber(chanProps, 'DeformPercent', 0);

          for (const chConn of childrenByParent.get(chanId) ?? []) {
            const shapeObj = objectsById.get(chConn.childId);
            if (!shapeObj || shapeObj.name !== 'Geometry') continue;
            const shapeIdxs = asNumberArray(findChild(shapeObj, 'Indexes')?.properties[0]);
            const shapeVerts = asNumberArray(findChild(shapeObj, 'Vertices')?.properties[0]);
            const shapeNorms = asNumberArray(findChild(shapeObj, 'Normals')?.properties[0]);
            if (!shapeIdxs || !shapeVerts) continue;

            const posMap = new Map<number, [number, number, number]>();
            const normMap = new Map<number, [number, number, number]>();
            for (let k = 0; k < shapeIdxs.length; k++) {
              const cp = shapeIdxs[k]!;
              if (k * 3 + 2 < shapeVerts.length) {
                posMap.set(cp, [shapeVerts[k * 3]!, shapeVerts[k * 3 + 1]!, shapeVerts[k * 3 + 2]!]);
              }
              if (shapeNorms && k * 3 + 2 < shapeNorms.length) {
                normMap.set(cp, [shapeNorms[k * 3]!, shapeNorms[k * 3 + 1]!, shapeNorms[k * 3 + 2]!]);
              }
            }
            morphShapes.push({
              name: cleanFbxName(chanObj.properties[1]) || `shape_${morphShapes.length}`,
              channelId: chanId,
              defaultWeight: defaultPercent / 100,
              posDeltasByControlPoint: posMap,
              normDeltasByControlPoint: normMap,
            });
          }
        }
      }
    }

    const built = buildFbxMesh(geomNode, geoMatrix, skinInfluences, morphShapes);
    if (!built) continue;

    const meshIdx = source.geometries.length;
    source.geometries.push(built.geometries);
    if (sceneNode.label && built.geometries[0]) {
      source.geometry[sceneNode.label] = built.geometries[0];
    }

    const primMatIndices = built.materialSlots.map((slot) => {
      const fbxMatId = connectedMatIds[slot] ?? connectedMatIds[0];
      if (fbxMatId !== undefined) {
        const idx = materialIdxByFbxId.get(fbxMatId);
        if (idx !== undefined) return idx;
      }
      return getDefaultMaterialIndex();
    });

    sceneNode.geometry = meshIdx;
    sceneNode.materials = primMatIndices;
    if (skinIndex !== undefined) {
      sceneNode.skin = skinIndex;
    }
    if (built.morphDefaultWeights.length > 0) {
      sceneNode.weights = built.morphDefaultWeights;
      built.morphChannelIds.forEach((chanId, slotIdx) => {
        morphChannelToNodeSlot.set(chanId, {
          nodeIdx,
          slotIdx,
          totalWeights: built.morphDefaultWeights.length,
        });
      });
    }
  }

  // Ensure nodes with meshes are not marked isJoint
  for (const n of sceneNodes) {
    if (n.geometry !== undefined) n.isJoint = false;
  }

  // 8. Build Animations (AnimationStack -> AnimationLayer -> AnimationCurveNode -> AnimationCurve)
  const readCurve = (curveId: number): { times: number[]; values: number[] } | null => {
    const curveObj = objectsById.get(curveId);
    if (!curveObj || curveObj.name !== 'AnimationCurve') return null;
    const rawTimes = asNumberArray(findChild(curveObj, 'KeyTime')?.properties[0]);
    const rawVals = asNumberArray(findChild(curveObj, 'KeyValueFloat')?.properties[0]);
    if (!rawTimes || !rawVals || rawTimes.length === 0 || rawVals.length === 0) return null;
    const count = Math.min(rawTimes.length, rawVals.length);
    const times: number[] = new Array<number>(count);
    const values: number[] = new Array<number>(count);
    for (let i = 0; i < count; i++) {
      times[i] = rawTimes[i]! / FBX_TICKS_PER_SECOND;
      values[i] = rawVals[i]!;
    }
    return { times, values };
  };

  animStacks.forEach((stackObj, stackIdx) => {
    const stackId = stackObj.properties[0] as number;
    const label = cleanFbxName(stackObj.properties[1]) || `anim_${stackIdx}`;
    const tracks: Track[] = [];

    const layerConns = (childrenByParent.get(stackId) ?? []).filter(
      (c) => objectsById.get(c.childId)?.name === 'AnimationLayer'
    );

    // Collect morph weight curves per node so we can emit one combined weights track per node
    const morphCurvesByNode = new Map<
      number,
      { totalWeights: number; slotCurves: Map<number, { times: number[]; values: number[] }> }
    >();

    for (const lConn of layerConns) {
      for (const cnConn of childrenByParent.get(lConn.childId) ?? []) {
        const curveNodeObj = objectsById.get(cnConn.childId);
        if (!curveNodeObj || curveNodeObj.name !== 'AnimationCurveNode') continue;
        const curveNodeId = cnConn.childId;

        // Find target Model or BlendShapeChannel via OP parent connection
        const targetConn = (parentsByChild.get(curveNodeId) ?? []).find(
          (p) => p.type === 'OP' && p.parentId !== lConn.childId
        );
        if (!targetConn) continue;

        const targetProp = targetConn.property ?? '';

        // Read X, Y, Z or single channel curves connected to this AnimationCurveNode
        const curvesByAxis = new Map<string, { times: number[]; values: number[] }>();
        for (const cConn of childrenByParent.get(curveNodeId) ?? []) {
          const curve = readCurve(cConn.childId);
          if (!curve) continue;
          const axisProp = cConn.property ?? '';
          curvesByAxis.set(axisProp, curve);
        }
        if (curvesByAxis.size === 0) continue;

        // Morph target DeformPercent curve
        if (targetProp === 'DeformPercent') {
          const morphInfo = morphChannelToNodeSlot.get(targetConn.parentId);
          const curve = curvesByAxis.get('d|DeformPercent') ?? curvesByAxis.values().next().value;
          if (morphInfo && curve) {
            let entry = morphCurvesByNode.get(morphInfo.nodeIdx);
            if (!entry) {
              entry = { totalWeights: morphInfo.totalWeights, slotCurves: new Map() };
              morphCurvesByNode.set(morphInfo.nodeIdx, entry);
            }
            entry.slotCurves.set(morphInfo.slotIdx, curve);
          }
          continue;
        }

        const modelInfo = modelInfoById.get(targetConn.parentId);
        if (!modelInfo) continue;

        const cx = curvesByAxis.get('d|X');
        const cy = curvesByAxis.get('d|Y');
        const cz = curvesByAxis.get('d|Z');
        const mergedTimes = mergeSortedTimes([cx?.times ?? [], cy?.times ?? [], cz?.times ?? []]);
        if (mergedTimes.length === 0) continue;

        const timesF32 = new Float32Array(mergedTimes);

        if (targetProp === 'Lcl Translation') {
          const values = new Float32Array(mergedTimes.length * 3);
          for (let i = 0; i < mergedTimes.length; i++) {
            const t = mergedTimes[i]!;
            values[i * 3] = cx ? sampleCurveAt(cx.times, cx.values, t, modelInfo.lclTrans[0]) : modelInfo.lclTrans[0];
            values[i * 3 + 1] = cy ? sampleCurveAt(cy.times, cy.values, t, modelInfo.lclTrans[1]) : modelInfo.lclTrans[1];
            values[i * 3 + 2] = cz ? sampleCurveAt(cz.times, cz.values, t, modelInfo.lclTrans[2]) : modelInfo.lclTrans[2];
          }
          tracks.push(
            new Vector3Track({
              label: `${modelInfo.nodeIndex}.position`,
              times: timesF32,
              values,
              interpolation: 'LINEAR',
            })
          );
        } else if (targetProp === 'Lcl Rotation') {
          const values = new Float32Array(mergedTimes.length * 4);
          for (let i = 0; i < mergedTimes.length; i++) {
            const t = mergedTimes[i]!;
            const rx = cx ? sampleCurveAt(cx.times, cx.values, t, modelInfo.lclRot[0]) : modelInfo.lclRot[0];
            const ry = cy ? sampleCurveAt(cy.times, cy.values, t, modelInfo.lclRot[1]) : modelInfo.lclRot[1];
            const rz = cz ? sampleCurveAt(cz.times, cz.values, t, modelInfo.lclRot[2]) : modelInfo.lclRot[2];
            const q = composeFbxRotation(modelInfo.preRot, [rx, ry, rz], modelInfo.postRot, modelInfo.rotOrder);
            values[i * 4] = q.x;
            values[i * 4 + 1] = q.y;
            values[i * 4 + 2] = q.z;
            values[i * 4 + 3] = q.w;
          }
          tracks.push(
            new QuaternionTrack({
              label: `${modelInfo.nodeIndex}.quaternion`,
              times: timesF32,
              values,
              interpolation: 'LINEAR',
            })
          );
        } else if (targetProp === 'Lcl Scaling') {
          const values = new Float32Array(mergedTimes.length * 3);
          for (let i = 0; i < mergedTimes.length; i++) {
            const t = mergedTimes[i]!;
            values[i * 3] = cx ? sampleCurveAt(cx.times, cx.values, t, modelInfo.lclScale[0]) : modelInfo.lclScale[0];
            values[i * 3 + 1] = cy ? sampleCurveAt(cy.times, cy.values, t, modelInfo.lclScale[1]) : modelInfo.lclScale[1];
            values[i * 3 + 2] = cz ? sampleCurveAt(cz.times, cz.values, t, modelInfo.lclScale[2]) : modelInfo.lclScale[2];
          }
          tracks.push(
            new Vector3Track({
              label: `${modelInfo.nodeIndex}.scale`,
              times: timesF32,
              values,
              interpolation: 'LINEAR',
            })
          );
        }
      }
    }

    for (const [nodeIdx, morphData] of morphCurvesByNode) {
      const mergedTimes = mergeSortedTimes(Array.from(morphData.slotCurves.values()).map((c) => c.times));
      if (mergedTimes.length === 0) continue;
      const wCount = morphData.totalWeights;
      const values = new Float32Array(mergedTimes.length * wCount);
      for (let i = 0; i < mergedTimes.length; i++) {
        const t = mergedTimes[i]!;
        for (let s = 0; s < wCount; s++) {
          const curve = morphData.slotCurves.get(s);
          values[i * wCount + s] = curve ? sampleCurveAt(curve.times, curve.values, t, 0) / 100 : 0;
        }
      }
      tracks.push(
        new Track({
          label: `${nodeIdx}.weights`,
          times: new Float32Array(mergedTimes),
          values,
          interpolation: 'LINEAR',
          valueSize: wCount,
        })
      );
    }

    if (tracks.length > 0) {
      source.animations[label] = new Animation({ label, tracks });
    }
  });

  return source;
}

/** Loads embedded (`Video.Content`) and external textures referenced by an FBX node tree. */
async function loadFbxTextures(
  rootNodes: readonly FbxNode[],
  basePath: string,
  loader?: Loader
): Promise<{ texturesById: Map<number, Texture>; imageUrls: string[] }> {
  const texturesById = new Map<number, Texture>();
  const imageUrls: string[] = [];
  if (!loader) return { texturesById, imageUrls };

  const objectsNode = rootNodes.find((n) => n.name === 'Objects');
  const connectionsNode = rootNodes.find((n) => n.name === 'Connections');
  if (!objectsNode) return { texturesById, imageUrls };

  const videosById = new Map<number, FbxNode>();
  const textureNodes: FbxNode[] = [];
  for (const child of objectsNode.children) {
    const id = child.properties[0];
    if (typeof id !== 'number') continue;
    if (child.name === 'Video') videosById.set(id, child);
    else if (child.name === 'Texture') textureNodes.push(child);
  }

  const videoForTexture = new Map<number, FbxNode>();
  if (connectionsNode) {
    for (const c of connectionsNode.children) {
      if (c.name !== 'C' && c.name !== 'Connect') continue;
      const childId = c.properties[1];
      const parentId = c.properties[2];
      if (typeof childId === 'number' && typeof parentId === 'number') {
        const vid = videosById.get(childId);
        if (vid) videoForTexture.set(parentId, vid);
      }
    }
  }

  await Promise.all(
    textureNodes.map(async (texNode) => {
      const texId = texNode.properties[0] as number;
      const vidNode = videoForTexture.get(texId);
      const contentProp = vidNode ? findChild(vidNode, 'Content')?.properties[0] : undefined;

      // 1. Embedded texture bytes inside Video.Content
      if (contentProp instanceof Uint8Array && contentProp.byteLength > 0) {
        const mime = sniffImageMime(contentProp);
        const copy = new Uint8Array(contentProp.byteLength);
        copy.set(contentProp);
        const blobUrl = URL.createObjectURL(new Blob([copy], { type: mime }));
        imageUrls.push(blobUrl);
        try {
          const tex = await loader.load<Texture>({ src: blobUrl, parser: 'texture' });
          texturesById.set(texId, tex);
          return;
        } catch {
          // Fall through to external path attempt
        } finally {
          URL.revokeObjectURL(blobUrl);
        }
      }

      // 2. External texture file (RelativeFilename or basename of FileName)
      const relProp = findChild(texNode, 'RelativeFilename')?.properties[0];
      const fileProp = findChild(texNode, 'FileName')?.properties[0];
      const candidates: string[] = [];
      if (typeof relProp === 'string' && relProp.trim().length > 0) {
        candidates.push(relProp.trim().replace(/\\/g, '/').replace(/^\.\//, ''));
      }
      if (typeof fileProp === 'string' && fileProp.trim().length > 0) {
        const normalized = fileProp.trim().replace(/\\/g, '/');
        const fileNameOnly = normalized.substring(normalized.lastIndexOf('/') + 1);
        if (fileNameOnly && !candidates.includes(fileNameOnly)) {
          candidates.push(fileNameOnly);
        }
      }

      for (const candidate of candidates) {
        const texUrl = basePath + candidate;
        try {
          const tex = await loader.load<Texture>({ src: texUrl, parser: 'texture' });
          texturesById.set(texId, tex);
          imageUrls.push(texUrl);
          return;
        } catch {
          // Try next candidate or gracefully fall back to untextured material
        }
      }
    })
  );

  return { texturesById, imageUrls };
}

/** PixiJS `Assets` LoaderParser for `.fbx` models (Binary & ASCII). */
export const loadFbx: LoaderParser<Scene3DSource> = {
  extension: {
    type: ExtensionType.LoadParser,
    name: 'loadFbx',
  },
  id: 'fbx',
  // Pixi's current parser registry still indexes the legacy name as well as id.
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- Required until Pixi's registry stops indexing name.
  name: 'loadFbx',

  test(url: string): boolean {
    return (
      checkDataUrl(url, 'model/fbx') ||
      checkDataUrl(url, 'application/x-fbx') ||
      checkExtension(url, '.fbx')
    );
  },

  async load(url: string, _resolvedAsset, loader?: Loader): Promise<Scene3DSource> {
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Failed to fetch FBX model (${res.status}): ${url}`);
    }
    const arrayBuffer = await res.arrayBuffer();
    const rootNodes = await parseFbxBuffer(arrayBuffer);
    const basePath = url.substring(0, url.lastIndexOf('/') + 1);

    const { texturesById, imageUrls } = await loadFbxTextures(rootNodes, basePath, loader);
    const source = buildFbxSceneSource(rootNodes, texturesById);
    source._imageUrls.push(...imageUrls);
    return source;
  },

  async unload(source: Scene3DSource, _resolvedAsset, loader?: Loader): Promise<void> {
    for (const material of source.materials) material.destroy();
    if (loader && source._imageUrls.length > 0) {
      await loader.unload(source._imageUrls);
    }
    source.destroy();
  },
};
