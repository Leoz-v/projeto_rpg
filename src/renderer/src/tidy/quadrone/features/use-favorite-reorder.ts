import { useListReorder } from './list-reorder';
import { useRef, type KeyboardEvent } from 'react';
import type { TidyCharacterContext } from '../types';
import type { ContextMenuItem } from '../context-menu/FloatingContextMenu';
import { canReorderFavorites,favoriteOrderNeighbor,moveFavorite,type FavoritePosition } from './favorite-order';

/** Reorder only live identities from this mounted surface. No document transfer. */
export function useFavoriteReorder(ctx:TidyCharacterContext,visibleIds:readonly string[],active:boolean,surface:string) {
  const scope=JSON.stringify([ctx.view.state.campaign.id,ctx.view.info.playerId,ctx.character.id,surface]);
  const enabled=active&&!!ctx.moveFavorite&&visibleIds.length>1;
  const latest=useRef({ctx,visibleIds,enabled,scope});
  latest.current={ctx,visibleIds,enabled,scope};
  const canDrop=(id:string,target:string,position:FavoritePosition)=>
    enabled&&canReorderFavorites(ctx.favorites,visibleIds,id,target)&&moveFavorite(ctx.favorites,id,target,position)!==ctx.favorites;
  const move=(id:string,target:string,position:FavoritePosition)=>{
    const now=latest.current;
    if(now.scope!==scope||!now.enabled||!canReorderFavorites(now.ctx.favorites,now.visibleIds,id,target))return;
    if(moveFavorite(now.ctx.favorites,id,target,position)===now.ctx.favorites)return;
    now.ctx.moveFavorite?.(id,target,position);
  };
  const step=(id:string,direction:-1|1)=>{
    const now=latest.current;
    if(now.scope!==scope)return;
    const target=favoriteOrderNeighbor(now.visibleIds,id,direction);
    if(target)move(id,target,direction===-1?'before':'after');
  };
  const menu=(id:string):ContextMenuItem[]=>enabled?[
    ...(favoriteOrderNeighbor(visibleIds,id,-1)?[{id:'favorite-up',label:'Mover para cima',icon:'fas fa-arrow-up',group:'organize',onSelect:()=>step(id,-1)}]:[]),
    ...(favoriteOrderNeighbor(visibleIds,id,1)?[{id:'favorite-down',label:'Mover para baixo',icon:'fas fa-arrow-down',group:'organize',onSelect:()=>step(id,1)}]:[]),
  ]:[];
  const {list,hover}=useListReorder(JSON.stringify([scope,enabled,visibleIds,[...ctx.favorites]]),canDrop,move);
  const handlers=(id:string,name:string)=>({
    id,name,kind:'favorite' as const,enabled:enabled&&ctx.favorites.has(id)&&visibleIds.filter(key=>key===id).length===1,
    position:hover?.id===id?hover.position:undefined,
  });
  const keyboard=(event:KeyboardEvent<HTMLElement>,id:string)=>{
    if(!enabled||event.target!==event.currentTarget||!event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
    if(event.key!=='ArrowUp'&&event.key!=='ArrowDown')return;
    event.preventDefault();event.stopPropagation();step(id,event.key==='ArrowUp'?-1:1);
  };
  return {enabled,list,handlers,keyboard,menu};
}
