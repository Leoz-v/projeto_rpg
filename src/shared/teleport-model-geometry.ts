import { isSurfaceHole, sampleHeightFeet, type TerrainHeightfield } from './collision';
import { MAX_MESH_COORDINATES, meshBlocksSight, meshLandingPlane, meshObstructsLanding, meshTopAt, type SurfacePlane } from './teleport-surface-mesh';

/** Immutable, GM-authored scene geometry. X/Z in cells, Y in feet.
 * Bounds conservatively block solids; only mesh-confirmed horizontal rectangles
 * may support arrivals. Never accept coordinates/heights supplied by a spell intent.
 */
export interface SupportRect { minX: number; maxX: number; minZ: number; maxZ: number; feet: number }
export interface TeleportModelProxy {
  minX: number; maxX: number; minZ: number; maxZ: number; minFeet: number; maxFeet: number;
  walkable: boolean;
  support: SupportRect[];
  /** Complete static triangle soup in scene coordinates (x, feet, z). */
  mesh?: number[];
}
const EPS = 1e-4;
const MAX_RECTS = 128;
const MAX_PROPS = 4096;
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 10000;

export function parseTeleportModelProxy(value: unknown): TeleportModelProxy | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const p = value as Partial<TeleportModelProxy>;
  const { minX, maxX, minZ, maxZ, minFeet, maxFeet, walkable, support } = p;
  if (!finite(minX) || !finite(maxX) || !finite(minZ) || !finite(maxZ) ||
      !finite(minFeet) || !finite(maxFeet) || maxX <= minX || maxZ <= minZ || maxFeet <= minFeet ||
      typeof walkable !== 'boolean' || !Array.isArray(support) || support.length > MAX_RECTS) return undefined;
  const rects: SupportRect[] = [];
  for (const raw of support as readonly unknown[]) {
    if (!raw || typeof raw !== 'object') return undefined;
    const q = raw as Partial<SupportRect>;
    const { minX: x0, maxX: x1, minZ: z0, maxZ: z1, feet } = q;
    if (!walkable || !finite(x0) || !finite(x1) || !finite(z0) || !finite(z1) || !finite(feet) ||
        x1 <= x0 || z1 <= z0 || x0 < minX - EPS || x1 > maxX + EPS ||
        z0 < minZ - EPS || z1 > maxZ + EPS || feet < minFeet-EPS || feet > maxFeet+EPS) return undefined;
    rects.push({ minX: x0, maxX: x1, minZ: z0, maxZ: z1, feet });
  }
  const mesh = p.mesh;
  if (mesh !== undefined) {
    if (!walkable || !Array.isArray(mesh) || mesh.length < 9 || mesh.length % 9 !== 0 || mesh.length > MAX_MESH_COORDINATES) return undefined;
    for (let i=0;i<mesh.length;i+=3) {
      const x=mesh[i],y=mesh[i+1],z=mesh[i+2];
      if (!finite(x)||!finite(y)||!finite(z)||x<minX-EPS||x>maxX+EPS||
          y<minFeet-EPS||y>maxFeet+EPS||z<minZ-EPS||z>maxZ+EPS) return undefined;
    }
  }
  return { minX, maxX, minZ, maxZ, minFeet, maxFeet, walkable, support: rects, ...(mesh ? { mesh: mesh.slice() } : {}) };
}

/** Pair complementary right triangles of a horizontal, axis-aligned top face.
 * An AABB alone must never create a walkable surface over a hole.
 * Inputs are mesh vertices already transformed into scene cells/feet.
 */
