import { describe,expect,it } from 'vitest';
import { extractTeleportModels,flatTopRectangles,modelFootprintSupported,modelGroundFeet,modelSightBlocked,modelVolumeBlocked,parseTeleportModelProxy } from './teleport-model-geometry';

const box={minX:2,maxX:4,minZ:2,maxZ:4,minFeet:0,maxFeet:10,walkable:true,support:[{minX:2,maxX:4,minZ:2,maxZ:4,feet:10}]};
const hf={width:8,length:8,heights:new Array<number>(81).fill(0),holes:new Array<number>(64).fill(0),interiorDepthFeet:12};
describe('host model collision proxies',()=>{
  it('requires complementary mesh triangles rather than assuming the bounding rectangle is solid',()=>{
    const a=[2,10,2,4,10,2,2,10,4];
    const b=[4,10,4,2,10,4,4,10,2];
    expect(flatTopRectangles(a,10)).toEqual([]);
    expect(flatTopRectangles([...a,...b],10)).toEqual(box.support);
    expect(flatTopRectangles([...a,...a],10)).toEqual([]);
  });
  it('rejects legacy and invalid model metadata, preserves decoration exemption',()=>{
    expect(extractTeleportModels({props:[{key:'platform'}]})).toBeUndefined();
    expect(extractTeleportModels({props:[{teleportCollision:box}]})).toEqual([box]);
    expect(extractTeleportModels({props:[{decoration:true}]})).toEqual([]);
    expect(parseTeleportModelProxy({...box,support:[{...box.support[0],feet:9.85}]})).toBeDefined();
    expect(parseTeleportModelProxy({...box,support:[{...box.support[0],feet:11}]})).toBeUndefined();
  });
  it('supports an entire footprint, not just the center or an unsupported bridge edge',()=>{
    expect(modelGroundFeet(hf,[box],3,3)).toBe(10);
    expect(modelGroundFeet(hf,[{...box,support:[]}],3,3)).toBeUndefined();
    expect(modelFootprintSupported([box],2,2,2,10)).toBe(true);
    expect(modelFootprintSupported([box],3.5,2,1,10)).toBe(false);
    const [rect]=box.support;
    if (!rect) throw new Error('Expected support rectangle');
    const halfA={...box,support:[{...rect,maxX:3}]};
    const halfB={...box,support:[{...rect,minX:3}]};
    expect(modelFootprintSupported([halfA,halfB],2,2,2,10)).toBe(true);
  });
  it('blocks solid occupancy and sight while permitting space on top',()=>{
    expect(modelVolumeBlocked([box],2,2,1,0,5)).toBe(true);
    expect(modelVolumeBlocked([box],2,2,1,10,15)).toBe(false);
    expect(modelSightBlocked([box],{x:1,z:3,feet:5},{x:5,z:3,feet:5})).toBe(true);
    expect(modelSightBlocked([box],{x:1,z:3,feet:12},{x:5,z:3,feet:12})).toBe(false);
  });
});
