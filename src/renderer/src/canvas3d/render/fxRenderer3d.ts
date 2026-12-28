import {
  type Camera3D,
  Container3D,
  FlatMaterial,
  Geometry3D,
  Matrix4,
  Mesh3D,
  type ShaderBit,
  srgbToLinear,
} from '@pixi/3d';
import { ImageSource, Texture } from 'pixi.js';
import { type Point, WORLD_UNITS_PER_CELL } from '../../../../shared/protocol';
import {
  drawFxShape,
  type FxLayerKind,
  type FxPlane,
  type FxShape,
  type FxSink3d,
  type FxStamp3d,
  type FxVectorLayer,
} from '../../canvas/fx-brush';
import { TILE_SIZE_METERS } from '../terrain/constants';

const TAU = Math.PI * 2;
const GROUND_OFFSET = 0.07;
const ATLAS_SIZE = 256;
const QUADRANT_SIZE = 128;
const UV_PAD = 1 / ATLAS_SIZE;
const DOT_SEGMENTS = 12;
const RING_SEGMENTS = 48;

const ATLAS_UV: Record<FxShape, readonly [u0: number, v0: number, u1: number, v1: number]> = {
  glow: [UV_PAD, UV_PAD, 0.5 - UV_PAD, 0.5 - UV_PAD],
  streak: [0.5 + UV_PAD, UV_PAD, 1 - UV_PAD, 0.5 - UV_PAD],
  puff: [UV_PAD, 0.5 + UV_PAD, 0.5 - UV_PAD, 1 - UV_PAD],
  ring: [0.5 + UV_PAD, 0.5 + UV_PAD, 1 - UV_PAD, 1 - UV_PAD],
};

/**
 * ShaderBit that clips 3D combat/spell FX outside the player's current vision mask
 * (while keeping GM overview unobstructed).
 */
export const fxVisionClipBit: ShaderBit = {
  name: 'vttFxVisionClip3d',
  textures: ['visionMask'],
  bindings: {
    material: {
      /** `(worldWidthMeters, worldLengthMeters, enabled [0|1], isGmOverview [0|1])`. */
      uVisionBounds: 'vec4<f32>',
    },
  },
  gl: {
    fragment: {
      material: /* glsl */ `
{
  vec2 visionExtent = max(material.uVisionBounds.xy, vec2(0.001));
  vec2 visionUv = clamp(vPosition.xz / visionExtent, 0.0, 1.0);
  vec4 visionSample = sampleVisionMask(visionUv);
  if (material.uVisionBounds.z > 0.5 && material.uVisionBounds.w < 0.5) {
    float clip = smoothstep(0.04, 0.25, visionSample.g);
    if (clip <= 0.001) discard;
    alpha *= clip;
  }
}`,
    },
  },
  gpu: {
    fragment: {
      material: /* wgsl */ `
{
  let visionExtent = max(material.uVisionBounds.xy, vec2<f32>(0.001));
  let visionUv = clamp(input.vPosition.xz / visionExtent, vec2<f32>(0.0), vec2<f32>(1.0));
  let visionSample = sampleVisionMask(visionUv);
  if (material.uVisionBounds.z > 0.5 && material.uVisionBounds.w < 0.5) {
    let clip = smoothstep(0.04, 0.25, visionSample.g);
    if (clip <= 0.001) { discard; }
    alpha *= clip;
  }
}`,
    },
  },
};

export interface FxRenderer3dOptions {
  parent: Container3D;
  camera: Camera3D;
  sampleGroundY: (worldX: number, worldZ: number) => number;
  tileSizeMeters?: number;
}

export interface FxDebugMeshCounts {
  hazeQuads: number;
  inkTris: number;
  lightQuads: number;
  shineTris: number;
}

function buildSequentialIndices(capacityVerts: number): Uint16Array | Uint32Array {
  const indices = capacityVerts > 65535 ? new Uint32Array(capacityVerts) : new Uint16Array(capacityVerts);
  for (let i = 0; i < capacityVerts; i++) {
    indices[i] = i;
  }
  return indices;
}

