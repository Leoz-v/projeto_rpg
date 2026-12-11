import {useDragCancellation} from './use-drag-cancellation';
import {staysInDropTarget} from './drag-lifecycle';
import { useEffect,useRef,useState,type DragEvent } from 'react';
import type { TidyCharacterContext } from '../types';
import type { ContextMenuItem } from '../context-menu/FloatingContextMenu';
import { canReorderFavorites,favoriteDropPosition,favoriteOrderNeighbor,moveFavorite,sameFavoriteOrder,type FavoritePosition } from './favorite-order';

interface DragSnapshot {id:string;scope:string;source:HTMLElement;visible:string[];order:string[]}

/** Reorder only live identities from this mounted surface. No document transfer. */
export function useFavoriteReorder(ctx:TidyCharacterContext,visibleIds:readonly string[],active:boolean,mime:string,surface:string) {
  const scope=JSON.stringify([ctx.view.state.campaign.id,ctx.view.info.playerId,ctx.character.id,surface]);
  const enabled=active&&!!ctx.moveFavorite&&visibleIds.length>1;
  const latest=useRef({ctx,visibleIds,enabled,scope});
  latest.current={ctx,visibleIds,enabled,scope};
  const drag=useRef<DragSnapshot|null>(null);
  const [hover,setHover]=useState<{id:string;position:FavoritePosition}|null>(null);
  const clear=()=>{drag.current=null;setHover(null);};
  const visibleKey=JSON.stringify(visibleIds),orderKey=JSON.stringify([...ctx.favorites]);
  useDragCancellation(clear);
  useEffect(()=>{clear();return ()=>{drag.current=null;};},[scope,enabled,visibleKey,orderKey]);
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
  const eligible=(event:DragEvent<HTMLElement>,id:string)=>{
    const now=latest.current,source=drag.current;
    return !event.defaultPrevented&&!!source&&now.enabled&&now.scope===source.scope&&source.source.isConnected&&!source.source.closest('[hidden], [inert], [aria-hidden="true"]')&&
      event.dataTransfer.types.includes(mime)&&sameFavoriteOrder(source.visible,now.visibleIds)&&sameFavoriteOrder(source.order,[...now.ctx.favorites])&&
      canReorderFavorites(now.ctx.favorites,now.visibleIds,source.id,id);
  };
  const position=(event:DragEvent<HTMLElement>)=>{
    const rect=event.currentTarget.getBoundingClientRect();
    return favoriteDropPosition(event.clientY,rect.top,rect.height);
  };
  const handlers=(id:string,name:string)=>({
    draggable:enabled,
    tabIndex:enabled?0:undefined,
    'aria-label':enabled?name+' — Alt+seta para reordenar':undefined,
    'aria-keyshortcuts':enabled?'Alt+ArrowUp Alt+ArrowDown':undefined,
    'data-tidy-draggable':enabled?'':undefined,
    'data-favorite-drop-position':hover?.id===id?hover.position:undefined,
    style:hover?.id===id?{boxShadow:'inset 0 '+(hover.position==='before'?'2px':'-2px')+' 0 var(--t5e-color-gold, #9f9275)'}:undefined,
    onDragStart:(event:DragEvent<HTMLElement>)=>{
      const now=latest.current;
      if(now.scope!==scope||!now.enabled||!now.ctx.favorites.has(id)||now.visibleIds.filter(key=>key===id).length!==1){event.preventDefault();return;}
      event.stopPropagation();
      drag.current={id,scope,source:event.currentTarget,visible:[...now.visibleIds],order:[...now.ctx.favorites]};
      event.dataTransfer.effectAllowed='move';event.dataTransfer.setData(mime,id);
    },
    onDragEnd:clear,
    onDragOver:(event:DragEvent<HTMLElement>)=>{
      if(!eligible(event,id)){setHover(previous=>previous?.id===id?null:previous);return;}
      event.preventDefault();event.stopPropagation();event.dataTransfer.dropEffect='move';
      const next=position(event);
      setHover(previous=>previous?.id===id&&previous.position===next?previous:{id,position:next});
    },
    onDragLeave:(event:DragEvent<HTMLElement>)=>{
      if(staysInDropTarget(event.currentTarget,event.relatedTarget))return;
      setHover(previous=>previous?.id===id?null:previous);
    },
    onDrop:(event:DragEvent<HTMLElement>)=>{
      const source=drag.current;
      if(!source||!eligible(event,id)||event.dataTransfer.getData(mime)!==source.id){clear();return;}
      event.preventDefault();event.stopPropagation();
      const next=position(event);clear();move(source.id,id,next);
    },
  });
  const keyboard=(event:import('react').KeyboardEvent<HTMLElement>,id:string)=>{
    if(!enabled||event.target!==event.currentTarget||!event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
    if(event.key!=='ArrowUp'&&event.key!=='ArrowDown')return;
    event.preventDefault();event.stopPropagation();step(id,event.key==='ArrowUp'?-1:1);
  };
  return {enabled,handlers,keyboard,menu};
}
