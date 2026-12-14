import { Graphics } from 'pixi.js';
import type { Point } from '../../../../shared/protocol';
import { METERS_PER_FOOT } from '../terrain/constants';
import type { SceneManager } from './sceneManager';
import { type LandingPreview, type WorldPoint, type createTeleportPreviewEvaluator } from './teleportPreviewEvaluation';

export { createTeleportPreviewEvaluator } from './teleportPreviewEvaluation';
export type { LandingPreview, TeleportPreviewScene } from './teleportPreviewEvaluation';

type Evaluator=ReturnType<typeof createTeleportPreviewEvaluator>;
const COLORS={valid:0x42c98c,blocked:0xef6464,unknown:0xffd166};

/** Projected, local-only guide. Three orthogonal great circles represent the
 * real Euclidean range sphere; they are HUD guides, not scene/fog visibility.
 */
export class TeleportPreview3d {
  private readonly graphics=new Graphics();
  private readonly abort=new AbortController();
  private pointer:{x:number;y:number}|undefined;
  private dirty=true;
  private last:LandingPreview|undefined;
  private selected:LandingPreview|undefined;

  setSelected(destination:Point|undefined):void{
    this.selected=this.evaluator.selectedPreview(destination);
  }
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
    canvas.addEventListener('pointerleave',()=>{this.clearHover();},{signal:this.abort.signal});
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
        const at=this.evaluator.snap(p);
        const key=`${at.x}:${at.y}`;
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
    // One quiet horizontal range guide instead of three crossing HUD circles.
    // Actual vertical distance is still evaluated by the shared validator.
    let prior:Point|null=null;
    for(let i=0;i<=64;i++){
      const a=i*Math.PI*2/64;
      const p=this.project({x:o.x+Math.cos(a)*radius,y:o.y+0.04,z:o.z+Math.sin(a)*radius});
      if(p&&prior)g.moveTo(prior.x,prior.y).lineTo(p.x,p.y);
      prior=p;
    }
    g.stroke({color:0x9bbcff,width:1.5,alpha:0.65});
    if(this.selected){
      const points=this.selected.corners.map(p=>this.project(p));
      if(points.every((p):p is Point=>p!==null)){
        const first=points[0]!;
        g.moveTo(first.x,first.y);
        for(const p of points.slice(1))g.lineTo(p.x,p.y);
        g.lineTo(first.x,first.y).stroke({color:0xffd257,width:3,alpha:1});
      }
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
    const to=this.project(preview.center);
    if(to)g.circle(to.x,to.y,4).fill({color,alpha:1});
  }
  destroy():void{
    if(this.destroyed)return;
    this.destroyed=true;this.abort.abort();
    if(!this.scene.isDestroyed){
      this.scene.app.ticker.remove(this.tick);
      this.graphics.destroy();
    }
  }
}
