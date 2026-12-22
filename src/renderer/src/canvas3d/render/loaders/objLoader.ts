/**
 * Wavefront OBJ + MTL loader for `@pixi/3d`, producing a full `Scene3DSource`
 * with parity to `@pixi/3d`'s built-in `loadGlb` loader.
 *
 * Supports:
 *  - Positions (`v x y z [r g b]` including optional per-vertex RGB colors)
 *  - Texture coordinates (`vt u v`, V flipped to top-left origin to match WebGL/glTF)
 *  - Vertex normals (`vn`), with automatic flat face normal generation when omitted
 *  - Triangles, quads, and arbitrary n-gons (fan triangulation), positive & negative indices
 *  - Object (`o`) and group (`g`) separation and multi-material primitives (`usemtl`)
 *  - Companion `.mtl` files (`Kd`, `Ke`, `d`/`Tr`, `Ns`, `Pr`, `Pm`, `map_Kd`, `map_Bump`/`bump`/`norm`, `map_Ke`, `map_d`)
 *  - Indexed `Geometry3D` buffers with explicit `Box` bounds for `normalizeSceneSourceWinding` and `Model3D`
 */

import {
  Box,
  Geometry3D,
  Material3D,
  Scene3DSource,
  Vector3,
  type Material3DOptions,
  type Scene3DDescriptor,
  type Scene3DNode,
} from '@pixi/3d';
import {
  ExtensionType,
  checkDataUrl,
  checkExtension,
  type Loader,
  type LoaderParser,
  type Texture,
} from 'pixi.js';

export interface ParsedMtlMaterial {
  readonly name: string;
  baseColor: [number, number, number];
  emissiveColor: [number, number, number];
  alpha: number;
  roughness: number;
  metallic: number;
  diffuseMap?: string;
  normalMap?: string;
  normalScale: number;
  emissiveMap?: string;
  alphaMap?: string;
}

export interface ParsedObjPrimitive {
  readonly materialName: string;
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly uvs?: Float32Array;
  readonly colors?: Float32Array;
  readonly indices: Uint16Array | Uint32Array;
  readonly min: [number, number, number];
  readonly max: [number, number, number];
}

export interface ParsedObjObject {
  readonly name: string;
  readonly primitives: ParsedObjPrimitive[];
}