function createFxAtlasTexture(): Texture {
  if (typeof document === 'undefined') return Texture.WHITE;
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_SIZE;
  canvas.height = ATLAS_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Texture.WHITE;

  const quadrants: readonly (readonly [FxShape, number, number])[] = [
    ['glow', 0, 0],
    ['streak', QUADRANT_SIZE, 0],
    ['puff', 0, QUADRANT_SIZE],
    ['ring', QUADRANT_SIZE, QUADRANT_SIZE],
  ];
  for (const [shape, qx, qy] of quadrants) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(qx, qy, QUADRANT_SIZE, QUADRANT_SIZE);
    ctx.clip();
    ctx.translate(qx, qy);
    drawFxShape(ctx, shape, QUADRANT_SIZE);
    ctx.restore();
  }
  return new Texture({ source: new ImageSource({ resource: canvas }) });
}

function createFxMaterial(texture: Texture, blendMode: 'normal' | 'add'): FlatMaterial {
  const material = new FlatMaterial({
    baseColorTexture: texture,
    textures: { visionMask: Texture.WHITE },
    alphaMode: 'blend',
    vertexColors: true,
    doubleSided: true,
    fog: false,
    extraBits: [fxVisionClipBit],
  });
  material.state.blendMode = blendMode;
  material.state.depthTest = true;
  material.state.depthMask = false;
  const dataRecord = material.data as unknown as Record<string, unknown>;
  if ('uVisionBounds' in dataRecord) {
    dataRecord['uVisionBounds'] = [1, 1, 0, 0];
  }
  return material;
}

class DynamicFxBuffer {
  readonly mesh: Mesh3D;
  private readonly parent: Container3D;
  private gpuCapacityVerts: number;
  private activeVerts = 0;

  private scratchCapVerts: number;
  private posScratch: Float32Array;
  private uvScratch: Float32Array;
  private colScratch: Float32Array;
  private pendingVerts = 0;

  constructor(
    material: FlatMaterial,
    parent: Container3D,
    label: string,
    initialCapacityVerts = 192,
  ) {
    this.parent = parent;
    const cap = Math.max(3, initialCapacityVerts);
    this.gpuCapacityVerts = cap;
    this.scratchCapVerts = cap;
    this.posScratch = new Float32Array(cap * 3);
    this.uvScratch = new Float32Array(cap * 2);
    this.colScratch = new Float32Array(cap * 4);

    const geometry = this.allocateGeometry(cap, 0);
    this.mesh = new Mesh3D({
      geometry,
      material,
      castShadow: false,
      receiveShadow: false,
      visible: false,
      label,
    });
    parent.addChild(this.mesh);
  }

  private allocateGeometry(capacityVerts: number, activeVerts: number): Geometry3D {
    const geometry = new Geometry3D({
      positions: new Float32Array(capacityVerts * 3),
      uvs: new Float32Array(capacityVerts * 2),
      colors: new Float32Array(capacityVerts * 4),
      indices: buildSequentialIndices(capacityVerts),
      indexCount: Math.max(3, activeVerts),
      topology: 'triangle-list',
      dynamic: true,
    });
    if (activeVerts === 0) {
      geometry.indexCount = 0;
    }
    return geometry;
  }

  get activeVertexCount(): number {
    return this.activeVerts;
  }

  get pendingVertexCount(): number {
    return this.pendingVerts;
  }

  reset(): void {
    this.pendingVerts = 0;
  }

  private ensureScratch(extraVerts: number): void {
    const needed = this.pendingVerts + extraVerts;
    if (needed <= this.scratchCapVerts) return;
    let next = this.scratchCapVerts;
    while (next < needed) next *= 2;
    const nextPos = new Float32Array(next * 3);
    const nextUv = new Float32Array(next * 2);
    const nextCol = new Float32Array(next * 4);
    nextPos.set(this.posScratch.subarray(0, this.pendingVerts * 3));
    nextUv.set(this.uvScratch.subarray(0, this.pendingVerts * 2));
    nextCol.set(this.colScratch.subarray(0, this.pendingVerts * 4));
    this.posScratch = nextPos;
    this.uvScratch = nextUv;
    this.colScratch = nextCol;
    this.scratchCapVerts = next;
  }

  private writeVertex(
    idx: number,
    x: number, y: number, z: number,
    u: number, v: number,
    r: number, g: number, b: number, a: number,
  ): void {
    const p = idx * 3;
    this.posScratch[p] = x;
    this.posScratch[p + 1] = y;
    this.posScratch[p + 2] = z;
    const t = idx * 2;
    this.uvScratch[t] = u;
    this.uvScratch[t + 1] = v;
    const c = idx * 4;
    this.colScratch[c] = r;
    this.colScratch[c + 1] = g;
    this.colScratch[c + 2] = b;
    this.colScratch[c + 3] = a;
  }

