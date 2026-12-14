/** Bounded, deterministic surface geometry for saved GM map assets.
 * Coordinates: x/z in cells and feet in vertical D&D units.
 */
export const MAX_MESH_COORDINATES = 90000;
const EPS = 1e-5;
const PLANE_TOLERANCE = 0.02;
const MAX_SLOPE_FEET_PER_CELL = 2.5; // 1:2 grade; steep faces are not landings.
const MAX_FRAGMENTS = 256;
const MAX_LOCAL_TRIANGLES = 2500;
const MAX_COVERAGE_OPERATIONS = 100000;

export interface SurfaceVertex { x: number; z: number; feet: number }
export interface SurfacePlane { ax: number; az: number; offset: number }
export type SurfaceTriangle = [SurfaceVertex, SurfaceVertex, SurfaceVertex];

export function planeFeet(plane: SurfacePlane, x: number, z: number): number {
  return plane.ax * x + plane.az * z + plane.offset;
}

export function* surfaceTriangles(mesh: readonly number[]): Generator<SurfaceTriangle> {
  for (let i = 0; i + 8 < mesh.length; i += 9) {
    const vertex = (j: number): SurfaceVertex | undefined => {
      const x=mesh[i+j],feet=mesh[i+j+1],z=mesh[i+j+2];
      return x===undefined||feet===undefined||z===undefined?undefined:{x,feet,z};
    };
    const a=vertex(0),b=vertex(3),c=vertex(6);
    if(a&&b&&c)yield [a,b,c];
  }
}
function cross(a: SurfaceVertex, b: SurfaceVertex, p: SurfaceVertex): number {
  return (b.x-a.x)*(p.z-a.z)-(b.z-a.z)*(p.x-a.x);
}
export function trianglePlane(t: SurfaceTriangle): SurfacePlane | undefined {
  const [a,b,c] = t;
  const d = cross(a,b,c);
  if (Math.abs(d) < EPS) return undefined;
  const ax = ((b.feet-a.feet)*(c.z-a.z)-(c.feet-a.feet)*(b.z-a.z))/d;
  const az = ((b.x-a.x)*(c.feet-a.feet)-(c.x-a.x)*(b.feet-a.feet))/d;
  return { ax,az,offset:a.feet-ax*a.x-az*a.z };
}
function contains(t: SurfaceTriangle, x: number, z: number): boolean {
  const p = {x,z,feet:0};
  const sign = Math.sign(cross(t[0],t[1],t[2]));
  return sign !== 0 && t.every((v,i)=> sign*cross(v,t[(i+1)%3] ?? t[0],p) >= -EPS);
}
export function meshTopAt(mesh: readonly number[], x: number, z: number): number | undefined {
  let best=-Infinity;
  for (const t of surfaceTriangles(mesh)) {
    const plane=trianglePlane(t);
    if (plane && contains(t,x,z)) best=Math.max(best,planeFeet(plane,x,z));
  }
  return Number.isFinite(best)?best:undefined;
}
function clip(poly: readonly SurfaceVertex[], distance: (v:SurfaceVertex)=>number): SurfaceVertex[] {
  const out:SurfaceVertex[]=[];
  for(let i=0;i<poly.length;i++){
    const a=poly[i],b=poly[(i+1)%poly.length];
    if(!a||!b)continue;
    const da=distance(a),db=distance(b);
    if(da>=0)out.push(a);
    if((da>0&&db<0)||(da<0&&db>0)){
      const t=da/(da-db);
      out.push({x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t,feet:a.feet+(b.feet-a.feet)*t});
    }
  }
  return out;
}
function area(poly:readonly SurfaceVertex[]):number{
  let result=0;
  for(let i=0;i<poly.length;i++){
    const a=poly[i],b=poly[(i+1)%poly.length];
    if(!a||!b)continue;
    result+=a.x*b.z-b.x*a.z;
  }
  return Math.abs(result)/2;
}
function footprint(x:number,z:number,side:number):SurfaceVertex[]{
  return [{x,z,feet:0},{x:x+side,z,feet:0},{x:x+side,z:z+side,feet:0},{x,z:z+side,feet:0}];
}
function localTriangle(t:SurfaceTriangle,x:number,z:number,side:number):boolean{
  return Math.max(...t.map(v=>v.x))>=x-EPS&&Math.min(...t.map(v=>v.x))<=x+side+EPS&&
    Math.max(...t.map(v=>v.z))>=z-EPS&&Math.min(...t.map(v=>v.z))<=z+side+EPS;
}
function onPlane(t:SurfaceTriangle,plane:SurfacePlane):boolean{
  return t.every(v=>Math.abs(v.feet-planeFeet(plane,v.x,v.z))<=PLANE_TOLERANCE);
}
/** Subtract the union of coplanar triangle projections from a square. Unlike
 * summed triangle areas, duplicate/overlapping faces cannot hide gaps.
 */
