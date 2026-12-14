import { spaceSquares } from 'rules-engine/space';
import type { VisionProfile } from 'rules-engine/vision';
import {
  computeMapLightGrid, computeTokenVisionGrid, sampleHeightFeet, isSurfaceHole, type ExtractedPropLight,
  type GameMap, type LightingVisionTokenLike, type Point, type TerrainHeightfield, type Token, WORLD_UNITS_PER_CELL,
} from '../../../../shared/protocol';
import { modelGroundFeet, modelSupportPlane, type TeleportModelProxy } from '../../../../shared/teleport-model-geometry';
import { planeFeet } from '../../../../shared/teleport-surface-mesh';
import {
  snapTeleportCorner, teleportDestinationProblem, teleportMapSight, terrainTeleportLandingIssue, terrainTeleportDestinationVisible, TELEPORT_LANDING_MESSAGES,
} from '../../../../shared/teleportation';
import { METERS_PER_FOOT, TILE_SIZE_METERS } from '../terrain/constants';

export interface TeleportPreviewScene {
  heightfield: TerrainHeightfield | null;
  /** Undefined means the saved scene lacks complete host-compatible proxies. */
  models: readonly TeleportModelProxy[] | undefined;
  bakedPropLights: readonly ExtractedPropLight[];
}
export type WorldPoint = { x: number; y: number; z: number };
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
  map: Pick<GameMap,'id'|'width'|'height'|'scene3d'|'walls'|'fog'|'lighting'|'lights'|'propLightOverrides'|'propLightSettings'>;
  token: LightingVisionTokenLike & Pick<Token,'elevation'>;
  tokens: readonly (LightingVisionTokenLike & Pick<Token,'elevation'>)[];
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
export function snapTeleportDestination(point:Point,side=1):Point{
  return snapTeleportCorner(point,side);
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
  const light=requiresSight&&map.fog.autoEnabled&&profile&&supported
    ? computeMapLightGrid(map,tokens,hf?{heightfield:hf,bakedPropLights}:undefined):undefined;
  const vision=light&&profile&&!native?computeTokenVisionGrid(map,token,profile,light):undefined;

  const snap=(point:Point)=>{
    const ordinary=snapTeleportDestination(point,side);
    if(!native||!hf||!models||point.x<0||point.y<0||point.x>=map.width*unit||point.y>=map.height*unit)return ordinary;
    const px=point.x/unit,pz=point.y/unit;
    const surface=modelGroundFeet(hf,models,px,pz);
    // Model floors need not be aligned to the tabletop grid. On a raised
    // surface, center the creature at the nearest half-cell instead.
    if(surface===undefined||(!isSurfaceHole(hf,px,pz)&&surface<=sampleHeightFeet(hf,px,pz)+0.02))return ordinary;
    return {x:Math.round((px-side/2)*2)*unit/2,y:Math.round((pz-side/2)*2)*unit/2};
  };
  const evaluateDestination=(destination:Point):LandingPreview=>{
    const x=destination.x/unit,z=destination.y/unit,cx=x+side/2,cz=z+side/2;
    const inBounds=x>=0&&z>=0&&x+side<=map.width&&z+side<=map.height;
    const landingGround=inBounds?ground(cx,cz):undefined;
    const landingFeet=landingGround??(inBounds?groundFeet(cx,cz):0);
    const deltaFeet=landingFeet-originFeet;
    const distance=Math.hypot((cx-ox)*5,(cz-oz)*5,deltaFeet);
    let validity:PreviewValidity='unknown';
    let reason='Geometria ou visão não confirmada';
    if(!inBounds){validity='blocked';reason='Fora do mapa';}
    else if(Math.hypot((cx-ox)*5,(cz-oz)*5)>distanceFeet+1e-8){
      validity='blocked';reason='Fora do alcance';
    }else if(supported){
      const problem=native&&hf&&models!==undefined
        ? terrainTeleportLandingIssue(map,hf,token,destination,tokens,distanceFeet,models)
        : teleportDestinationProblem(map,token,destination,tokens,distanceFeet);
      if(problem){validity='blocked';reason=problem==='blocked'?'Destino indisponível (parede ou ocupação)':TELEPORT_LANDING_MESSAGES[problem];}
      else if(!requiresSight){validity='valid';reason='Prévia válida';}
      else if(!map.fog.autoEnabled){
        validity=teleportMapSight(map,token,destination)===true?'valid':'blocked';
        reason=validity==='valid'?'Prévia válida':'Destino fora da área revelada';
      }
      else if(profile&&light){
        const visible=native&&hf&&models!==undefined
          ? terrainTeleportDestinationVisible(map,hf,token,destination,profile,light,models)
          : teleportMapSight(map,token,destination,vision)===true;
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
  /** Manual coordinates and clicks share the same footprint/range validator.
   * Never sample or draw an off-map or noninteger manual input. */
  const selectedPreview=(point:Point|undefined):LandingPreview|undefined=>{
    if(!point||!Number.isSafeInteger(point.x)||!Number.isSafeInteger(point.y)||
      point.x<0||point.y<0||point.x/unit+side>map.width||point.y/unit+side>map.height)return undefined;
    return evaluateDestination(point);
  };
  return {origin, snap, evaluate:(point:Point)=>evaluateDestination(snap(point)),selectedPreview};
}
