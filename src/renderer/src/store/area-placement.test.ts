import { afterEach,describe,expect,it,vi } from 'vitest';
import { cancelAreaPlacement,completeTeleportDraft,getAreaPlacement,startAreaPlacement,type AreaPlacementRequest } from './area-placement';

function draft(selectDestination:NonNullable<NonNullable<AreaPlacementRequest['teleport']>['selectDestination']>):AreaPlacementRequest{
  return {label:'Custom teleport',area:{shape:'cube',size:5,origin:'point'},teleport:{
    entryId:'',part:0,tokenId:'caster',mapId:'map',distanceFeet:30,requiresSight:true,
    draftOwner:'dialog',selectDestination,
  }};
}
afterEach(cancelAreaPlacement);
describe('tabletop teleport draft selection',()=>{
  it('returns coordinates exactly once, then restores the dialog',()=>{
    const select=vi.fn(),request=draft(select);
    startAreaPlacement(request);
    expect(completeTeleportDraft(request,{x:300,y:200})).toBe(true);
    expect(select).toHaveBeenCalledExactlyOnceWith({x:300,y:200});
    expect(getAreaPlacement()).toBeNull();
    expect(completeTeleportDraft(request,{x:400,y:200})).toBe(false);
  });
  it('does not apply a stale or canceled draft',()=>{
    const select=vi.fn(),request=draft(select),next=draft(vi.fn());
    startAreaPlacement(request);
    startAreaPlacement(next);
    expect(completeTeleportDraft(request,{x:300,y:200})).toBe(false);
    expect(select).not.toHaveBeenCalled();
    expect(getAreaPlacement()).toBe(next);
    cancelAreaPlacement();
    expect(completeTeleportDraft(next,{x:300,y:200})).toBe(false);
  });
  it('never completes a deferred host action as a local draft',()=>{
    const request=draft(vi.fn());
    if (!request.teleport) throw new Error('Expected teleport placement');
    delete request.teleport.selectDestination;
    startAreaPlacement(request);
    expect(completeTeleportDraft(request,{x:300,y:200})).toBe(false);
    expect(getAreaPlacement()).toBe(request);
  });
});