function coversSquare(triangles:readonly SurfaceTriangle[],x:number,z:number,side:number,budget:{remaining:number}):boolean{
  let uncovered:SurfaceVertex[][]=[footprint(x,z,side)];
  for(const t of triangles){
    const sign=Math.sign(cross(t[0],t[1],t[2]));
    if(!sign)continue;
    const next:SurfaceVertex[][]=[];
    for(const poly of uncovered){
      let inside=poly;
      for(let i=0;i<3&&inside.length;i++){
        if (--budget.remaining < 0) return false;
        const a=t[i],b=t[(i+1)%3];
        if(!a||!b)return false;
        const dist=(p:SurfaceVertex)=>sign*cross(a,b,p);
        const outside=clip(inside,p=>-dist(p));
        if(area(outside)>EPS*EPS)next.push(outside);
        inside=clip(inside,dist);
      }
      if(next.length>MAX_FRAGMENTS)return false;
    }
    uncovered=next;
    if(!uncovered.length)return true;
  }
  return uncovered.reduce((sum,p)=>sum+area(p),0)<=EPS*EPS;
}

/** A landing must fit entirely on one gentle plane, possibly across several
 * adjoining mesh triangles. Separate stair treads cannot be combined into a ramp.
 */
export function meshLandingPlane(meshes:readonly (readonly number[])[],x:number,z:number,side:number,feet:number):SurfacePlane|undefined{
  const local:SurfaceTriangle[]=[];
  for(const mesh of meshes)for(const t of surfaceTriangles(mesh)){
    if(!localTriangle(t,x,z,side)||!trianglePlane(t))continue;
    local.push(t);
    if(local.length>MAX_LOCAL_TRIANGLES)return undefined;
  }
  const cx=x+side/2,cz=z+side/2;
  const budget={remaining:MAX_COVERAGE_OPERATIONS};
  // Small bevels at the edge of a tile are not holes under the creature.
  const inset=Math.min(0.08,side*0.08);
  const tried=new Set<string>();
  for(const t of local){
    const p=trianglePlane(t);
    if(!p||Math.hypot(p.ax,p.az)>MAX_SLOPE_FEET_PER_CELL+EPS||!contains(t,cx,cz)||
      Math.abs(planeFeet(p,cx,cz)-feet)>PLANE_TOLERANCE)continue;
    const key=[p.ax,p.az,p.offset].map(v=>Math.round(v*100000)).join(':');
    if(tried.has(key))continue;
    tried.add(key);
    if(coversSquare(local.filter(q=>onPlane(q,p)),x+inset,z+inset,side-2*inset,budget))return p;
    if(budget.remaining<0)return undefined;
  }
  return undefined;
}

/** Reject every triangle protruding above the supported plane in the interior
 * of the token footprint. Conservative even for overhead/overhanging geometry.
 */
export function meshObstructsLanding(mesh:readonly number[],x:number,z:number,side:number,plane:SurfacePlane,top=Infinity):boolean{
  for(const t of surfaceTriangles(mesh)){
    if(!localTriangle(t,x,z,side))continue;
    let poly:SurfaceVertex[]=t;
    for(const dist of [
      (v:SurfaceVertex)=>v.x-x-EPS,(v:SurfaceVertex)=>x+side-EPS-v.x,
      (v:SurfaceVertex)=>v.z-z-EPS,(v:SurfaceVertex)=>z+side-EPS-v.z
    ])poly=clip(poly,dist);
    if(Number.isFinite(top))poly=clip(poly,v=>top-EPS-v.feet);
    if(poly.some(v=>v.feet>planeFeet(plane,v.x,v.z)+PLANE_TOLERANCE))return true;
  }
  return false;
}

/** Segment/triangle intersection, two-sided, without treating a model's entire
 * bounding box as solid. Near-parallel/coplanar intersections fail closed.
 */
export function meshBlocksSight(mesh:readonly number[],from:SurfaceVertex,to:SurfaceVertex):boolean{
  const sub=(a:SurfaceVertex,b:SurfaceVertex):SurfaceVertex=>({x:a.x-b.x,z:a.z-b.z,feet:a.feet-b.feet});
  const vectorCross=(a:SurfaceVertex,b:SurfaceVertex):SurfaceVertex=>({x:a.feet*b.z-a.z*b.feet,feet:a.z*b.x-a.x*b.z,z:a.x*b.feet-a.feet*b.x});
  const dot=(a:SurfaceVertex,b:SurfaceVertex)=>a.x*b.x+a.feet*b.feet+a.z*b.z;
  const d=sub(to,from);
  for(const [a,b,c] of surfaceTriangles(mesh)){
    const e1=sub(b,a),e2=sub(c,a),p=vectorCross(d,e2);
    const det=dot(e1,p);
    const s=sub(from,a);
    if(Math.abs(det)<EPS){
      const n=vectorCross(e1,e2);
      if(Math.hypot(n.x,n.feet,n.z)<EPS)continue;
      if(Math.abs(dot(n,s))<EPS&&Math.abs(dot(n,d))<EPS&&
         ['x','z','feet'].every(key=>{
           const k=key as keyof SurfaceVertex;
           return Math.max(from[k],to[k])>=Math.min(a[k],b[k],c[k])-EPS&&
             Math.min(from[k],to[k])<=Math.max(a[k],b[k],c[k])+EPS;
         }))return true;
      continue;
    }
    const u=dot(s,p)/det;
    if(u<-EPS||u>1+EPS)continue;
    const q=vectorCross(s,e1),v=dot(d,q)/det;
    if(v<-EPS||u+v>1+EPS)continue;
    const time=dot(e2,q)/det;
    if(time>EPS&&time<1-EPS)return true;
  }
  return false;
}
