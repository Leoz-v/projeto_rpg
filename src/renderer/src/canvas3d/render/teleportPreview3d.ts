import { Graphics } from 'pixi.js';
import { spaceSquares } from 'rules-engine/space';
import type { VisionProfile } from 'rules-engine/vision';
import {
  computeMapLightGrid, computeTokenVisionGrid, type ExtractedPropLight,
  type GameMap, type Point, type TerrainHeightfield, type Token, WORLD_UNITS_PER_CELL,
} from '../../../../shared/protocol';
import { modelGroundFeet, modelSupportPlane, type TeleportModelProxy } from '../../../../shared/teleport-model-geometry';
import { planeFeet } from '../../../../shared/teleport-surface-mesh';
import {
  teleportDestinationProblem, teleportDestinationVisible, terrainTeleportDestinationProblem, terrainTeleportDestinationVisible,
} from '../../../../shared/teleportation';
import { METERS_PER_FOOT, TILE_SIZE_METERS } from '../terrain/constants';
import type { SceneManager } from './sceneManager';

export interface TeleportPreviewScene {
  heightfield: TerrainHeightfield | null;
  /** Undefined means the saved scene lacks complete host-compatible proxies. */
  models: readonly TeleportModelProxy[] | undefined;
  bakedPropLights: readonly ExtractedPropLight[];
}
type WorldPoint = { x: number; y: number; z: number };
export type PreviewValidity = 'valid' | 'blocked' | 'unknown';
export interface LandingPreview {
  destination: Point;
  validity: PreviewValidity;
  distanceFeet: number;
  deltaFeet: number;
  corners: WorldPoint[];
  center: WorldPoint;
  reason: string;
}
interface EvaluationOptions {
  map: GameMap;
  token: Token;
  tokens: readonly Token[];
  distanceFeet: number;
  requiresSight: boolean;
  profile: VisionProfile | undefined;
  geometry: TeleportPreviewScene;
  groundFeet: (x: number, z: number) => number;
}
const unit = WORLD_UNITS_PER_CELL;
const world = (x:number,z:number,feet:number):WorldPoint => ({
  x:x*TILE_SIZE_METERS,y:feet*METERS_PER_FOOT,z:z*TILE_SIZE_METERS,
});

/** Same snapped destination for hover and click. Never clamp an outside hit. */
export function snapTeleportDestination(point:Point):Point{
  return {x:Math.floor(point.x/unit)*unit,y:Math.floor(point.y/unit)*unit};
}

/** Uses only this viewer's snapshot. Hidden tokens and final legality remain
 * Host-only. Cache expensive lighting per placement/state update, not per hover.
 */
export function createTeleportPreviewEvaluator(options:EvaluationOptions){
  const {map,token,tokens,distanceFeet,requiresSight,profile,geometry,groundFeet}=options;
  const {heightfield:hf,models,bakedPropLights}=geometry;
  const native=map.scene3d!==null;
  const supported=!native||(hf!==null&&models!==undefined);
  const side=spaceSquares(token.size);
  const ox=token.position.x/unit+side/2,oz=token.position.y/unit+side/2;
  const ground=(x:number,z:number):number|undefined=>native
    ? hf&&models!==undefined?modelGroundFeet(hf,models,x,z):undefined
    : 0;
  const originGround=ground(ox,oz);
  const originFeet=(originGround??groundFeet(ox,oz))+token.elevation;
  const origin=world(ox,oz,originFeet);
  const light=requiresSight&&profile&&supported
    ? computeMapLightGrid(map,tokens,hf?{heightfield:hf,bakedPropLights}:undefined):undefined;
  const vision=light&&profile&&!native?computeTokenVisionGrid(map,token,profile,light):undefined;

  const evaluate=(point:Point):LandingPreview=>{
    const destination=snapTeleportDestination(point);
    const x=destination.x/unit,z=destination.y/unit,cx=x+side/2,cz=z+side/2;
    const inBounds=x>=0&&z>=0&&x+side<=map.width&&z+side<=map.height;
    const landingGround=inBounds?ground(cx,cz):undefined;
    const landingFeet=landingGround??groundFeet(cx,cz);
    const deltaFeet=landingFeet-originFeet;
    const distance=Math.hypot((cx-ox)*5,(cz-oz)*5,deltaFeet);
    let validity:PreviewValidity='unknown';
    let reason='Geometria ou visão não confirmada';
    if(!inBounds){validity='blocked';reason='Fora do mapa';}
    else if(Math.hypot((cx-ox)*5,(cz-oz)*5)>distanceFeet+1e-8){
      validity='blocked';reason='Fora do alcance';
    }else if(supported){
      const problem=native&&hf&&models!==undefined
        ? terrainTeleportDestinationProblem(map,hf,token,destination,tokens,distanceFeet,models)
        : teleportDestinationProblem(map,token,destination,tokens,distanceFeet);
      if(problem){validity='blocked';reason=problem==='range'?'Fora do alcance':'Destino indisponível';}
      else if(!requiresSight){validity='valid';reason='Prévia válida';}
      else if(profile&&light){
        const visible=native&&hf&&models!==undefined
          ? terrainTeleportDestinationVisible(map,hf,token,destination,profile,light,models)
          : vision!==undefined&&teleportDestinationVisible(map,token,destination,vision);
        validity=visible?'valid':'blocked';
        reason=visible?'Prévia válida':'Destino sem visão confirmada';
      }
    }else reason='Mapa sem geometria de teleporte atualizada';
    const plane=hf&&models!==undefined&&landingGround!==undefined
      ? modelSupportPlane(models,x,z,side,landingGround):undefined;
    const corners=[[x,z],[x+side,z],[x+side,z+side],[x,z+side]].map(([px,pz])=>
      world(px!,pz!, (plane?planeFeet(plane,px!,pz!):landingFeet)+0.08));
    return {destination,validity,distanceFeet:distance,deltaFeet,corners,center:world(cx,cz,landingFeet+0.08),reason};
  };
  return {origin, evaluate};
}
type Evaluator=ReturnType<typeof createTeleportPreviewEvaluator>;
const COLORS={valid:0x42c98c,blocked:0xef6464,unknown:0xffd166};

