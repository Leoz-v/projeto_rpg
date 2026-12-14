import { describe,expect,it } from 'vitest';
import { meshBlocksSight,meshLandingPlane,meshObstructsLanding,meshTopAt,planeFeet } from './teleport-surface-mesh';
import { modelFootprintSupported,modelGroundFeet,modelSupportPlane,modelVolumeBlocked,parseTeleportModelProxy } from './teleport-model-geometry';

function quad(x0:number,z0:number,x1:number,z1:number,height:(x:number,z:number)=>number):number[]{
  const a=[x0,height(x0,z0),z0],b=[x1,height(x1,z0),z0],c=[x1,height(x1,z1),z1],d=[x0,height(x0,z1),z1];
  return [...a,...b,...d,...b,...c,...d];
}
const low=quad(2,2,3,4,()=>5);
const high=quad(3,2,4,4,()=>10);
const stair={minX:2,maxX:4,minZ:2,maxZ:4,minFeet:0,maxFeet:10,walkable:true,support:[],mesh:[...low,...high]};
const hf={width:8,length:8,heights:new Array<number>(81).fill(0),holes:new Array<number>(64).fill(0),interiorDepthFeet:12};
describe('mesh-backed teleport landing',()=>{
  it('uses lower treads and refuses a footprint straddling different stair heights',()=>{
    expect(modelGroundFeet(hf,[stair],2.5,2.5)).toBe(5);
    expect(modelGroundFeet(hf,[stair],3.5,2.5)).toBe(10);
    const plane=modelSupportPlane([stair],2,2,1,5);
    expect(plane).toBeDefined();
    expect(modelVolumeBlocked([stair],2,2,1,5,10,plane)).toBe(false);
    expect(modelFootprintSupported([stair],2.5,2,1,10)).toBe(false);
  });
  it('supports a continuous gentle ramp, not a steep face',()=>{
    const ramp=quad(2,2,4,4,x=>2*x);
    const plane=meshLandingPlane([ramp],2,2,1,5);
    if (!plane) throw new Error('Expected ramp landing plane');
    expect(planeFeet(plane,3,2)).toBeCloseTo(6);
    expect(meshObstructsLanding(ramp,2,2,1,plane)).toBe(false);
    expect(meshLandingPlane([quad(2,2,4,4,x=>5*x)],2,2,1,12.5)).toBeUndefined();
  });
  it('handles rotated floors without filling the corners of their AABB',()=>{
    const a=[3,6,1],b=[5,6,3],c=[3,6,5],d=[1,6,3];
    const mesh=[...a,...b,...d,...b,...c,...d];
    expect(meshLandingPlane([mesh],2.5,2.5,1,6)).toBeDefined();
    expect(meshLandingPlane([mesh],1,1,1,6)).toBeUndefined();
    expect(meshTopAt(mesh,1.5,1.5)).toBeUndefined();
  });
  it('does not allow duplicate triangles to cover a hole or an obstruction above a tread',()=>{
    const half=low.slice(0,9);
    expect(meshLandingPlane([[...half,...half]],2,2,1,5)).toBeUndefined();
    const plane=meshLandingPlane([low],2,2,1,5);
    if (!plane) throw new Error('Expected floor landing plane');
    expect(meshObstructsLanding([...low,...quad(2.2,2.2,2.8,2.8,()=>7)],2,2,1,plane)).toBe(true);
  });
  it('tests the real mesh against visibility and rejects malformed proxy geometry',()=>{
    const panel=[3,0,2,3,10,2,3,0,4,3,10,2,3,10,4,3,0,4];
    expect(meshBlocksSight(panel,{x:2,z:3,feet:5},{x:4,z:3,feet:5})).toBe(true);
    expect(meshBlocksSight(panel,{x:2,z:3,feet:12},{x:4,z:3,feet:12})).toBe(false);
    expect(parseTeleportModelProxy(stair)).toBeDefined();
    expect(parseTeleportModelProxy({...stair,mesh:[...low,1]})).toBeUndefined();
    expect(parseTeleportModelProxy({...stair,mesh:[...low.slice(0,8),99]})).toBeUndefined();
  });
});