  pushSolidTriangle(
    x0: number, y0: number, z0: number,
    x1: number, y1: number, z1: number,
    x2: number, y2: number, z2: number,
    r: number, g: number, b: number, a: number,
  ): void {
    this.ensureScratch(3);
    const base = this.pendingVerts;
    this.writeVertex(base, x0, y0, z0, 0.5, 0.5, r, g, b, a);
    this.writeVertex(base + 1, x1, y1, z1, 0.5, 0.5, r, g, b, a);
    this.writeVertex(base + 2, x2, y2, z2, 0.5, 0.5, r, g, b, a);
    this.pendingVerts = base + 3;
  }

  pushSolidQuad(
    x0: number, y0: number, z0: number,
    x1: number, y1: number, z1: number,
    x2: number, y2: number, z2: number,
    x3: number, y3: number, z3: number,
    r: number, g: number, b: number, a: number,
  ): void {
    this.ensureScratch(6);
    const base = this.pendingVerts;
    this.writeVertex(base, x0, y0, z0, 0.5, 0.5, r, g, b, a);
    this.writeVertex(base + 1, x1, y1, z1, 0.5, 0.5, r, g, b, a);
    this.writeVertex(base + 2, x2, y2, z2, 0.5, 0.5, r, g, b, a);
    this.writeVertex(base + 3, x0, y0, z0, 0.5, 0.5, r, g, b, a);
    this.writeVertex(base + 4, x2, y2, z2, 0.5, 0.5, r, g, b, a);
    this.writeVertex(base + 5, x3, y3, z3, 0.5, 0.5, r, g, b, a);
    this.pendingVerts = base + 6;
  }

  pushTexturedQuad(
    x0: number, y0: number, z0: number, u0: number, v0: number,
    x1: number, y1: number, z1: number, u1: number, v1: number,
    x2: number, y2: number, z2: number, u2: number, v2: number,
    x3: number, y3: number, z3: number, u3: number, v3: number,
    r: number, g: number, b: number, a: number,
  ): void {
    this.ensureScratch(6);
    const base = this.pendingVerts;
    this.writeVertex(base, x0, y0, z0, u0, v0, r, g, b, a);
    this.writeVertex(base + 1, x1, y1, z1, u1, v1, r, g, b, a);
    this.writeVertex(base + 2, x2, y2, z2, u2, v2, r, g, b, a);
    this.writeVertex(base + 3, x0, y0, z0, u0, v0, r, g, b, a);
    this.writeVertex(base + 4, x2, y2, z2, u2, v2, r, g, b, a);
    this.writeVertex(base + 5, x3, y3, z3, u3, v3, r, g, b, a);
    this.pendingVerts = base + 6;
  }

  flush(): void {
    const count = this.pendingVerts;
    if (count < 3) {
      this.mesh.visible = false;
      if (this.activeVerts !== 0) {
        this.mesh.geometry.indexCount = 0;
        this.activeVerts = 0;
        this.mesh.invalidate();
      }
      return;
    }

    const posSlice = this.posScratch.subarray(0, count * 3);
    const uvSlice = this.uvScratch.subarray(0, count * 2);
    const colSlice = this.colScratch.subarray(0, count * 4);

    if (count > this.gpuCapacityVerts) {
      let nextCap = this.gpuCapacityVerts;
      while (nextCap < count) nextCap *= 2;
      const nextGeo = this.allocateGeometry(nextCap, count);
      const posAttr = nextGeo.attributes.aPosition;
      const uvAttr = nextGeo.attributes.aUV;
      const colAttr = nextGeo.attributes.aColor;
      if (posAttr && uvAttr && colAttr) {
        (posAttr.buffer.data as Float32Array).set(posSlice);
        (uvAttr.buffer.data as Float32Array).set(uvSlice);
        (colAttr.buffer.data as Float32Array).set(colSlice);
        posAttr.buffer.update();
        uvAttr.buffer.update();
        colAttr.buffer.update();
      }
      const oldGeo = this.mesh.geometry;
      this.mesh.geometry = nextGeo;
      this.gpuCapacityVerts = nextCap;
      this.activeVerts = count;
      this.mesh.invalidate();
      this.mesh.visible = true;
      oldGeo.destroy(true);
      return;
    }

    const geo = this.mesh.geometry;
    const posAttr = geo.attributes.aPosition;
    const uvAttr = geo.attributes.aUV;
    const colAttr = geo.attributes.aColor;
    if (posAttr && uvAttr && colAttr) {
      (posAttr.buffer.data as Float32Array).set(posSlice);
      (uvAttr.buffer.data as Float32Array).set(uvSlice);
      (colAttr.buffer.data as Float32Array).set(colSlice);
      posAttr.buffer.update();
      uvAttr.buffer.update();
      colAttr.buffer.update();
    }
    if (count !== this.activeVerts) {
      geo.indexCount = count;
      this.activeVerts = count;
      this.mesh.invalidate();
    }
    this.mesh.visible = true;
  }

