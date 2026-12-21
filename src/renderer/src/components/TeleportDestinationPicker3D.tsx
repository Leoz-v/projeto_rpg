import { useEffect,useState } from 'react';
import type { VisionProfile } from 'rules-engine/vision';
import type { GameMap,Point,Token } from '../../../shared/protocol';
import { DEFAULT_TARGETING_SETTINGS } from '../canvas/targeting';
import { useTable } from '../store/table';
import { Map3DView } from './Map3DView';

interface Props {
  map:GameMap;
  token:Token;
  distanceFeet:number;
  requiresSight:boolean;
  selected:Point|undefined;
  onSelect:(destination:Point)=>void;
}
const noop=()=>{};
const emptyIds:readonly string[]=[];
const maxima:Record<string,number>={};

/** Isolated map renderer: only writes to the enclosing cast draft, never the
 * global area-placement store or the session. */
export function TeleportDestinationPicker3D({map,token,distanceFeet,requiresSight,selected,onSelect}:Props){
  const table=useTable();
  const view=table.status==='table'?table.view:undefined;
  const tokens=view?.state.tokens,characters=view?.state.characters,maps=view?.state.maps,content=view?.state.content;
  const [profiles,setProfiles]=useState<Record<string,VisionProfile>>({});
  useEffect(()=>{
    let current=true;
    void window.vtt.tokenVisionProfiles().then(result=>{
      if(current&&result.ok)setProfiles(result.value);
    }).catch(()=>{});
    return ()=>{current=false;};
  },[tokens,characters,maps,content]);
  if(!view)return null;
  return <Map3DView view={view} map={map} maxima={maxima} visionProfiles={profiles}
    selectedIds={emptyIds} targetedIds={emptyIds} targetingSettings={DEFAULT_TARGETING_SETTINGS}
    onTargetingSettings={noop} fogTool="none" onFogTool={noop}
    onSelect={noop} onToggleTarget={noop} onTargetToken={noop} onClearTargets={noop}
    onOpenSheet={noop} onStage={noop} isGm={view.info.role==='gm'} onViewerModeChange={noop}
    draftTeleport={{tokenId:token.id,distanceFeet,requiresSight,selected,onSelect}} />;
}