export function flatTopRectangles(triangles: ArrayLike<number>, topFeet: number): SupportRect[] {
  if (triangles.length > 180000) return [];
  const round = (v: number) => Math.round(v * 10000) / 10000;
  const pairs = new Map<string, { mask: number; rect: SupportRect }>();
  for (let i = 0; i + 8 < triangles.length; i += 9) {
    const pts = [0, 3, 6].flatMap(j => {
      const x=triangles[i+j],y=triangles[i+j+1],z=triangles[i+j+2];
      return finite(x)&&finite(y)&&finite(z)?[{x:round(x),y,z:round(z)}]:[];
    });
    if (pts.length !== 3) continue;
    if (pts.some(p => !finite(p.x) || !finite(p.y) || !finite(p.z) || Math.abs(p.y-topFeet) > EPS)) continue;
    const x0 = Math.min(...pts.map(p => p.x)), x1 = Math.max(...pts.map(p => p.x));
    const z0 = Math.min(...pts.map(p => p.z)), z1 = Math.max(...pts.map(p => p.z));
    if (x1-x0 <= EPS || z1-z0 <= EPS || pts.some(p => (p.x !== x0 && p.x !== x1) || (p.z !== z0 && p.z !== z1))) continue;
    const corners = new Set(pts.map(p => (p.x === x1 ? 1 : 0) + (p.z === z1 ? 2 : 0)));
    if (corners.size !== 3) continue;
    const missing = [0,1,2,3].find(c => !corners.has(c));
    if (missing === undefined) continue;
    const key = [x0,x1,z0,z1].join(':');
    const old = pairs.get(key);
    pairs.set(key, { mask: (old?.mask ?? 0) | (1 << missing), rect: { minX:x0,maxX:x1,minZ:z0,maxZ:z1,feet:topFeet } });
  }
  const out: SupportRect[] = [];
  for (const {mask, rect} of pairs.values()) {
    if ((mask & 0b1001) === 0b1001 || (mask & 0b0110) === 0b0110) out.push(rect);
    if (out.length > MAX_RECTS) return [];
  }
  return out;
}

/** Refuse missing/invalid legacy proxy metadata, rather than ignoring a model.
 * Decorations and underground props do not participate in surface collisions.
 */
export function extractTeleportModels(raw: unknown): TeleportModelProxy[] | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const doc = raw as Record<string, unknown>;
  if (!Array.isArray(doc.props) || doc.props.length > MAX_PROPS ||
      (doc.liquids !== undefined && (!Array.isArray(doc.liquids) || doc.liquids.length !== 0))) return undefined;
  const out: TeleportModelProxy[] = [];
  let coordinates=0;
  for (const prop of doc.props) {
    if (!prop || typeof prop !== 'object') return undefined;
    const p = prop as Record<string, unknown>;
    if (p.layer === 'interior' || p.decoration === true) continue;
    const proxy = parseTeleportModelProxy(p.teleportCollision);
    if (!proxy) return undefined;
    coordinates+=proxy.mesh?.length??0;
    if(coordinates>900000)return undefined;
    out.push(proxy);
  }
  return out;
}

function contains(p: Pick<SupportRect,'minX'|'maxX'|'minZ'|'maxZ'>, x:number,z:number): boolean {
  return x >= p.minX-EPS && x <= p.maxX+EPS && z >= p.minZ-EPS && z <= p.maxZ+EPS;
}

/** Mirrors topmost standing surface policy; an unknown walkable top is not terrain. */
export function modelGroundFeet(hf: TerrainHeightfield, models: readonly TeleportModelProxy[], x:number,z:number): number | undefined {
  let best = isSurfaceHole(hf,x,z) ? -Infinity : sampleHeightFeet(hf,x,z);
  let unknown = -Infinity;
  for (const p of models) {
    if (!p.walkable || !contains(p,x,z)) continue;
    if(p.mesh){
      const h=meshTopAt(p.mesh,x,z);
      // Complete geometry can prove there is no surface at this point.
      // Empty corners of a mesh AABB must not invalidate the terrain below.
      if(h!==undefined)best=Math.max(best,h);
    }else {
      const tops=p.support.filter(q=>contains(q,x,z)).map(q=>q.feet);
      if(tops.length)best=Math.max(best,...tops);
      else unknown=Math.max(unknown,p.maxFeet);
    }
  }
  return Number.isFinite(best) && unknown <= best + EPS ? best : undefined;
}