  destroy(): void {
    this.parent.removeChild(this.mesh);
    this.mesh.geometry.destroy(true);
    this.mesh.destroy();
  }
}

/**
 * Native `@pixi/3d` geometry backend for `FxBrush` / `CombatFx`.
 * Draws stamps, ribbons, patches, and discs directly in 3D world space with
 * hardware depth occlusion and vision-mask clipping.
 */
export class FxRenderer3d implements FxSink3d {
  readonly root = new Container3D({ label: 'combatFx3d' });

  private readonly parent: Container3D;
  private readonly camera: Camera3D;
  private readonly groundSampler: (worldX: number, worldZ: number) => number;
  private readonly metersPerUnit: number;
  private readonly atlasTexture: Texture;

  private readonly hazeMat: FlatMaterial;
  private readonly inkMat: FlatMaterial;
  private readonly lightMat: FlatMaterial;
  private readonly shineMat: FlatMaterial;
  private readonly materials: readonly FlatMaterial[];

  private readonly hazeQuads: DynamicFxBuffer;
  private readonly inkTris: DynamicFxBuffer;
  private readonly lightQuads: DynamicFxBuffer;
  private readonly shineTris: DynamicFxBuffer;

  private readonly cameraWorldMatrix = new Matrix4();
  private camRightX = 1;
  private camRightY = 0;
  private camRightZ = 0;
  private camUpX = 0;
  private camUpY = 1;
  private camUpZ = 0;
  private camPosX = 0;
  private camPosY = 10;
  private camPosZ = 10;

  private heightSampler: ((x: number, y: number) => number) | undefined;
  private destroyed = false;

  constructor(options: FxRenderer3dOptions) {
    this.parent = options.parent;
    this.camera = options.camera;
    this.groundSampler = options.sampleGroundY;
    this.metersPerUnit = (options.tileSizeMeters ?? TILE_SIZE_METERS) / WORLD_UNITS_PER_CELL;

    this.atlasTexture = createFxAtlasTexture();

    this.hazeMat = createFxMaterial(this.atlasTexture, 'normal');
    this.inkMat = createFxMaterial(Texture.WHITE, 'normal');
    this.lightMat = createFxMaterial(this.atlasTexture, 'add');
    this.shineMat = createFxMaterial(Texture.WHITE, 'add');
    this.materials = [this.hazeMat, this.inkMat, this.lightMat, this.shineMat];

    this.hazeQuads = new DynamicFxBuffer(this.hazeMat, this.root, 'fx_hazeQuads');
    this.inkTris = new DynamicFxBuffer(this.inkMat, this.root, 'fx_inkTris');
    this.lightQuads = new DynamicFxBuffer(this.lightMat, this.root, 'fx_lightQuads');
    this.shineTris = new DynamicFxBuffer(this.shineMat, this.root, 'fx_shineTris');

    this.parent.addChild(this.root);
  }

  get drawing(): boolean {
    return (
      this.hazeQuads.pendingVertexCount +
        this.inkTris.pendingVertexCount +
        this.lightQuads.pendingVertexCount +
        this.shineTris.pendingVertexCount >
      0
    );
  }

  getDebugMeshCounts(): FxDebugMeshCounts {
    return {
      hazeQuads: this.hazeQuads.activeVertexCount,
      inkTris: this.inkTris.activeVertexCount,
      lightQuads: this.lightQuads.activeVertexCount,
      shineTris: this.shineTris.activeVertexCount,
    };
  }

  setHeightSampler(sampler: ((x: number, y: number) => number) | undefined): void {
    this.heightSampler = sampler;
  }

  sampleGroundY(x: number, y: number): number {
    return this.groundSampler(x * this.metersPerUnit, y * this.metersPerUnit);
  }

