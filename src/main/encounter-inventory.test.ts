import { describe, expect, it } from 'vitest';
import { loadSrdCompendium } from 'rules-engine';
import type { TableView } from '../shared/ipc';
import type { SavedEncounter } from '../shared/protocol';
import { encounterInventorySnapshot } from './encounter-inventory';

describe('encounter inventory snapshot',()=>{
  const encounter:SavedEncounter={id:'encounter',name:'Tesouro',description:'',mapId:'map',tokenIds:[],revision:7,inventory:{
    currency:{cp:0,sp:0,ep:0,gp:0,pp:0},
    items:[{instanceId:'ordinary',itemId:'rope',quantity:3,equipped:false,attuned:false},
      {instanceId:'magic',itemId:'weapon_plus',baseItemId:'longsword',variantId:'plus_1',quantity:1,equipped:false,attuned:false},
      {instanceId:'unknown',itemId:'missing_item',quantity:2,equipped:false,attuned:false}],
  }};
  const view={rev:10,info:{role:'gm',playerId:'gm'},state:{campaign:{id:'campaign'},encounters:{[encounter.id]:encounter}}} as TableView;
  const compendium=loadSrdCompendium();
  const lookup=()=>({image:'a'.repeat(64)});
  it('resolves stock and real instance reference metadata, never invents unknown price or actor powers',()=>{
    const snapshot=encounterInventorySnapshot(view,encounter.id,compendium,lookup);
    expect(snapshot).toMatchObject({campaignId:'campaign',playerId:'gm',encounterId:'encounter',revision:7});
    const [rope,magic,unknown]=snapshot?.items??[];
    expect(rope).toMatchObject({id:'ordinary',name:'Rope',quantity:3,kind:'equipment',price:{value:1,denomination:'gp'},line:{active:false,quantity:3},detail:{definition:{id:'rope'},image:'vtt-asset://'+'a'.repeat(64)}});
    expect(magic).toMatchObject({kind:'weapon',rarity:'uncommon',line:{kind:'weapon',active:false},detail:{definition:{id:'weapon_plus'},base:{id:'longsword'},variantId:'plus_1'}});
    expect(unknown).toMatchObject({id:'unknown',quantity:2});
    expect(unknown?.detail).toBeUndefined();
    expect(unknown?.price).toBeUndefined();
    expect(unknown?.weight).toBeUndefined();
  });
  it('refuses player access even when accidentally given unfiltered records',()=>{
    expect(encounterInventorySnapshot({...view,info:{...view.info,role:'player'}},encounter.id,compendium,lookup)).toBeNull();
    expect(encounterInventorySnapshot(view,'missing',compendium,lookup)).toBeNull();
  });
});
