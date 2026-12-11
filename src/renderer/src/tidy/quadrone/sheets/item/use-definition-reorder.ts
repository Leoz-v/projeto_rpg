import {useDragCancellation} from '../../features/use-drag-cancellation';
import {staysInDropTarget} from '../../features/drag-lifecycle';
import {useEffect,useRef,useState,type DragEvent,type KeyboardEvent} from 'react';
import type {ContextMenuItem} from '../../context-menu/FloatingContextMenu';
import {reorderDefinition,type DefinitionPosition} from './definition-order';
type Row={id:string};
export function useDefinitionReorder<T extends Row>(params:{scope:string;rows:readonly T[];enabled:boolean;group:(row:T)=>string|undefined;mime:string;onChange:(rows:T[])=>void}) {
  const latest=useRef(params);latest.current=params;
  const snapshot=JSON.stringify(params.rows);
  const drag=useRef<{id:string;scope:string;snapshot:string;source:HTMLElement}|null>(null);
  const [hover,setHover]=useState<{id:string;position:DefinitionPosition}|null>(null);
  const clear=()=>{drag.current=null;setHover(null);};
  useDragCancellation(clear);
  useEffect(()=>{clear();return ()=>{drag.current=null;};},[params.scope,params.enabled,snapshot]);
  const canMove=(id:string)=>{
    const now=latest.current;
    const row=now.rows.find(row=>row.id===id);
    return now.enabled&&now.scope===params.scope&&!!row&&now.group(row)!==undefined&&now.rows.some(other=>other.id!==id&&now.group(other)===now.group(row))&&
      now.rows.every(row=>row.id.trim()!=='')&&new Set(now.rows.map(row=>row.id)).size===now.rows.length;
  };
  const move=(id:string,target:string,position:DefinitionPosition,expected:string)=>{
    const now=latest.current;
    if(!now.enabled||now.scope!==params.scope||JSON.stringify(now.rows)!==expected)return;
    const next=reorderDefinition(now.rows,id,target,position,now.group);
    if(next)now.onChange(next);
  };
  const neighbor=(id:string,direction:-1|1)=>{
    const row=params.rows.find(row=>row.id===id);
    if(!row)return undefined;
    const group=params.group(row);
    if(group===undefined)return undefined;
    const rows=params.rows.filter(row=>params.group(row)===group);
    return rows[rows.findIndex(row=>row.id===id)+direction]?.id;
  };
  const step=(id:string,direction:-1|1)=>{
    const target=neighbor(id,direction);
    if(target)move(id,target,direction<0?'before':'after',snapshot);
  };
  const menu=(id:string):ContextMenuItem[]=>canMove(id)?[
    ...(neighbor(id,-1)?[{id:'order-up',label:'Mover para cima',icon:'fas fa-arrow-up',group:'organize',onSelect:()=>step(id,-1)}]:[]),
    ...(neighbor(id,1)?[{id:'order-down',label:'Mover para baixo',icon:'fas fa-arrow-down',group:'organize',onSelect:()=>step(id,1)}]:[]),
  ]:[];
  const position=(event:DragEvent<HTMLElement>):DefinitionPosition=>{
    const rect=event.currentTarget.getBoundingClientRect();
    return event.clientY<rect.top+rect.height/2?'before':'after';
  };
  const eligible=(event:DragEvent<HTMLElement>,id:string)=>{
    const now=latest.current,source=drag.current;
    return !event.defaultPrevented&&!!source&&now.enabled&&source.scope===now.scope&&source.snapshot===JSON.stringify(now.rows)&&source.source.isConnected&&!source.source.closest('[hidden], [inert], [aria-hidden="true"]')&&event.dataTransfer.types.includes(now.mime)&&
      !!reorderDefinition(now.rows,source.id,id,position(event),now.group);
  };
  const handlers=(id:string,name:string)=>({
    draggable:canMove(id),
    'data-tidy-draggable':canMove(id)?'':undefined,
    tabIndex:canMove(id)?0:undefined,
    'aria-label':canMove(id)?name+' — Alt+seta para reordenar':undefined,
    'aria-keyshortcuts':canMove(id)?'Alt+ArrowUp Alt+ArrowDown':undefined,
    'data-definition-drop-position':hover?.id===id?hover.position:undefined,
    style:hover?.id===id?{boxShadow:'inset 0 '+(hover.position==='before'?'2px':'-2px')+' 0 var(--t5e-color-gold, #9f9275)'}:undefined,
    onDragStart:(event:DragEvent<HTMLElement>)=>{
      if(!canMove(id)){event.preventDefault();return;}
      event.stopPropagation();const now=latest.current;
      drag.current={id,scope:now.scope,snapshot:JSON.stringify(now.rows),source:event.currentTarget};
      event.dataTransfer.effectAllowed='move';event.dataTransfer.setData(now.mime,id);
    },
    onDragEnd:clear,
    onDragOver:(event:DragEvent<HTMLElement>)=>{
      if(!eligible(event,id)){setHover(previous=>previous?.id===id?null:previous);return;}
      event.preventDefault();event.stopPropagation();event.dataTransfer.dropEffect='move';const next=position(event);
      setHover(previous=>previous?.id===id&&previous.position===next?previous:{id,position:next});
    },
    onDragLeave:(event:DragEvent<HTMLElement>)=>{
      if(staysInDropTarget(event.currentTarget,event.relatedTarget))return;
      setHover(previous=>previous?.id===id?null:previous);
    },
    onDrop:(event:DragEvent<HTMLElement>)=>{
      const source=drag.current;
      if(!source||!eligible(event,id)||event.dataTransfer.getData(latest.current.mime)!==source.id){clear();return;}
      event.preventDefault();event.stopPropagation();const next=position(event);clear();move(source.id,id,next,source.snapshot);
    },
  });
  const keyboard=(event:KeyboardEvent<HTMLElement>,id:string)=>{
    if(!canMove(id)||event.target!==event.currentTarget||!event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
    if(event.key!=='ArrowUp'&&event.key!=='ArrowDown')return;
    event.preventDefault();event.stopPropagation();step(id,event.key==='ArrowUp'?-1:1);
  };
  return {handlers,keyboard,menu};
}