  private sampleHeight(x: number, y: number, rise: number): number {
    const wx = x * this.metersPerUnit;
    const wz = y * this.metersPerUnit;
    const baseY = this.heightSampler ? this.heightSampler(x, y) : this.groundSampler(wx, wz) + GROUND_OFFSET;
    return baseY + rise * this.metersPerUnit;
  }

  begin(): void {
    if (this.destroyed) return;
    this.heightSampler = undefined;
    this.hazeQuads.reset();
    this.inkTris.reset();
    this.lightQuads.reset();
    this.shineTris.reset();
    this.captureCameraBasis();
  }

  end(): void {
    if (this.destroyed) return;
    this.hazeQuads.flush();
    this.inkTris.flush();
    this.lightQuads.flush();
    this.shineTris.flush();
  }

  private captureCameraBasis(): void {
    const m = this.camera.getGlobalTransform(this.cameraWorldMatrix).elements;
    const rx = m[0];
    const ry = m[1] ?? 0;
    const rz = m[2] ?? 0;
    const rLen = Math.hypot(rx, ry, rz);
    if (rLen > 1e-6) {
      this.camRightX = rx / rLen;
      this.camRightY = ry / rLen;
      this.camRightZ = rz / rLen;
    } else {
      this.camRightX = 1;
      this.camRightY = 0;
      this.camRightZ = 0;
    }

    const ux = m[4] ?? 0;
    const uy = m[5] ?? 1;
    const uz = m[6] ?? 0;
    const uLen = Math.hypot(ux, uy, uz);
    if (uLen > 1e-6) {
      this.camUpX = ux / uLen;
      this.camUpY = uy / uLen;
      this.camUpZ = uz / uLen;
    } else {
      this.camUpX = 0;
      this.camUpY = 1;
      this.camUpZ = 0;
    }

    const px = m[12] ?? 0;
    const py = m[13] ?? 0;
    const pz = m[14] ?? 0;
    if (px === 0 && py === 0 && pz === 0) {
      this.camPosX = this.camera.position.x;
      this.camPosY = this.camera.position.y;
      this.camPosZ = this.camera.position.z;
    } else {
      this.camPosX = px;
      this.camPosY = py;
      this.camPosZ = pz;
    }
  }

  stamp(layer: FxLayerKind, shape: FxShape, mark: FxStamp3d): void {
    if (this.destroyed || mark.alpha <= 0.004 || mark.width <= 0 || mark.height <= 0) return;
    const buf = layer === 'haze' ? this.hazeQuads : this.lightQuads;
    const wx = mark.x * this.metersPerUnit;
    const wz = mark.y * this.metersPerUnit;
    let wy = this.sampleHeight(mark.x, mark.y, mark.rise);
    const hw = mark.width * this.metersPerUnit * 0.5;
    const hh = mark.height * this.metersPerUnit * 0.5;

    if (shape === 'puff' && mark.plane === 'ground') {
      // Keep billowing smoke billboards sitting above the floor instead of slicing flat through it.
      const minY = this.groundSampler(wx, wz) + GROUND_OFFSET + hh * Math.abs(this.camUpY) * 0.72;
      if (wy < minY) wy = minY;
    }

    let ux: number;
    let uy: number;
    let uz: number;
    let vx: number;
    let vy: number;
    let vz: number;

    if (
      (shape === 'ring' && !mark.upright) ||
      (mark.plane === 'ground' && !mark.upright && shape !== 'glow' && shape !== 'puff')
    ) {
      const cos = Math.cos(mark.angle);
      const sin = Math.sin(mark.angle);
      ux = cos;
      uy = 0;
      uz = sin;
      vx = -sin;
      vy = 0;
      vz = cos;
    } else if (mark.upright && Math.abs(mark.angle - Math.PI / 2) < 0.05) {
      ux = 0;
      uy = 1;
      uz = 0;
      const horizLen = Math.hypot(this.camRightX, this.camRightZ);
      if (horizLen > 1e-5) {
        vx = this.camRightX / horizLen;
        vy = 0;
        vz = this.camRightZ / horizLen;
      } else {
        vx = 1;
        vy = 0;
        vz = 0;
      }
    } else if (shape === 'streak' && !mark.upright) {
      const tx = Math.cos(mark.angle);
      const tz = Math.sin(mark.angle);
      const toCamX = this.camPosX - wx;
      const toCamY = this.camPosY - wy;
      const toCamZ = this.camPosZ - wz;
      // cross(T, camPos - center) with T = (tx, 0, tz)
      let nx = -tz * toCamY;
      let ny = tz * toCamX - tx * toCamZ;
      let nz = tx * toCamY;
      const nLen = Math.hypot(nx, ny, nz);
      if (nLen > 1e-5) {
        nx /= nLen;
        ny /= nLen;
        nz /= nLen;
      } else {
        nx = -tz;
        ny = 0;
        nz = tx;
      }
      ux = tx;
      uy = 0;
      uz = tz;
      vx = nx;
      vy = ny;
      vz = nz;
    } else {
      const cos = Math.cos(-mark.angle);
      const sin = Math.sin(-mark.angle);
      ux = this.camRightX * cos + this.camUpX * sin;
      uy = this.camRightY * cos + this.camUpY * sin;
      uz = this.camRightZ * cos + this.camUpZ * sin;
      vx = -this.camRightX * sin + this.camUpX * cos;
      vy = -this.camRightY * sin + this.camUpY * cos;
      vz = -this.camRightZ * sin + this.camUpZ * cos;
    }

    const r = srgbToLinear(((mark.color >> 16) & 0xff) / 255);
    const g = srgbToLinear(((mark.color >> 8) & 0xff) / 255);
    const b = srgbToLinear((mark.color & 0xff) / 255);
    const a = Math.min(1, mark.alpha);
    const [u0, v0, u1, v1] = ATLAS_UV[shape];

    const hux = ux * hw;
    const huy = uy * hw;
    const huz = uz * hw;
    const hvx = vx * hh;
    const hvy = vy * hh;
    const hvz = vz * hh;

    buf.pushTexturedQuad(
      wx - hux - hvx, wy - huy - hvy, wz - huz - hvz, u0, v1,
      wx + hux - hvx, wy + huy - hvy, wz + huz - hvz, u1, v1,
      wx + hux + hvx, wy + huy + hvy, wz + huz + hvz, u1, v0,
      wx - hux + hvx, wy - huy + hvy, wz - huz + hvz, u0, v0,
      r, g, b, a,
    );
  }

