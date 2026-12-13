import { useListReorder } from '../../features/list-reorder';
import { useRef, type KeyboardEvent } from 'react';
import type {ContextMenuItem} from '../../context-menu/FloatingContextMenu';
import {reorderDefinition,type DefinitionPosition} from './definition-order';
type Row={id:string};
export function useDefinitionReorder<T extends Row>(params:{scope:string;rows:readonly T[];enabled:boolean;group:(row:T)=>string|undefined;onChange:(rows:T[])=>void}) {
  const latest=useRef(params);latest.current=params;
  const snapshot=JSON.stringify(params.rows);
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
  const {list,hover}=useListReorder(JSON.stringify([params.scope,params.enabled,snapshot]),
    (id,target,position)=>params.enabled&&!!reorderDefinition(params.rows,id,target,position,params.group),
    (id,target,position)=>move(id,target,position,snapshot));
  const handlers=(id:string,name:string)=>({
    id,name,kind:'definition' as const,enabled:canMove(id),
    position:hover?.id===id?hover.position:undefined,
  });
  const keyboard=(event:KeyboardEvent<HTMLElement>,id:string)=>{
    if(!canMove(id)||event.target!==event.currentTarget||!event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
    if(event.key!=='ArrowUp'&&event.key!=='ArrowDown')return;
    event.preventDefault();event.stopPropagation();step(id,event.key==='ArrowUp'?-1:1);
  };
  return {list,handlers,keyboard,menu};
}
