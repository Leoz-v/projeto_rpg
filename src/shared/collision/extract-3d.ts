import { MAX_MAP_WALLS } from '../protocol/constants';
import { extractHeightfieldFromMapDoc } from './heightfield';
import type { MapLayer, WallKind, WallSegment } from './types';

/**
 * Extrator puro de paredes, portas, janelas e penhascos a partir do JSON de um mapa 3D (`VttMapDocument`),
 * sem dependências de Node, PixiJS ou `canvas3d` (notas 0081 e 0110).
 */

const TILE_SIZE_METERS = 1.5;
const DEG_TO_RAD = Math.PI / 180;

/** Metadados opcionais de um modelo 3D vindos do catálogo (`catalog-3d.ts`) para calcular o tamanho real em tiles. */
export interface WallAssetMetrics {
  readonly rawBounds?: readonly [number, number, number];
  readonly unitsPerTile?: number;
  readonly nominalWidthTiles?: number;
  readonly nominalLengthTiles?: number;
  readonly fitFootprint?: boolean;
  readonly anchor?: string;
  readonly category?: 'architecture' | 'nature' | 'prop' | 'creature' | 'fx';
  readonly assetKind?: string;
  readonly pack?: string;
  readonly name?: string;
}

export type WallAssetMetricsResolver = (key: string) => WallAssetMetrics | undefined;

interface RawSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  kind: WallKind;
  open: boolean;
  locked: boolean;
  layer: MapLayer;
  heightFeet?: number;
  source: 'baked_3d';
}

interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

interface Quat {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly w: number;
}