  ribbon(
    layer: FxVectorLayer,
    path: readonly Point[],
    rise: number,
    plane: FxPlane,
    color: number,
    width: (u: number) => number,
    alpha: (u: number) => number,
  ): void {
    const last = path.length - 1;
    if (this.destroyed || last < 1) return;

    const buf = layer === 'shine' ? this.shineTris : this.inkTris;
    const r = srgbToLinear(((color >> 16) & 0xff) / 255);
    const g = srgbToLinear(((color >> 8) & 0xff) / 255);
    const b = srgbToLinear((color & 0xff) / 255);

    const ptsX = new Float64Array(path.length);
    const ptsY = new Float64Array(path.length);
    const ptsZ = new Float64Array(path.length);
    for (let i = 0; i < path.length; i++) {
      const pt = path[i];
      if (!pt) continue;
      ptsX[i] = pt.x * this.metersPerUnit;
      ptsY[i] = this.sampleHeight(pt.x, pt.y, rise);
      ptsZ[i] = pt.y * this.metersPerUnit;
    }

    const first = path[0];
    const end = path[last];
    const closed =
      last >= 2 &&
      first !== undefined &&
      end !== undefined &&
      Math.hypot(first.x - end.x, first.y - end.y) < 0.01;

    const leftX = new Float64Array(path.length);
    const leftY = new Float64Array(path.length);
    const leftZ = new Float64Array(path.length);
    const rightX = new Float64Array(path.length);
    const rightY = new Float64Array(path.length);
    const rightZ = new Float64Array(path.length);
    const halfW = new Float64Array(path.length);

    for (let i = 0; i < path.length; i++) {
      const prevIdx = i > 0 ? i - 1 : closed ? last - 1 : 0;
      const nextIdx = i < last ? i + 1 : closed ? 1 : last;
      const px = ptsX[i] ?? 0;
      const py = ptsY[i] ?? 0;
      const pz = ptsZ[i] ?? 0;
      const tx = (ptsX[nextIdx] ?? px) - (ptsX[prevIdx] ?? px);
      const ty = (ptsY[nextIdx] ?? py) - (ptsY[prevIdx] ?? py);
      const tz = (ptsZ[nextIdx] ?? pz) - (ptsZ[prevIdx] ?? pz);

      const hw = Math.max(0, width(i / last) * this.metersPerUnit * 0.5);
      halfW[i] = hw;

      let nx: number;
      let ny: number;
      let nz: number;
      if (plane === 'ground') {
        const xzLen = Math.hypot(tx, tz);
        if (xzLen > 1e-6) {
          nx = -tz / xzLen;
          ny = 0;
          nz = tx / xzLen;
        } else {
          nx = 1;
          ny = 0;
          nz = 0;
        }
      } else {
        const toCamX = this.camPosX - px;
        const toCamY = this.camPosY - py;
        const toCamZ = this.camPosZ - pz;
        nx = ty * toCamZ - tz * toCamY;
        ny = tz * toCamX - tx * toCamZ;
        nz = tx * toCamY - ty * toCamX;
        const nLen = Math.hypot(nx, ny, nz);
        if (nLen > 1e-6) {
          nx /= nLen;
          ny /= nLen;
          nz /= nLen;
        } else {
          const xzLen = Math.hypot(tx, tz);
          if (xzLen > 1e-6) {
            nx = -tz / xzLen;
            ny = 0;
            nz = tx / xzLen;
          } else {
            nx = 1;
            ny = 0;
            nz = 0;
          }
        }
      }

      leftX[i] = px + nx * hw;
      leftY[i] = py + ny * hw;
      leftZ[i] = pz + nz * hw;
      rightX[i] = px - nx * hw;
      rightY[i] = py - ny * hw;
      rightZ[i] = pz - nz * hw;
    }

    for (let i = 0; i < last; i++) {
      const segAlpha = Math.min(1, alpha((i + 0.5) / last));
      if (segAlpha <= 0.004) continue;
      if ((halfW[i] ?? 0) <= 0 && (halfW[i + 1] ?? 0) <= 0) continue;
      buf.pushSolidQuad(
        leftX[i] ?? 0, leftY[i] ?? 0, leftZ[i] ?? 0,
        leftX[i + 1] ?? 0, leftY[i + 1] ?? 0, leftZ[i + 1] ?? 0,
        rightX[i + 1] ?? 0, rightY[i + 1] ?? 0, rightZ[i + 1] ?? 0,
        rightX[i] ?? 0, rightY[i] ?? 0, rightZ[i] ?? 0,
        r, g, b, segAlpha,
      );
    }
  }