export interface ParsedObjData {
  readonly mtlLibs: string[];
  readonly objects: ParsedObjObject[];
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

/**
 * Extracts the texture file path and optional bump multiplier from an MTL `map_*` directive,
 * skipping standard Wavefront texture options (`-s`, `-o`, `-t`, `-bm`, `-mm`, `-clamp`, etc.).
 */
function parseMtlMapDirective(rawArgs: string): { path: string; bumpScale?: number } | null {
  const tokens = rawArgs.trim().split(/\s+/);
  let i = 0;
  let bumpScale: number | undefined;
  while (i < tokens.length) {
    const tok = tokens[i]!;
    if (tok === '-s' || tok === '-o' || tok === '-t') {
      i += 4;
      continue;
    }
    if (tok === '-mm') {
      i += 3;
      continue;
    }
    if (tok === '-bm') {
      const val = Number(tokens[i + 1]);
      if (Number.isFinite(val)) bumpScale = val;
      i += 2;
      continue;
    }
    if (
      tok === '-blendu' ||
      tok === '-blendv' ||
      tok === '-cc' ||
      tok === '-clamp' ||
      tok === '-imfchan' ||
      tok === '-texres' ||
      tok === '-boost'
    ) {
      i += 2;
      continue;
    }
    break;
  }
  const rest = tokens.slice(i).join(' ').trim().replace(/^"|"$/g, '').replace(/\\/g, '/');
  if (!rest) return null;
  return bumpScale !== undefined ? { path: rest, bumpScale } : { path: rest };
}

/** Parses a Wavefront `.mtl` file into a map keyed by material name. */
export function parseMtlText(text: string): Map<string, ParsedMtlMaterial> {
  const materials = new Map<string, ParsedMtlMaterial>();
  let current: ParsedMtlMaterial | null = null;

  const lines = text.split(/\r?\n/);
  for (const rawLine of lines) {
    const commentIdx = rawLine.indexOf('#');
    const line = (commentIdx >= 0 ? rawLine.slice(0, commentIdx) : rawLine).trim();
    if (!line) continue;

    const spaceIdx = line.search(/\s/);
    const keyword = (spaceIdx >= 0 ? line.slice(0, spaceIdx) : line).toLowerCase();
    const rest = spaceIdx >= 0 ? line.slice(spaceIdx + 1).trim() : '';

    if (keyword === 'newmtl') {
      const name = rest || `material_${materials.size}`;
      current = {
        name,
        baseColor: [1, 1, 1],
        emissiveColor: [0, 0, 0],
        alpha: 1,
        roughness: 0.9,
        metallic: 0,
        normalScale: 1,
      };
      materials.set(name, current);
      continue;
    }

    if (!current) continue;

    if (keyword === 'kd') {
      const p = rest.split(/\s+/);
      const r = Number(p[0]);
      const g = Number(p[1]);
      const b = Number(p[2]);
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
        current.baseColor = [clamp01(r), clamp01(g), clamp01(b)];
      }
    } else if (keyword === 'ke') {
      const p = rest.split(/\s+/);
      const r = Number(p[0]);
      const g = Number(p[1]);
      const b = Number(p[2]);
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
        current.emissiveColor = [Math.max(0, r), Math.max(0, g), Math.max(0, b)];
      }
    } else if (keyword === 'd') {
      const v = Number(rest.split(/\s+/)[0]);
      if (Number.isFinite(v)) current.alpha = clamp01(v);
    } else if (keyword === 'tr') {
      const v = Number(rest.split(/\s+/)[0]);
      if (Number.isFinite(v)) current.alpha = clamp01(1 - v);
    } else if (keyword === 'ns') {
      const ns = Number(rest.split(/\s+/)[0]);
      if (Number.isFinite(ns)) {
        current.roughness = Math.max(0.05, Math.min(1, 1 - Math.sqrt(Math.max(0, ns) / 1000)));
      }
    } else if (keyword === 'pr') {
      const pr = Number(rest.split(/\s+/)[0]);
      if (Number.isFinite(pr)) current.roughness = clamp01(pr);
    } else if (keyword === 'pm') {
      const pm = Number(rest.split(/\s+/)[0]);
      if (Number.isFinite(pm)) current.metallic = clamp01(pm);
    } else if (keyword === 'map_kd') {
      const parsed = parseMtlMapDirective(rest);
      if (parsed) current.diffuseMap = parsed.path;
    } else if (keyword === 'map_bump' || keyword === 'bump' || keyword === 'norm') {
      const parsed = parseMtlMapDirective(rest);
      if (parsed) {
        current.normalMap = parsed.path;
        if (parsed.bumpScale !== undefined) current.normalScale = parsed.bumpScale;
      }
    } else if (keyword === 'map_ke') {
      const parsed = parseMtlMapDirective(rest);
      if (parsed) current.emissiveMap = parsed.path;
    } else if (keyword === 'map_d') {
      const parsed = parseMtlMapDirective(rest);
      if (parsed) current.alphaMap = parsed.path;
    }
  }

  return materials;
}

interface FaceCorner {
  readonly v: number;
  readonly vt: number;
  readonly vn: number;
}

