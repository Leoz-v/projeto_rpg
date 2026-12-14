import type { ChatEntry, Point, SessionState, Token } from '../../../shared/protocol';
import type { TableView } from '../../../shared/ipc';
import type { TeleportAnimation } from 'rules-engine/schemas';

export type MistEndpoint=Pick<Token,'position'|'size'|'elevation'>;
export interface TeleportMistEvent {
  id:string;
  mapId:string;
  tokenId:string;
  from:MistEndpoint;
  to:MistEndpoint;
  animation:TeleportAnimation;
}

export const DEFAULT_TELEPORT_ANIMATION:Readonly<TeleportAnimation>={departure:'mist',arrival:'mist'};

type MistToken=MistEndpoint&Pick<Token,'id'|'mapId'|'hidden'|'detectionLevel'>;
type MistSnapshot={
  rev:number;
  chatFrom:number;
  info:Pick<TableView['info'],'role'|'playerId'>;
  state:Pick<SessionState,'activeMapId'|'campaign'>&{tokens:Readonly<Record<string,MistToken>>;chat:readonly ChatEntry[]};
};

function precise(token:MistToken|undefined,gm:boolean):token is MistToken {
  return token!==undefined&&(gm||(!token.hidden&&token.detectionLevel!=='imprecise'));
}
function endpoint(t:MistToken):MistEndpoint {
  return {position:{...t.position},size:t.size,elevation:t.elevation};
}
function samePosition(a:Point,b:Point):boolean{return a.x===b.x&&a.y===b.y;}

/** A confirmed live transition only. Endpoints come exclusively from two
 * adjacent, already-redacted snapshots, never from chat coordinates. A token
 * that was unseen at either endpoint produces no animation for that viewer.
 * Chat history, map switches, reconnects and gaps intentionally do not replay.
 */
export function deriveTeleportMist(before:MistSnapshot,after:MistSnapshot):TeleportMistEvent[]{
  const a=before.state,b=after.state;
  if(after.rev!==before.rev+1||a.campaign.id!==b.campaign.id||
     before.info.playerId!==after.info.playerId||before.info.role!==after.info.role||
     !b.activeMapId||a.activeMapId!==b.activeMapId)return [];
  const end=before.chatFrom+a.chat.length;
  if(after.chatFrom>end||after.chatFrom+b.chat.length<=end)return [];
  const oldIds=new Set(a.chat.map(e=>e.id));
  const gm=after.info.role==='gm';
  const events:TeleportMistEvent[]=[];
  const animated=new Set<string>();
  for(const entry of b.chat.slice(Math.max(0,end-after.chatFrom))){
    if(entry.kind!=='spell_applied'||!entry.teleportAnimation||oldIds.has(entry.id))continue;
    const animation=entry.teleportAnimation===true?DEFAULT_TELEPORT_ANIMATION:entry.teleportAnimation;
    if(animation.departure==='none'&&animation.arrival==='none')continue;
    for(const result of entry.results){
      const id=result.targetTokenId,from=a.tokens[id],to=b.tokens[id];
      if(animated.has(id)||!precise(from,gm)||!precise(to,gm)||
        from.mapId!==b.activeMapId||to.mapId!==from.mapId||
        (samePosition(from.position,to.position)&&from.elevation===to.elevation))continue;
      animated.add(id);
      events.push({id:entry.id,mapId:to.mapId,tokenId:id,from:endpoint(from),to:endpoint(to),animation:{...animation}});
    }
  }
  return events;
}

/** Stop drawing immediately if the map/visibility/token changes again. */
export function mistStillVisible(event:TeleportMistEvent,mapId:string|undefined,tokens:readonly MistToken[],gm:boolean):boolean{
  if(mapId!==event.mapId)return false;
  const t=tokens.find(token=>token.id===event.tokenId);
  return precise(t,gm)&&t.mapId===mapId&&samePosition(t.position,event.to.position)&&t.elevation===event.to.elevation;
}