  patch(points: readonly Point[], rise: number, _plane: FxPlane, color: number, alpha: number): void {
    if (this.destroyed || points.length < 3 || alpha <= 0.004) return;
    let uniqueCount = points.length;
    const first = points[0];
    const last = points[uniqueCount - 1];
    if (first && last && Math.hypot(first.x - last.x, first.y - last.y) < 1e-4) {
      uniqueCount -= 1;
    }
    if (uniqueCount < 3) return;

    const r = srgbToLinear(((color >> 16) & 0xff) / 255);
    const g = srgbToLinear(((color >> 8) & 0xff) / 255);
    const b = srgbToLinear((color & 0xff) / 255);
    const a = Math.min(1, alpha);

    let sumMapX = 0;
    let sumMapY = 0;
    const vx = new Float64Array(uniqueCount);
    const vy = new Float64Array(uniqueCount);
    const vz = new Float64Array(uniqueCount);

    for (let i = 0; i < uniqueCount; i++) {
      const pt = points[i];
      if (!pt) continue;
      sumMapX += pt.x;
      sumMapY += pt.y;
      vx[i] = pt.x * this.metersPerUnit;
      vy[i] = this.sampleHeight(pt.x, pt.y, rise);
      vz[i] = pt.y * this.metersPerUnit;
    }

    const meanMapX = sumMapX / uniqueCount;
    const meanMapY = sumMapY / uniqueCount;
    const cx = meanMapX * this.metersPerUnit;
    const cy = this.sampleHeight(meanMapX, meanMapY, rise);
    const cz = meanMapY * this.metersPerUnit;

    for (let i = 0; i < uniqueCount; i++) {
      const next = (i + 1) % uniqueCount;
      this.inkTris.pushSolidTriangle(
        cx, cy, cz,
        vx[i] ?? 0, vy[i] ?? 0, vz[i] ?? 0,
        vx[next] ?? 0, vy[next] ?? 0, vz[next] ?? 0,
        r, g, b, a,
      );
    }
  }