interface PrimitiveBuilder {
  readonly materialName: string;
  readonly positions: number[];
  readonly normals: number[];
  readonly uvs: number[];
  readonly colors: number[];
  readonly indices: number[];
  readonly vertexCache: Map<string, number>;
  hasUvs: boolean;
  hasColors: boolean;
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

function createPrimitiveBuilder(materialName: string): PrimitiveBuilder {
  return {
    materialName,
    positions: [],
    normals: [],
    uvs: [],
    colors: [],
    indices: [],
    vertexCache: new Map(),
    hasUvs: false,
    hasColors: false,
    minX: Infinity,
    minY: Infinity,
    minZ: Infinity,
    maxX: -Infinity,
    maxY: -Infinity,
    maxZ: -Infinity,
  };
}

function resolveObjIndex(raw: number, count: number): number {
  if (raw > 0) return raw - 1;
  if (raw < 0) return count + raw;
  return -1;
}

function parseFaceCorner(token: string, vCount: number, vtCount: number, vnCount: number): FaceCorner | null {
  const parts = token.split('/');
  const vRaw = Number(parts[0]);
  if (!Number.isFinite(vRaw) || vRaw === 0) return null;
  const v = resolveObjIndex(vRaw, vCount);
  if (v < 0 || v >= vCount) return null;

  let vt = -1;
  if (parts[1] !== undefined && parts[1].length > 0) {
    const vtRaw = Number(parts[1]);
    if (Number.isFinite(vtRaw) && vtRaw !== 0) {
      const resolved = resolveObjIndex(vtRaw, vtCount);
      if (resolved >= 0 && resolved < vtCount) vt = resolved;
    }
  }

  let vn = -1;
  if (parts[2] !== undefined && parts[2].length > 0) {
    const vnRaw = Number(parts[2]);
    if (Number.isFinite(vnRaw) && vnRaw !== 0) {
      const resolved = resolveObjIndex(vnRaw, vnCount);
      if (resolved >= 0 && resolved < vnCount) vn = resolved;
    }
  }

  return { v, vt, vn };
}

/** Parses a Wavefront `.obj` text into objects and indexed material primitives. */
export function parseObjText(text: string): ParsedObjData {
  const srcPositions: number[] = [];
  const srcColors: (readonly [number, number, number] | undefined)[] = [];
  const srcNormals: number[] = [];
  const srcUvs: number[] = [];
  const mtlLibs: string[] = [];

  interface ObjectBuilder {
    readonly name: string;
    readonly primitives: Map<string, PrimitiveBuilder>;
  }

  const objects: ObjectBuilder[] = [];
  let currentObj: ObjectBuilder | null = null;
  let currentMaterial = '';

  const ensureObject = (name?: string): ObjectBuilder => {
    if (currentObj && name === undefined) return currentObj;
    const objName = name && name.length > 0 ? name : `object_${objects.length}`;
    const next: ObjectBuilder = { name: objName, primitives: new Map() };
    objects.push(next);
    currentObj = next;
    return next;
  };

  const getPrimitive = (obj: ObjectBuilder, matName: string): PrimitiveBuilder => {
    let prim = obj.primitives.get(matName);
    if (!prim) {
      prim = createPrimitiveBuilder(matName);
      obj.primitives.set(matName, prim);
    }
    return prim;
  };

  const pushVertex = (
    prim: PrimitiveBuilder,
    corner: FaceCorner,
    fallbackNx: number,
    fallbackNy: number,
    fallbackNz: number
  ): number => {
    const useCache = corner.vn >= 0;
    const cacheKey = useCache ? `${corner.v}/${corner.vt}/${corner.vn}` : '';
    if (useCache) {
      const existing = prim.vertexCache.get(cacheKey);
      if (existing !== undefined) return existing;
    }

    const idx = prim.positions.length / 3;
    const px = srcPositions[corner.v * 3] ?? 0;
    const py = srcPositions[corner.v * 3 + 1] ?? 0;
    const pz = srcPositions[corner.v * 3 + 2] ?? 0;
    prim.positions.push(px, py, pz);

    if (px < prim.minX) prim.minX = px;
    if (py < prim.minY) prim.minY = py;
    if (pz < prim.minZ) prim.minZ = pz;
    if (px > prim.maxX) prim.maxX = px;
    if (py > prim.maxY) prim.maxY = py;
    if (pz > prim.maxZ) prim.maxZ = pz;

    if (corner.vn >= 0) {
      prim.normals.push(
        srcNormals[corner.vn * 3] ?? 0,
        srcNormals[corner.vn * 3 + 1] ?? 1,
        srcNormals[corner.vn * 3 + 2] ?? 0
      );
    } else {
      prim.normals.push(fallbackNx, fallbackNy, fallbackNz);
    }

    if (corner.vt >= 0) {
      prim.hasUvs = true;
      prim.uvs.push(srcUvs[corner.vt * 2] ?? 0, srcUvs[corner.vt * 2 + 1] ?? 0);
    } else {
      prim.uvs.push(0, 0);
    }

    const col = srcColors[corner.v];
    if (col) {
      prim.hasColors = true;
      prim.colors.push(col[0], col[1], col[2], 1);
    } else {
      prim.colors.push(1, 1, 1, 1);
    }

    if (useCache) {
      prim.vertexCache.set(cacheKey, idx);
    }
    return idx;
  };

  const lines = text.split(/\r?\n/);
  for (const rawLine of lines) {
    const commentIdx = rawLine.indexOf('#');
    const line = (commentIdx >= 0 ? rawLine.slice(0, commentIdx) : rawLine).trim();
    if (!line) continue;

    const spaceIdx = line.search(/\s/);
    const keyword = spaceIdx >= 0 ? line.slice(0, spaceIdx) : line;
    const rest = spaceIdx >= 0 ? line.slice(spaceIdx + 1).trim() : '';

    switch (keyword) {
      case 'v': {
        const p = rest.split(/\s+/);
        const x = Number(p[0]);
        const y = Number(p[1]);
        const z = Number(p[2]);
        if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
          srcPositions.push(x, y, z);
          if (p.length >= 6) {
            const r = Number(p[3]);
            const g = Number(p[4]);
            const b = Number(p[5]);
            srcColors.push(
              Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)
                ? [clamp01(r), clamp01(g), clamp01(b)]
                : undefined
            );
          } else {
            srcColors.push(undefined);
          }
        }
        break;
      }
      case 'vn': {
        const p = rest.split(/\s+/);
        const x = Number(p[0]);
        const y = Number(p[1]);
        const z = Number(p[2]);
        if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
          const len = Math.hypot(x, y, z) || 1;
          srcNormals.push(x / len, y / len, z / len);
        }
        break;
      }
      case 'vt': {
        const p = rest.split(/\s+/);
        const u = Number(p[0]);
        const v = Number(p[1]);
        if (Number.isFinite(u) && Number.isFinite(v)) {
          // Flip V from OBJ bottom-left origin to WebGL/glTF top-left origin
          srcUvs.push(u, 1 - v);
        }
        break;
      }
      case 'o':
      case 'g': {
        ensureObject(rest || undefined);
        break;
      }
      case 'mtllib': {
        const lib = rest.trim().replace(/\\/g, '/');
        if (lib && !mtlLibs.includes(lib)) {
          mtlLibs.push(lib);
        }
        break;
      }
      case 'usemtl': {
        currentMaterial = rest.trim();
        break;
      }
      case 'f': {
        const tokens = rest.split(/\s+/);
        if (tokens.length < 3) break;
        const vCount = srcPositions.length / 3;
        const vtCount = srcUvs.length / 2;
        const vnCount = srcNormals.length / 3;

        const corners: FaceCorner[] = [];
        for (const tok of tokens) {
          const parsed = parseFaceCorner(tok, vCount, vtCount, vnCount);
          if (parsed) corners.push(parsed);
        }
        if (corners.length < 3) break;

        const obj = ensureObject();
        const prim = getPrimitive(obj, currentMaterial);

        const c0 = corners[0]!;
        for (let i = 1; i + 1 < corners.length; i++) {
          const c1 = corners[i]!;
          const c2 = corners[i + 1]!;

          let fnx = 0;
          let fny = 1;
          let fnz = 0;
          if (c0.vn < 0 || c1.vn < 0 || c2.vn < 0) {
            const x0 = srcPositions[c0.v * 3] ?? 0;
            const y0 = srcPositions[c0.v * 3 + 1] ?? 0;
            const z0 = srcPositions[c0.v * 3 + 2] ?? 0;
            const e1x = (srcPositions[c1.v * 3] ?? 0) - x0;
            const e1y = (srcPositions[c1.v * 3 + 1] ?? 0) - y0;
            const e1z = (srcPositions[c1.v * 3 + 2] ?? 0) - z0;
            const e2x = (srcPositions[c2.v * 3] ?? 0) - x0;
            const e2y = (srcPositions[c2.v * 3 + 1] ?? 0) - y0;
            const e2z = (srcPositions[c2.v * 3 + 2] ?? 0) - z0;
            const cx = e1y * e2z - e1z * e2y;
            const cy = e1z * e2x - e1x * e2z;
            const cz = e1x * e2y - e1y * e2x;
            const len = Math.hypot(cx, cy, cz);
            if (len > 1e-8) {
              fnx = cx / len;
              fny = cy / len;
              fnz = cz / len;
            }
          }

          const i0 = pushVertex(prim, c0, fnx, fny, fnz);
          const i1 = pushVertex(prim, c1, fnx, fny, fnz);
          const i2 = pushVertex(prim, c2, fnx, fny, fnz);
          prim.indices.push(i0, i1, i2);
        }
        break;
      }
      default:
        break;
    }
  }

  const finalizedObjects: ParsedObjObject[] = [];
  for (const obj of objects) {
    const prims: ParsedObjPrimitive[] = [];
    for (const pb of obj.primitives.values()) {
      if (pb.indices.length === 0 || !Number.isFinite(pb.minX)) continue;
      const vertCount = pb.positions.length / 3;
      const indices = vertCount > 65535 ? new Uint32Array(pb.indices) : new Uint16Array(pb.indices);
      prims.push({
        materialName: pb.materialName,
        positions: new Float32Array(pb.positions),
        normals: new Float32Array(pb.normals),
        ...(pb.hasUvs ? { uvs: new Float32Array(pb.uvs) } : {}),
        ...(pb.hasColors ? { colors: new Float32Array(pb.colors) } : {}),
        indices,
        min: [pb.minX, pb.minY, pb.minZ],
        max: [pb.maxX, pb.maxY, pb.maxZ],
      });
    }
    if (prims.length > 0) {
      finalizedObjects.push({ name: obj.name, primitives: prims });
    }
  }

  return { mtlLibs, objects: finalizedObjects };
}