/** Projected, local-only guide. Three orthogonal great circles represent the
 * real Euclidean range sphere; they are HUD guides, not scene/fog visibility.
 */
export class TeleportPreview3d {
  private readonly graphics=new Graphics();
  private readonly abort=new AbortController();
  private pointer:{x:number;y:number}|undefined;
  private dirty=false;
  private last:LandingPreview|undefined;
  private lastCell:string|undefined;
  private destroyed=false;

  constructor(
    private readonly scene:SceneManager,
    private readonly evaluator:Evaluator,
    private readonly rangeFeet:number,
    private readonly pick:(x:number,y:number)=>Point|null,
    private readonly onPreview:(preview:LandingPreview|undefined)=>void,
  ){
    this.graphics.eventMode='none';
    scene.hudLayer.addChild(this.graphics);
    const canvas=scene.app.canvas;
    canvas.addEventListener('pointermove',e=>{
      if(e.buttons!==0){this.clearHover();return;}
      this.pointer={x:e.clientX,y:e.clientY};this.dirty=true;
    },{signal:this.abort.signal});
    canvas.addEventListener('pointerleave',()=>this.clearHover(),{signal:this.abort.signal});
    canvas.addEventListener('wheel',()=>{this.dirty=true;},{signal:this.abort.signal});
    scene.app.ticker.add(this.tick);
  }
  private clearHover():void{
    this.pointer=undefined;this.dirty=false;this.lastCell=undefined;this.last=undefined;this.onPreview(undefined);
  }
  private readonly tick=():void=>{
    if(this.destroyed||this.scene.isDestroyed)return;
    if(this.dirty){
      this.dirty=false;
      const p=this.pointer?this.pick(this.pointer.x,this.pointer.y):null;
      if(!p){this.last=undefined;this.lastCell=undefined;this.onPreview(undefined);}
      else{
        const at=snapTeleportDestination(p);
        const key=at.x+':'+at.y;
        if(key!==this.lastCell){this.lastCell=key;this.last=this.evaluator.evaluate(p);this.onPreview(this.last);}
      }
    }
    this.draw();
  };
  private project(p:WorldPoint):Point|null{
    const s=this.scene.worldToCanvasPoint(p);
    if(!s||Math.abs(s.x)>100000||Math.abs(s.y)>100000)return null;
    return s;
  }
  private draw():void{
    const g=this.graphics.clear();
    const o=this.evaluator.origin;
    const radius=this.rangeFeet*METERS_PER_FOOT;
    for(const axis of [0,1,2]){
      let prior:Point|null=null;
      for(let i=0;i<=64;i++){
        const a=i*Math.PI*2/64,c=Math.cos(a)*radius,s=Math.sin(a)*radius;
        const p=this.project({x:o.x+(axis===2?0:c),y:o.y+(axis===0?0:axis===1?s:c),z:o.z+(axis===1?0:s)});
        if(p&&prior)g.moveTo(prior.x,prior.y).lineTo(p.x,p.y);
        prior=p;
      }
      g.stroke({color:0x9bbcff,width:1.5,alpha:0.55});
    }
    const preview=this.last;
    if(!preview)return;
    const color=COLORS[preview.validity];
    const points=preview.corners.map(p=>this.project(p));
    if(points.every((p):p is Point=>p!==null)){
      const first=points[0]!;
      g.moveTo(first.x,first.y);
      for(const p of points.slice(1))g.lineTo(p.x,p.y);
      g.lineTo(first.x,first.y).fill({color,alpha:0.22}).stroke({color,width:2.5,alpha:1});
    }
    const from=this.project(o),to=this.project(preview.center);
    if(from&&to)g.moveTo(from.x,from.y).lineTo(to.x,to.y).stroke({color,width:2,alpha:0.85});
    if(to)g.circle(to.x,to.y,4).fill({color,alpha:1});
  }
  destroy():void{
    if(this.destroyed)return;
    this.destroyed=true;this.abort.abort();this.scene.app.ticker.remove(this.tick);
    this.graphics.destroy();
  }
}