  dot(x: number, y: number, rise: number, plane: FxPlane, radius: number, color: number, alpha: number): void {
    if (this.destroyed || radius <= 0 || alpha <= 0.004) return;
    const cx = x * this.metersPerUnit;
    const cy = this.sampleHeight(x, y, rise);
    const cz = y * this.metersPerUnit;
    const rad = radius * this.metersPerUnit;

    const ux = plane === 'ground' ? 1 : this.camRightX;
    const uy = plane === 'ground' ? 0 : this.camRightY;
    const uz = plane === 'ground' ? 0 : this.camRightZ;
    const vx = plane === 'ground' ? 0 : this.camUpX;
    const vy = plane === 'ground' ? 0 : this.camUpY;
    const vz = plane === 'ground' ? 1 : this.camUpZ;

    const r = srgbToLinear(((color >> 16) & 0xff) / 255);
    const g = srgbToLinear(((color >> 8) & 0xff) / 255);
    const b = srgbToLinear((color & 0xff) / 255);
    const a = Math.min(1, alpha);

    for (let i = 0; i < DOT_SEGMENTS; i++) {
      const a0 = (i / DOT_SEGMENTS) * TAU;
      const a1 = ((i + 1) / DOT_SEGMENTS) * TAU;
      const c0 = Math.cos(a0) * rad;
      const s0 = Math.sin(a0) * rad;
      const c1 = Math.cos(a1) * rad;
      const s1 = Math.sin(a1) * rad;
      this.inkTris.pushSolidTriangle(
        cx, cy, cz,
        cx + ux * c0 + vx * s0, cy + uy * c0 + vy * s0, cz + uz * c0 + vz * s0,
        cx + ux * c1 + vx * s1, cy + uy * c1 + vy * s1, cz + uz * c1 + vz * s1,
        r, g, b, a,
      );
    }
  }

  ringStroke(
    layer: FxVectorLayer,
    x: number,
    y: number,
    rise: number,
    plane: FxPlane,
    radius: number,
    width: number,
    color: number,
    alpha: number,
  ): void {
    if (this.destroyed || radius <= 0 || width <= 0 || alpha <= 0.004) return;
    const pts: Point[] = [];
    for (let i = 0; i <= RING_SEGMENTS; i++) {
      const angle = (i / RING_SEGMENTS) * TAU;
      pts.push({ x: x + Math.cos(angle) * radius, y: y + Math.sin(angle) * radius });
    }
    this.ribbon(layer, pts, rise, plane, color, () => width, () => alpha);
  }

  strokeSegment(
    layer: FxVectorLayer,
    a: Point,
    b: Point,
    rise: number,
    plane: FxPlane,
    width: number,
    color: number,
    alpha: number,
  ): void {
    if (this.destroyed || width <= 0 || alpha <= 0.004) return;
    this.ribbon(layer, [a, b], rise, plane, color, () => width, () => alpha);
  }

  polygonOutline(
    layer: FxVectorLayer,
    points: readonly Point[],
    rise: number,
    plane: FxPlane,
    width: number,
    color: number,
    alpha: number,
  ): void {
    if (this.destroyed || points.length < 2 || width <= 0 || alpha <= 0.004) return;
    const first = points[0];
    const last = points[points.length - 1];
    const path =
      points.length >= 3 && first && last && Math.hypot(first.x - last.x, first.y - last.y) >= 1e-4
        ? [...points, first]
        : points;
    this.ribbon(layer, path, rise, plane, color, () => width, () => alpha);
  }

  setVisionMask(
    texture: Texture,
    worldWidthMeters: number,
    worldLengthMeters: number,
    enabled: boolean,
    isGmOverview: boolean,
  ): void {
    if (this.destroyed) return;
    for (const mat of this.materials) {
      const texRecord = mat.textures as unknown as Record<string, Texture | undefined>;
      if ('visionMask' in texRecord) {
        texRecord['visionMask'] = texture;
      }
      const dataRecord = mat.data as unknown as Record<string, unknown>;
      if ('uVisionBounds' in dataRecord) {
        dataRecord['uVisionBounds'] = [
          worldWidthMeters,
          worldLengthMeters,
          enabled ? 1 : 0,
          isGmOverview ? 1 : 0,
        ];
      }
      mat.update();
    }
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.hazeQuads.destroy();
    this.inkTris.destroy();
    this.lightQuads.destroy();
    this.shineTris.destroy();
    for (const mat of this.materials) {
      mat.destroy();
    }
    this.parent.removeChild(this.root);
    this.root.destroy();
    if (this.atlasTexture !== Texture.WHITE) {
      this.atlasTexture.destroy(true);
    }
  }
}