/** Builds a `@pixi/3d` `Scene3DSource` from parsed OBJ geometry, MTL materials, and loaded textures. */
export function buildObjSceneSource(
  parsed: ParsedObjData,
  mtlMaterials: ReadonlyMap<string, ParsedMtlMaterial>,
  loadedTextures: ReadonlyMap<string, Texture>
): Scene3DSource {
  const nodes: Scene3DNode[] = [];
  const rootChildren: number[] = [];

  const descriptor: Scene3DDescriptor = {
    scenes: [{ name: 'Scene', children: rootChildren }],
    defaultScene: 0,
    nodes,
  };

  const source = new Scene3DSource(descriptor);

  const textureIndexByPath = new Map<string, number>();
  for (const [path, tex] of loadedTextures) {
    textureIndexByPath.set(path, source.textures.length);
    source.textures.push(tex);
    source.texture[path] = tex;
  }

  const materialIndexByName = new Map<string, number>();

  const getOrCreateMaterialIndex = (matName: string, hasVertexColors: boolean): number => {
    const key = `${matName}::${hasVertexColors ? 'vc' : 'novc'}`;
    const existing = materialIndexByName.get(key);
    if (existing !== undefined) return existing;

    const mtl = mtlMaterials.get(matName);
    const diffuseTex = mtl?.diffuseMap ? loadedTextures.get(mtl.diffuseMap) : undefined;
    const normalTex = mtl?.normalMap ? loadedTextures.get(mtl.normalMap) : undefined;
    const emissiveTex = mtl?.emissiveMap ? loadedTextures.get(mtl.emissiveMap) : undefined;

    const alpha = mtl?.alpha ?? 1;
    const alphaMode: Material3DOptions['alphaMode'] =
      alpha < 0.99 ? 'blend' : mtl?.alphaMap ? 'mask' : 'opaque';

    const hasEmissiveColor =
      mtl !== undefined &&
      (mtl.emissiveColor[0] > 1e-4 || mtl.emissiveColor[1] > 1e-4 || mtl.emissiveColor[2] > 1e-4);

    const options: Material3DOptions = {
      label: matName || 'default',
      baseColor: mtl ? rgbFloatsToHex(mtl.baseColor) : 0xffffff,
      alpha,
      alphaMode,
      roughness: mtl?.roughness ?? 0.9,
      metallic: mtl?.metallic ?? 0,
      vertexColors: hasVertexColors,
      ...(diffuseTex ? { baseColorTexture: diffuseTex } : {}),
      ...(normalTex ? { normalTexture: normalTex, normalScale: mtl?.normalScale ?? 1 } : {}),
      ...(hasEmissiveColor || emissiveTex
        ? {
            emissive: {
              color: mtl ? rgbFloatsToHex(mtl.emissiveColor) : 0xffffff,
              strength: 1,
              ...(emissiveTex ? { texture: emissiveTex } : {}),
            },
          }
        : {}),
    };

    const mat = new Material3D(options);
    const idx = source.materials.length;
    source.materials.push(mat);
    if (matName) {
      source.material[matName] = mat;
    }
    materialIndexByName.set(key, idx);
    return idx;
  };

  for (const obj of parsed.objects) {
    const meshIdx = source.geometries.length;
    const geos: Geometry3D[] = [];
    const matIndices: number[] = [];

    for (const prim of obj.primitives) {
      const geo = new Geometry3D({
        positions: prim.positions,
        normals: prim.normals,
        ...(prim.uvs ? { uvs: prim.uvs } : {}),
        ...(prim.colors ? { colors: prim.colors } : {}),
        indices: prim.indices,
        bounds3D: new Box(
          new Vector3(prim.min[0], prim.min[1], prim.min[2]),
          new Vector3(prim.max[0], prim.max[1], prim.max[2])
        ),
        topology: 'triangle-list',
      });
      geos.push(geo);
      matIndices.push(getOrCreateMaterialIndex(prim.materialName, prim.colors !== undefined));
    }

    source.geometries.push(geos);
    if (obj.name && geos[0]) {
      source.geometry[obj.name] = geos[0];
    }

    const nodeIdx = nodes.length;
    nodes.push({
      label: obj.name || `node_${nodeIdx}`,
      children: [],
      geometry: meshIdx,
      materials: matIndices,
    });
    rootChildren.push(nodeIdx);
  }

  return source;
}

