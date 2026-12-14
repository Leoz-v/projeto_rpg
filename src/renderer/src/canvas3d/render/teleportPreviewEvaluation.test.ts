import { describe, expect, it } from 'vitest';
import { DEFAULT_VISION_PROFILE } from 'rules-engine/vision';
import { defaultMapFog } from '../../../../shared/protocol';
import { createTeleportPreviewEvaluator, snapTeleportDestination } from './teleportPreviewEvaluation';

const map={id:'map',width:20,height:20,scene3d:'scene',walls:[],fog:{...defaultMapFog(20,20),autoEnabled:true},
  lighting:{environment:'exterior' as const,timeOfDay:'day' as const,ambientOverride:null},lights:[],propLightOverrides:{}};
const token={id:'caster',mapId:'map',position:{x:100,y:100},size:'medium' as const,
  elevation:0,ownerIds:[],characterId:null,visionFeet:null};
const hf={width:20,length:20,heights:new Array<number>(441).fill(0),holes:new Array<number>(400).fill(0),interiorDepthFeet:12};
const base={map,token,tokens:[token],distanceFeet:30,requiresSight:true,profile:DEFAULT_VISION_PROFILE,
  geometry:{heightfield:hf,models:[],bakedPropLights:[]},groundFeet:()=>0};
describe('3D teleport preview',()=>{
  it('snaps clicks and hover identically without clamping outside hits',()=>{
    expect(snapTeleportDestination({x:499,y:199})).toEqual({x:400,y:100});
    expect(snapTeleportDestination({x:-1,y:100})).toEqual({x:-100,y:100});
    expect(snapTeleportDestination({x:410,y:310},2)).toEqual({x:300,y:200});
    expect(snapTeleportDestination({x:175,y:225},0.5)).toEqual({x:150,y:200});
    expect(createTeleportPreviewEvaluator(base).evaluate({x:-1,y:100}).validity).toBe('blocked');
  });
  it('shows full vertical distance and rejects a landing above the range',()=>{
    const plateau={...hf,heights:hf.heights.map((h,i)=>i%21>=6?512:h)};
    const evaluator=createTeleportPreviewEvaluator({...base,geometry:{...base.geometry,heightfield:plateau},requiresSight:false});
    const at=evaluator.evaluate({x:650,y:150});
    expect(at.destination).toEqual({x:600,y:100});
    expect(at.distanceFeet).toBeCloseTo(Math.hypot(25,20));
    expect(at.deltaFeet).toBe(20);
    expect(at.validity).toBe('blocked');
  });
  it('does not label missing collision data or vision as valid',()=>{
    expect(createTeleportPreviewEvaluator({...base,geometry:{...base.geometry,models:undefined}}).evaluate({x:400,y:100}).validity).toBe('unknown');
    expect(createTeleportPreviewEvaluator({...base,profile:undefined}).evaluate({x:400,y:100}).validity).toBe('unknown');
    expect(createTeleportPreviewEvaluator(base).evaluate({x:400,y:100}).validity).toBe('valid');
  });
  it('allows a revealed destination without a loaded vision profile when automatic fog is disabled',()=>{
    const manual={...map,fog:defaultMapFog(20,20)};
    expect(createTeleportPreviewEvaluator({...base,map:manual,profile:undefined}).evaluate({x:450,y:150}).validity).toBe('valid');
  });
  it('centers a landing on a raised floor placed between grid cells',()=>{
    const platform={minX:3.5,maxX:4.5,minZ:1.5,maxZ:2.5,minFeet:0,maxFeet:2,walkable:true,
      support:[{minX:3.5,maxX:4.5,minZ:1.5,maxZ:2.5,feet:2}]};
    const evaluator=createTeleportPreviewEvaluator({...base,requiresSight:false,geometry:{...base.geometry,models:[platform]}});
    expect(evaluator.evaluate({x:400,y:200})).toMatchObject({destination:{x:350,y:150},validity:'valid'});
  });
  it('keeps a selected draft coordinate local and excludes invalid manual inputs',()=>{
    const evaluator=createTeleportPreviewEvaluator(base);
    const at={x:400,y:100};
    expect(evaluator.selectedPreview(at)?.destination).toEqual(at);
    expect(evaluator.selectedPreview(undefined)).toBeUndefined();
    expect(evaluator.selectedPreview({x:-100,y:100})).toBeUndefined();
    expect(evaluator.selectedPreview({x:Infinity,y:100})).toBeUndefined();
    expect(evaluator.selectedPreview({x:2000,y:100})).toBeUndefined();
    expect(token.position).toEqual({x:100,y:100});
  });
  it('checks visible occupancy and full footprint on flat and native maps',()=>{
    const other={...token,id:'other',position:{x:400,y:100}};
    expect(createTeleportPreviewEvaluator({...base,tokens:[token,other]}).evaluate({x:450,y:150}).validity).toBe('blocked');
    expect(createTeleportPreviewEvaluator({...base,map:{...map,scene3d:null},tokens:[token,other]}).evaluate({x:450,y:150}).validity).toBe('blocked');
    expect(createTeleportPreviewEvaluator({...base,token:{...token,size:'large'}}).evaluate({x:1950,y:150}).validity).toBe('blocked');
  });
});
