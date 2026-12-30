import { Graphics } from 'pixi.js';
import type { Point } from '../../../shared/protocol';
import type { TeleportMistEvent } from './teleport-mist-events';

export const MIST_DURATION_MS=1100;
interface MistCenter extends Point { radius:number }
type Active={event:TeleportMistEvent;started:number|null};
type Project=(event:TeleportMistEvent)=>readonly (MistCenter|null)[];

export function prefersReducedMistMotion():boolean {
  return typeof window!=='undefined'&&typeof window.matchMedia==='function'&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Reusable local teleport VFX. No assets, scripts, sound or network writes.
 * Independent departure and arrival presets never draw a path between them. */
export class TeleportMist {
  readonly graphics=new Graphics();
  private active:Active[]=[];
  constructor(){
    this.graphics.eventMode='none';
  }
  play(events:readonly TeleportMistEvent[]):void{
    this.active=[...this.active,...events.map(event=>({event,started:null}))].slice(-12);
  }
  /** Se há névoa na tela: o quadro seguinte ao fim ainda a apaga. */
  get playing():boolean{return this.active.length>0;}
  tick(project:Project,visible:(event:TeleportMistEvent)=>boolean):void{
    if(!this.playing)return;
    const g=this.graphics.clear();
    const reduced=prefersReducedMistMotion();
    const now=performance.now();
    this.active=this.active.filter(({event,started})=>(started===null||now-started<(event.animation.durationMs??MIST_DURATION_MS))&&visible(event));
    for(const item of this.active){
      item.started??=now;
      const {event,started}=item;
      const progress=Math.max(0,(now-started)/(event.animation.durationMs??MIST_DURATION_MS));
      project(event).forEach((center,index)=>{
        if(!center||!Number.isFinite(center.x)||!Number.isFinite(center.y)||center.radius<=0)return;
        const p=reduced?0.4:Math.max(0.08,Math.min(1,(progress-index*0.08)/0.92));
        const alpha=reduced?0.75:Math.sin(Math.PI*p);
        if(alpha<=0)return;
        const {x,y,radius:r}=center;
        const preset=index===0?event.animation.departure:event.animation.arrival;
        if(preset==='none')return;
        const color=event.animation.color??(preset==='mist'?0xc4d4ec:preset==='flash'?0xffefd4:0xa7baff);
        if(preset==='flash'){
          g.circle(x,y,r*(0.35+0.9*p)).fill({color,alpha:0.48*alpha});
          g.circle(x,y,r*(0.2+0.3*p)).fill({color:0xffffff,alpha:0.7*alpha});
          return;
        }
        if(preset==='rings'){
          for(let i=0;i<3;i++){
            const radius=r*(0.25+i*0.23+p*0.65);
            g.circle(x,y,radius).stroke({color,alpha:alpha*(0.85-i*0.19),width:Math.max(1,r*0.045)});
          }
          return;
        }
        g.circle(x,y,r*(0.45+0.75*p)).stroke({color:event.animation.color??0xe2e9ff,alpha:0.55*alpha,width:Math.max(1,r*0.055)});
        for(let i=0;i<14;i++){
          const angle=i*2.399963+index*0.9+p*0.7;
          const distance=r*(0.15+(i%5)*0.13+p*0.38);
          const cx=x+Math.cos(angle)*distance,cy=y+Math.sin(angle)*distance*0.72;
          const puff=r*(0.11+(i%3)*0.055)*(0.8+p*0.65);
          g.circle(cx,cy,puff).fill({color:i%3===0?0xffffff:color,alpha:0.36*alpha});
          g.circle(cx,cy,puff*0.55).fill({color:0xf5f7ff,alpha:0.33*alpha});
        }
      });
    }
  }
  clear():void{this.active=[];this.graphics.clear();}
}