function resolveRelativeUrl(basePath: string, relPath: string): string {
  const clean = relPath.replace(/\\/g, '/').replace(/^\.\//, '');
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(clean) || clean.startsWith('data:')) {
    return clean;
  }
  return basePath + clean;
}

/** PixiJS `Assets` LoaderParser for `.obj` models (with companion `.mtl` and textures). */
export const loadObj: LoaderParser<Scene3DSource> = {
  extension: {
    type: ExtensionType.LoadParser,
    name: 'loadObj',
  },
  id: 'obj',
  // Pixi's current parser registry still indexes the legacy name as well as id.
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- Required until Pixi's registry stops indexing name.
  name: 'loadObj',

  test(url: string): boolean {
    return checkDataUrl(url, 'model/obj') || checkExtension(url, '.obj');
  },

  async load(url: string, _resolvedAsset, loader?: Loader): Promise<Scene3DSource> {
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Failed to fetch OBJ model (${res.status}): ${url}`);
    }
    const objText = await res.text();
    const parsed = parseObjText(objText);
    const basePath = url.substring(0, url.lastIndexOf('/') + 1);

    // Fetch all referenced .mtl files (gracefully ignore missing MTLs)
    const mtlMaterials = new Map<string, ParsedMtlMaterial>();
    for (const mtlLib of parsed.mtlLibs) {
      try {
        const mtlUrl = resolveRelativeUrl(basePath, mtlLib);
        const mtlRes = await fetch(mtlUrl);
        if (!mtlRes.ok) continue;
        const mtlText = await mtlRes.text();
        for (const [name, mat] of parseMtlText(mtlText)) {
          mtlMaterials.set(name, mat);
        }
      } catch {
        // Missing or unreadable MTL falls back to default materials
      }
    }

    // Collect unique texture paths referenced by materials
    const texturePaths = new Set<string>();
    for (const mat of mtlMaterials.values()) {
      if (mat.diffuseMap) texturePaths.add(mat.diffuseMap);
      if (mat.normalMap) texturePaths.add(mat.normalMap);
      if (mat.emissiveMap) texturePaths.add(mat.emissiveMap);
    }

    const loadedTextures = new Map<string, Texture>();
    const imageUrls: string[] = [];
    if (loader && texturePaths.size > 0) {
      await Promise.all(
        Array.from(texturePaths).map(async (relPath) => {
          const texUrl = resolveRelativeUrl(basePath, relPath);
          try {
            const tex = await loader.load<Texture>({ src: texUrl, parser: 'texture' });
            loadedTextures.set(relPath, tex);
            imageUrls.push(texUrl);
          } catch {
            // Gracefully fall back to untextured material if a texture is missing
          }
        })
      );
    }

    const source = buildObjSceneSource(parsed, mtlMaterials, loadedTextures);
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
