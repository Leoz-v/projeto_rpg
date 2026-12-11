import type { KeyboardEvent } from 'react';
import type { MenuEvent } from './FloatingContextMenu';

/** Context-menu invocation from a focused descendant, matching its pointer anchor. */
export function rowMenuKeyboard(event: KeyboardEvent<HTMLElement>, invoke: (event: MenuEvent)=>void) {
  if(event.key!=='ContextMenu' && !(event.shiftKey&&event.key==='F10'))return;
  if(!(event.target instanceof HTMLElement))return;
  const rect=event.target.getBoundingClientRect();
  invoke({clientX:rect.left,clientY:rect.bottom,target:event.target,currentTarget:event.currentTarget,detail:0,preventDefault:()=>event.preventDefault(),stopPropagation:()=>event.stopPropagation()});
}

/** Resolve a unique, unchanged row against the latest authorized projection. */
export function currentMenuRow<T extends {id:string}>(rows:readonly T[], expected:T): T|undefined {
  if(!expected.id.trim())return undefined;
  const matches=rows.filter(row=>row.id===expected.id);
  return matches.length===1 && JSON.stringify(matches[0])===JSON.stringify(expected)?matches[0]:undefined;
}