/** Partition a footprint at rectangle boundaries; every subrectangle must be
 * covered at the same height. No center-only support or extrapolating an AABB.
 */
export function modelSupportPlane(models: readonly TeleportModelProxy[],x:number,z:number,side:number,feet:number):SurfacePlane|undefined {
  const meshes=models.filter(p=>p.minX<x+side&&p.maxX>x&&p.minZ<z+side&&p.maxZ>z).flatMap(p=>p.mesh?[p.mesh]:[]);
  const plane=meshLandingPlane(meshes,x,z,side,feet);
  if(plane)return plane;
  return legacyFootprintSupported(models,x,z,side,feet)?{ax:0,az:0,offset:feet}:undefined;
}

export function modelFootprintSupported(models: readonly TeleportModelProxy[], x:number,z:number,side:number,feet:number): boolean {
  return modelSupportPlane(models,x,z,side,feet)!==undefined;
}

function legacyFootprintSupported(models: readonly TeleportModelProxy[], x:number,z:number,side:number,feet:number): boolean {
  const rects = models.flatMap(p => p.support).filter(q => Math.abs(q.feet-feet) <= EPS &&
    q.minX < x+side && q.maxX > x && q.minZ < z+side && q.maxZ > z);
  if (!rects.length || rects.length > MAX_RECTS) return false;
  const xs = [...new Set([x,x+side,...rects.flatMap(q => [Math.max(x,q.minX),Math.min(x+side,q.maxX)])])].sort((a,b)=>a-b);
  const zs = [...new Set([z,z+side,...rects.flatMap(q => [Math.max(z,q.minZ),Math.min(z+side,q.maxZ)])])].sort((a,b)=>a-b);
  for (let i=1;i<xs.length;i++) for (let j=1;j<zs.length;j++) {
    const x0=xs[i-1],x1=xs[i],z0=zs[j-1],z1=zs[j];
    if (x0===undefined||x1===undefined||z0===undefined||z1===undefined) return false;
    if (!rects.some(q => q.minX <= x0+EPS && q.maxX >= x1-EPS && q.minZ <= z0+EPS && q.maxZ >= z1-EPS)) return false;
  }
  return true;
}

export function modelVolumeBlocked(models:readonly TeleportModelProxy[], x:number,z:number,side:number,bottom:number,top:number,plane?:SurfacePlane): boolean {
  return models.some(p => {
    if(!(p.minX < x+side-EPS && p.maxX > x+EPS && p.minZ < z+side-EPS && p.maxZ > z+EPS))return false;
    if(p.mesh)return meshObstructsLanding(p.mesh,x,z,side,plane??{ax:0,az:0,offset:bottom},top);
    // Padded thin floor bounds must not block their own verified top.
    if(plane&&p.walkable&&p.maxFeet<=bottom+0.18&&legacyFootprintSupported([p],x,z,side,bottom))return false;
    return p.minFeet < top-EPS && p.maxFeet > bottom+EPS;
  });
}

/** Conservative ray vs solid bounds. Windows/openings inside models are not
 * inferred from the box; use manual resolution if a box over-occludes.
 */
export function modelSightBlocked(models:readonly TeleportModelProxy[], from:{x:number,z:number,feet:number}, to:{x:number,z:number,feet:number}): boolean {
  return models.some(p => {
    let lo=EPS,hi=1-EPS;
    for (const [a,b,min,max] of [[from.x,to.x,p.minX,p.maxX],[from.z,to.z,p.minZ,p.maxZ],[from.feet,to.feet,p.minFeet,p.maxFeet]] as const) {
      const d=b-a;
      if (Math.abs(d)<EPS) { if (a<=min+EPS || a>=max-EPS) return false; continue; }
      const t0=(min-a)/d,t1=(max-a)/d;
      lo=Math.max(lo,Math.min(t0,t1));hi=Math.min(hi,Math.max(t0,t1));
      if (lo>=hi) return false;
    }
    if(lo>=hi)return false;
    return p.mesh?meshBlocksSight(p.mesh,from,to):true;
  });
}
