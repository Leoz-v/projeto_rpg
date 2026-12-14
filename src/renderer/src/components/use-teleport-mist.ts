import { useEffect,useRef } from 'react';
import type { TableView } from '../../../shared/ipc';
import { deriveTeleportMist,type TeleportMistEvent } from '../canvas/teleport-mist-events';

/** Only the live map subscribes; draft and observer-preview views opt out. */
export function useTeleportMist(view:TableView,enabled:boolean,play:(events:readonly TeleportMistEvent[])=>void):void{
  const previous=useRef(view);
  useEffect(()=>{
    const before=previous.current;
    previous.current=view;
    if(!enabled||before===view)return;
    const events=deriveTeleportMist(before,view);
    if(events.length)play(events);
  },[view,enabled,play]);
}
