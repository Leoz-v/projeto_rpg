import { useEffect,useRef } from 'react';
import type { TableView } from '../../../shared/ipc';
import type { TeleportMistEvent } from '../canvas/teleport-mist-events';
import { readLiveTeleportMist,teleportMistSequence } from '../store/table';

/** The store records live confirmed transitions before React can coalesce
 * renders. A new map renderer never replays old chat or old effects. */
export function useTeleportMist(view:TableView,enabled:boolean,play:(events:readonly TeleportMistEvent[])=>void):void{
  const cursor=useRef(teleportMistSequence());
  useEffect(()=>{
    const events=readLiveTeleportMist(cursor.current);
    cursor.current=teleportMistSequence();
    if(enabled&&events.length)play(events);
  },[view,enabled,play]);
}
