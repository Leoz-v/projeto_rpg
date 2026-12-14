import { describe,expect,it } from 'vitest';
import type { ChatEntry } from '../../../shared/protocol';
import { makeToken } from '../../../shared/protocol/test-fixtures';
import { deriveTeleportMist,mistStillVisible } from './teleport-mist-events';

const token=makeToken({id:'mage',mapId:'map',position:{x:100,y:100}});
const moved={...token,position:{x:600,y:100}};
const entry:ChatEntry={kind:'spell_applied',id:'entry',at:1,authorId:'gm',spellOf:{entryId:'cast',part:0},casterName:'Mage',label:'Misty Step',teleportAnimation:true,results:[{targetTokenId:'mage',targetName:'Mage',notes:[]}]};
const before={rev:4,chatFrom:0,info:{role:'player' as const,playerId:'p'},state:{campaign:{id:'campaign',name:'Campaign'},activeMapId:'map',tokens:{mage:token},chat:[] as ChatEntry[]}};
const after={...before,rev:5,state:{...before.state,tokens:{mage:moved},chat:[entry]}};
describe('teleport mist from projected live snapshots',()=>{
  it('produces exactly two independent endpoints for a confirmed live move',()=>{
    const events=deriveTeleportMist(before,after);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({from:{position:token.position},to:{position:moved.position},tokenId:'mage'});
    expect(deriveTeleportMist(after,after)).toEqual([]);
  });
  it('uses declarative custom departure and arrival presets without consulting spell names',()=>{
    const animation={departure:'flash' as const,arrival:'rings' as const,color:0x123456,durationMs:1000};
    expect(deriveTeleportMist(before,{...after,state:{...after.state,chat:[{...entry,label:'Imported Spell',teleportAnimation:animation}]}})[0]?.animation).toEqual(animation);
    expect(deriveTeleportMist(before,{...after,state:{...after.state,chat:[{...entry,teleportAnimation:{departure:'none',arrival:'none'}}]}})).toEqual([]);
  });
  it('does not animate ordinary movement, replayed chat or skipped revisions',()=>{
    expect(deriveTeleportMist(before,{...after,state:{...after.state,chat:[]}})).toEqual([]);
    expect(deriveTeleportMist({...before,state:{...before.state,chat:[entry]}},after)).toEqual([]);
    expect(deriveTeleportMist(before,{...after,rev:7})).toEqual([]);
    expect(deriveTeleportMist(before,{...after,state:{...after.state,activeMapId:'other'}})).toEqual([]);
  });
  it('suppresses effects if either endpoint is hidden, absent or imprecise',()=>{
    expect(deriveTeleportMist({...before,state:{...before.state,tokens:{}}},after)).toEqual([]);
    expect(deriveTeleportMist(before,{...after,state:{...after.state,tokens:{}}})).toEqual([]);
    expect(deriveTeleportMist(before,{...after,state:{...after.state,tokens:{mage:{...moved,hidden:true}}}})).toEqual([]);
    expect(deriveTeleportMist({...before,state:{...before.state,tokens:{mage:{...token,detectionLevel:'imprecise' as const}}}},after)).toEqual([]);
  });
  it('stops immediately when the token disappears, moves again or the map changes',()=>{
    const [event]=deriveTeleportMist(before,after);
    if(!event)throw new Error('Expected teleport effect');
    expect(mistStillVisible(event,'map',[moved],false)).toBe(true);
    expect(mistStillVisible(event,'map',[],false)).toBe(false);
    expect(mistStillVisible(event,'map',[token],false)).toBe(false);
    expect(mistStillVisible(event,'other',[moved],false)).toBe(false);
  });
});