function deterministicUuid(index: number): string {
  const hex = Math.max(0, Math.floor(index)).toString(16).padStart(12, '0').slice(-12);
  return `00000000-0000-4000-8000-${hex}`;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function roundCoord(v: number): number {
  return Math.round(v * 1000) / 1000;
}

function multiplyQuat(a: Quat, b: Quat): Quat {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}

/** Mesmo quaternion intrínseco YXZ (`qY * qX * qZ`) usado em `canvas3d/render/propTransform.ts`. */
function buildPropQuat(rotXDeg: number, rotYDeg: number, rotZDeg: number): Quat {
  const hx = rotXDeg * DEG_TO_RAD * 0.5;
  const hy = rotYDeg * DEG_TO_RAD * 0.5;
  const hz = rotZDeg * DEG_TO_RAD * 0.5;

  const qy: Quat = { x: 0, y: Math.sin(hy), z: 0, w: Math.cos(hy) };
  const qx: Quat = { x: Math.sin(hx), y: 0, z: 0, w: Math.cos(hx) };
  const qz: Quat = { x: 0, y: 0, z: Math.sin(hz), w: Math.cos(hz) };

  return multiplyQuat(multiplyQuat(qy, qx), qz);
}

function rotateVec3(v: Vec3, q: Quat): Vec3 {
  const tx = 2 * (q.y * v.z - q.z * v.y);
  const ty = 2 * (q.z * v.x - q.x * v.z);
  const tz = 2 * (q.x * v.y - q.y * v.x);
  return {
    x: v.x + q.w * tx + (q.y * tz - q.z * ty),
    y: v.y + q.w * ty + (q.z * tx - q.x * tz),
    z: v.z + q.w * tz + (q.x * ty - q.y * tx),
  };
}

function isDecorOrNonWall(lowerKey: string): boolean {
  if (
    /wall_torch|wall_cresset|wall_lantern|wall_banner|castle_banner|pennon|sign|canopy|pipe|shutter|standing_torch|torch|brazier|lantern|lamp|campfire|hearth|fireplace/.test(
      lowerKey,
    )
  ) {
    return true;
  }
  if (
    /floor|slab|paving|flag|board|deck|stair|ramp|ladder|bridge|footbridge|race|sump|collar|lid|table|chair|stool|bench|bed|crate|barrel|chest|shelf|cabinet|tree|pine|oak|birch|willow|bush|shrub|rock|boulder|stump|log|mushroom|fungi|grass|flower|cave_mouth|finial|sill|windlass|doorstone|gatepost/.test(
      lowerKey,
    )
  ) {
    return true;
  }
  return false;
}

function classifyPropKind(lowerKey: string, metrics?: WallAssetMetrics): 'door' | 'window' | 'pillar' | 'wall' | null {
  if (isDecorOrNonWall(lowerKey)) return null;
  if (/doorway|archway|door_opening|open_arch/.test(lowerKey)) return null;
  if (/door|gate|penstock|grille|hatch/.test(lowerKey)) return 'door';
  if (/window|casement/.test(lowerKey)) return 'window';
  if (/pillar|column|pier|buttress/.test(lowerKey)) return 'pillar';
  if (/wall|curtain|parapet|headwall|retaining|spring_line|diagonal_bay|lime_bay|return|recess|keep|tower|drum|chamber|fence/.test(lowerKey)) {
    return 'wall';
  }
  const explicitKind = metrics?.assetKind?.trim().toUpperCase();
  if (explicitKind === 'DOOR') return 'door';
  if (explicitKind === 'WINDOW') return 'window';
  if (explicitKind === 'COLUMN') return 'pillar';
  if (explicitKind === 'WALL') return 'wall';
  return null;
}

function fallbackPropWidthTiles(lowerKey: string): number {
  const dim = /(?:^|[_.-])(\d+)x(\d+)(?:$|[_.-])/.exec(lowerKey);
  if (dim?.[1]) {
    const w = Number(dim[1]);
    if (w >= 1 && w <= 16) return w;
  }
  if (/retaining_wall|spring_line_wall|breached_wall|culvert_headwall|burial_recess|diagonal_bay|lime_bay|five_bar_gate|threshing_doors/.test(lowerKey)) {
    return 2;
  }
  return 1;
}

function readSerializedBoundsTiles(p: Record<string, unknown>): readonly [number, number, number] | null {
  const raw = p['boundsTiles'];
  if (!Array.isArray(raw) || raw.length < 3) return null;
  const x: unknown = raw[0];
  const y: unknown = raw[1];
  const z: unknown = raw[2];
  if (typeof x !== 'number' || typeof y !== 'number' || typeof z !== 'number') return null;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;
  if (x <= 0 && z <= 0) return null;
  return [Math.max(0.05, x), Math.max(0.05, y), Math.max(0.05, z)];
}

/**
 * Calcula as dimensões reais não rotacionadas `(wx, wy, wz)` em tiles a partir de `WallAssetMetrics`,
 * espelhando `computeModelBaseScales` de `canvas3d/render/modelScalePolicy.ts`.
 */
function computeBoundsTilesFromMetrics(
  lowerKey: string,
  kind: 'door' | 'window' | 'pillar' | 'wall',
  metrics: WallAssetMetrics,
  scalePolicy: string,
  scaleX: number,
  scaleY: number,
  scaleZ: number,
): readonly [number, number, number] | null {
  const rawBounds = metrics.rawBounds;
  if (!rawBounds) return null;
  const [bx, by, bz] = rawBounds;
  if (!Number.isFinite(bx) || !Number.isFinite(by) || !Number.isFinite(bz)) return null;
  const unitsPerTile = Math.max(0.001, metrics.unitsPerTile ?? 1);
  const wNom = Math.max(1, metrics.nominalWidthTiles ?? 1);
  const lNom = Math.max(1, metrics.nominalLengthTiles ?? 1);
  const isMultiTile = wNom > 1 || lNom > 1;

  const tileUnits =
    scalePolicy === 'tile_1_5m'
      ? TILE_SIZE_METERS
      : scalePolicy === 'metric_1_0m'
        ? 1.0
        : metrics.category === 'architecture' || metrics.category === 'nature' || isMultiTile
          ? TILE_SIZE_METERS
          : 1.0;

  const tileFactor = tileUnits / TILE_SIZE_METERS;
  const authored = tileFactor / unitsPerTile;

  const dWidth = Math.max(0, bx) / unitsPerTile;
  const dHeight = Math.max(0, by) / unitsPerTile;
  const dLength = Math.max(0, bz) / unitsPerTile;
  const validBounds = Math.max(dWidth, dLength) > 1e-5 && dHeight > 1e-5;

  const packLower = (metrics.pack ?? '').toLowerCase();
  const anchor = (metrics.anchor ?? 'BOUNDS_MIN').toUpperCase();
  const isAutoFit =
    packLower === 'chunkworld' ||
    lowerKey.includes('chunkworld') ||
    (!metrics.fitFootprint && anchor === 'BOUNDS_MIN' && Math.abs(unitsPerTile - 1) <= 1e-4);

  let baseX = authored;
  let baseY = authored;
  let baseZ = authored;

  if (!isAutoFit) {
    if (metrics.fitFootprint && validBounds) {
      baseX = authored * clamp(wNom / Math.max(1e-4, dWidth), 0.25, 8);
      baseZ = authored * clamp(lNom / Math.max(1e-4, dLength), 0.25, 8);
    }
  } else if (validBounds) {
    const targetW = kind === 'pillar' ? Math.min(wNom, 0.45) : Math.max(wNom, 0.9);
    const targetH = 1.5;
    const targetL = kind === 'pillar' ? Math.min(lNom, 0.45) : Math.max(lNom, 0.9);
    const sx = clamp(targetW / Math.max(1e-5, dWidth), 0.02, 80);
    const sy = clamp(targetH / Math.max(1e-5, dHeight), 0.02, 80);
    const sz = clamp(targetL / Math.max(1e-5, dLength), 0.02, 80);
    const uniform = Math.min(sx, sy, sz);
    baseX = authored * uniform;
    baseY = authored * uniform;
    baseZ = authored * uniform;
  }

  return [
    Math.max(0.05, bx * baseX * scaleX),
    Math.max(0.05, by * baseY * scaleY),
    Math.max(0.05, bz * baseZ * scaleZ),
  ];
}

function mergeCollinearSegments(segments: readonly RawSegment[]): RawSegment[] {
  const groups = new Map<string, RawSegment[]>();
  for (const seg of segments) {
    const k = `${seg.layer}|${seg.kind}|${seg.open ? '1' : '0'}|${seg.locked ? '1' : '0'}|${seg.source}`;
    const list = groups.get(k);
    if (list) list.push(seg);
    else groups.set(k, [seg]);
  }

  const out: RawSegment[] = [];
  for (const list of groups.values()) {
    interface LineSeg {
      ux: number;
      uy: number;
      nx: number;
      ny: number;
      d: number;
      minP: number;
      maxP: number;
      sample: RawSegment;
    }

    const lines: LineSeg[] = [];
    for (const s of list) {
      let dx = s.x2 - s.x1;
      let dy = s.y2 - s.y1;
      const len = Math.hypot(dx, dy);
      if (len < 0.05) continue;
      if (dx < -1e-5 || (Math.abs(dx) <= 1e-5 && dy < 0)) {
        dx = -dx;
        dy = -dy;
      }
      const ux = dx / len;
      const uy = dy / len;
      const nx = -uy;
      const ny = ux;
      const d = s.x1 * nx + s.y1 * ny;
      const p1 = s.x1 * ux + s.y1 * uy;
      const p2 = s.x2 * ux + s.y2 * uy;
      lines.push({
        ux,
        uy,
        nx,
        ny,
        d,
        minP: Math.min(p1, p2),
        maxP: Math.max(p1, p2),
        sample: s,
      });
    }

    const merged: LineSeg[] = [];
    // Ordena por direção e projeção para fundir sequencialmente.
    lines.sort((a, b) => a.d - b.d || a.minP - b.minP);

    for (const seg of lines) {
      let joined = false;
      for (const m of merged) {
        const cross = Math.abs(m.ux * seg.uy - m.uy * seg.ux);
        if (cross > 0.015) continue;
        const dot = m.ux * seg.ux + m.uy * seg.uy;
        if (dot < 0.99) continue;
        const perpDist = Math.abs(m.d - seg.d);
        if (perpDist > 0.08) continue;
        if (seg.maxP < m.minP - 0.12 || seg.minP > m.maxP + 0.12) continue;

        m.minP = Math.min(m.minP, seg.minP);
        m.maxP = Math.max(m.maxP, seg.maxP);
        joined = true;
        break;
      }
      if (!joined) merged.push({ ...seg });
    }

    for (const m of merged) {
      const cx = m.nx * m.d;
      const cy = m.ny * m.d;
      out.push({
        ...m.sample,
        x1: roundCoord(cx + m.ux * m.minP),
        y1: roundCoord(cy + m.uy * m.minP),
        x2: roundCoord(cx + m.ux * m.maxP),
        y2: roundCoord(cy + m.uy * m.maxP),
      });
    }
  }
  return out;
}

const CLIFF_THRESHOLD_UNITS = 192; // 7.5 ft de desnível entre tiles adjacentes

function extractTerrainCliffWalls(
  heights: readonly number[],
  holes: readonly number[],
  width: number,
  length: number,
  layer: MapLayer,
): RawSegment[] {
  const avgHeight = (tx: number, tz: number): number => {
    const stride = width + 1;
    return (
      ((heights[tz * stride + tx] ?? 0) +
        (heights[tz * stride + tx + 1] ?? 0) +
        (heights[(tz + 1) * stride + tx] ?? 0) +
        (heights[(tz + 1) * stride + tx + 1] ?? 0)) *
      0.25
    );
  };
  const isHole = (tx: number, tz: number): boolean => (holes[tz * width + tx] ?? 0) !== 0;

  const segs: RawSegment[] = [];
  for (let tz = 0; tz < length; tz++) {
    for (let tx = 0; tx < width; tx++) {
      if (isHole(tx, tz)) continue;
      const h = avgHeight(tx, tz);
      if (tx + 1 < width && !isHole(tx + 1, tz)) {
        const he = avgHeight(tx + 1, tz);
        if (Math.abs(h - he) >= CLIFF_THRESHOLD_UNITS) {
          segs.push({ x1: tx + 1, y1: tz, x2: tx + 1, y2: tz + 1, kind: 'terrain_wall', open: false, locked: false, layer, source: 'baked_3d' });
        }
      }
      if (tz + 1 < length && !isHole(tx, tz + 1)) {
        const hs = avgHeight(tx, tz + 1);
        if (Math.abs(h - hs) >= CLIFF_THRESHOLD_UNITS) {
          segs.push({ x1: tx, y1: tz + 1, x2: tx + 1, y2: tz + 1, kind: 'terrain_wall', open: false, locked: false, layer, source: 'baked_3d' });
        }
      }
    }
  }
  return segs;
}

function pushClampedSegment(
  out: RawSegment[],
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  width: number,
  length: number,
  kind: WallKind,
  layer: MapLayer,
): void {
  const cx1 = clamp(x1, 0, width);
  const cy1 = clamp(y1, 0, length);
  const cx2 = clamp(x2, 0, width);
  const cy2 = clamp(y2, 0, length);
  if (Math.hypot(cx2 - cx1, cy2 - cy1) < 0.05) return;
  out.push({
    x1: cx1,
    y1: cy1,
    x2: cx2,
    y2: cy2,
    kind,
    open: false,
    locked: false,
    layer,
    source: 'baked_3d',
  });
}

function pushRotatedBoxPerimeter(
  out: RawSegment[],
  cx: number,
  cy: number,
  a: { readonly x: number; readonly y: number },
  b: { readonly x: number; readonly y: number },
  width: number,
  length: number,
  kind: WallKind,
  layer: MapLayer,
): void {
  const p0 = { x: cx - a.x - b.x, y: cy - a.y - b.y };
  const p1 = { x: cx + a.x - b.x, y: cy + a.y - b.y };
  const p2 = { x: cx + a.x + b.x, y: cy + a.y + b.y };
  const p3 = { x: cx - a.x + b.x, y: cy - a.y + b.y };
  pushClampedSegment(out, p0.x, p0.y, p1.x, p1.y, width, length, kind, layer);
  pushClampedSegment(out, p1.x, p1.y, p2.x, p2.y, width, length, kind, layer);
  pushClampedSegment(out, p2.x, p2.y, p3.x, p3.y, width, length, kind, layer);
  pushClampedSegment(out, p3.x, p3.y, p0.x, p0.y, width, length, kind, layer);
}

/**
 * Extrai segmentos iniciais de colisão e oclusão (`source: 'baked_3d'`) a partir de um
 * documento 3D (`VttMapDocument`), respeitando rotação 3D real (YXZ + `flipX`), eixo principal
 * (X ou Z) e dimensões reais do modelo (`boundsTiles` ou catálogo 3D), combinando paredes colineares.
 */
export function extractWallsFrom3dMapDocument(
  raw: unknown,
  newId?: () => string,
  resolveAssetMetrics?: WallAssetMetricsResolver,
): WallSegment[] {
  const hf = extractHeightfieldFromMapDoc(raw);
  if (!hf) return [];

  const doc = raw as Record<string, unknown>;
  const propsRaw = Array.isArray(doc['props']) ? doc['props'] : [];
  const rawSegments: RawSegment[] = [];

  for (const item of propsRaw) {
    if (!item || typeof item !== 'object') continue;
    const p = item as Record<string, unknown>;
    if (typeof p['key'] !== 'string' || p['roofLayer'] === true || p['decoration'] === true) continue;
    const key = p['key'];
    const lowerKey = key.toLowerCase();
    const metrics = resolveAssetMetrics?.(key);
    const kind = classifyPropKind(lowerKey, metrics);
    if (!kind) continue;

    const tileX = typeof p['tileX'] === 'number' && Number.isFinite(p['tileX']) ? p['tileX'] : 0;
    const tileZ = typeof p['tileZ'] === 'number' && Number.isFinite(p['tileZ']) ? p['tileZ'] : 0;
    const rotationDegrees = typeof p['rotationDegrees'] === 'number' && Number.isFinite(p['rotationDegrees']) ? p['rotationDegrees'] : 0;
    const rotationXDegrees = typeof p['rotationXDegrees'] === 'number' && Number.isFinite(p['rotationXDegrees']) ? p['rotationXDegrees'] : 0;
    const rotationZDegrees = typeof p['rotationZDegrees'] === 'number' && Number.isFinite(p['rotationZDegrees']) ? p['rotationZDegrees'] : 0;
    const flipX = p['flipX'] === true;
    const scalePolicy = typeof p['scalePolicy'] === 'string' ? p['scalePolicy'] : 'auto_dnd';
    const scaleX = typeof p['scaleX'] === 'number' && Number.isFinite(p['scaleX']) ? Math.max(0.1, Math.min(8, p['scaleX'])) : 1;
    const scaleY = typeof p['scaleY'] === 'number' && Number.isFinite(p['scaleY']) ? Math.max(0.1, Math.min(8, p['scaleY'])) : 1;
    const scaleZ = typeof p['scaleZ'] === 'number' && Number.isFinite(p['scaleZ']) ? Math.max(0.1, Math.min(8, p['scaleZ'])) : 1;
    const layer: MapLayer = p['layer'] === 'interior' ? 'interior' : 'surface';

    const serializedBounds = readSerializedBoundsTiles(p);
    const metricBounds =
      serializedBounds ??
      (metrics ? computeBoundsTilesFromMetrics(lowerKey, kind, metrics, scalePolicy, scaleX, scaleY, scaleZ) : null);

    let sizeX: number;
    let sizeY: number;
    let sizeZ: number;
    if (metricBounds) {
      [sizeX, sizeY, sizeZ] = metricBounds;
    } else if (kind === 'pillar') {
      const side = 0.44 * Math.max(scaleX, scaleZ);
      sizeX = side;
      sizeY = 1.5 * scaleY;
      sizeZ = side;
    } else {
      const policyFactor = scalePolicy === 'metric_1_0m' ? 1 / TILE_SIZE_METERS : 1;
      sizeX = fallbackPropWidthTiles(lowerKey) * policyFactor * scaleX;
      sizeY = 1.5 * policyFactor * scaleY;
      sizeZ = 0.25 * policyFactor * scaleZ;
    }

    const q = buildPropQuat(rotationXDegrees, rotationDegrees, rotationZDegrees);
    const rx = rotateVec3({ x: (flipX ? -1 : 1) * sizeX * 0.5, y: 0, z: 0 }, q);
    const ry = rotateVec3({ x: 0, y: sizeY * 0.5, z: 0 }, q);
    const rz = rotateVec3({ x: 0, y: 0, z: sizeZ * 0.5 }, q);

    const axes2d = [
      { x: rx.x, y: rx.z, len: Math.hypot(rx.x, rx.z) },
      { x: rz.x, y: rz.z, len: Math.hypot(rz.x, rz.z) },
      { x: ry.x, y: ry.z, len: Math.hypot(ry.x, ry.z) },
    ].sort((a, b) => b.len - a.len);

    const [primary, secondary] = axes2d;
    if (!primary || !secondary) continue;

    if (kind === 'pillar') {
      if (secondary.len * 2 >= 0.75) {
        pushRotatedBoxPerimeter(rawSegments, tileX, tileZ, primary, secondary, hf.width, hf.length, 'wall', layer);
      } else {
        const minHalf = 0.15;
        const pScale = primary.len > 1e-4 ? Math.max(primary.len, minHalf) / primary.len : 1;
        const sScale = secondary.len > 1e-4 ? Math.max(secondary.len, minHalf) / secondary.len : 1;
        const px = primary.len > 1e-4 ? primary.x * pScale : minHalf;
        const py = primary.len > 1e-4 ? primary.y * pScale : 0;
        const sx2 = secondary.len > 1e-4 ? secondary.x * sScale : 0;
        const sy2 = secondary.len > 1e-4 ? secondary.y * sScale : minHalf;
        pushClampedSegment(rawSegments, tileX - px, tileZ - py, tileX + px, tileZ + py, hf.width, hf.length, 'wall', layer);
        pushClampedSegment(rawSegments, tileX - sx2, tileZ - sy2, tileX + sx2, tileZ + sy2, hf.width, hf.length, 'wall', layer);
      }
      continue;
    }

    const isBoxyWall =
      kind === 'wall' &&
      secondary.len * 2 >= 0.65 &&
      primary.len / Math.max(0.05, secondary.len) < 1.65;

    if (isBoxyWall) {
      pushRotatedBoxPerimeter(rawSegments, tileX, tileZ, primary, secondary, hf.width, hf.length, 'wall', layer);
      continue;
    }

    pushClampedSegment(
      rawSegments,
      tileX - primary.x,
      tileZ - primary.y,
      tileX + primary.x,
      tileZ + primary.y,
      hf.width,
      hf.length,
      kind,
      layer,
    );
  }

  rawSegments.push(...extractTerrainCliffWalls(hf.heights, hf.holes, hf.width, hf.length, 'surface'));
  if (hf.interior) {
    rawSegments.push(...extractTerrainCliffWalls(hf.interior.heights, hf.interior.holes, hf.width, hf.length, 'interior'));
  }

  const merged = mergeCollinearSegments(rawSegments);
  const limited = merged.slice(0, MAX_MAP_WALLS);
  return limited.map((s, idx) => ({
    id: newId ? newId() : deterministicUuid(idx + 1),
    x1: clamp(s.x1, 0, hf.width),
    y1: clamp(s.y1, 0, hf.length),
    x2: clamp(s.x2, 0, hf.width),
    y2: clamp(s.y2, 0, hf.length),
    kind: s.kind,
    open: s.open,
    locked: s.locked,
    layer: s.layer,
    source: s.source,
  }));
}
