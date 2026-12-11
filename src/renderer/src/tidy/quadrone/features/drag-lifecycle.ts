/** Shared native drag cancellation. Drop capture defers cleanup until the
 * synchronous recipient has consumed the payload, even if it stops bubbling. */
export function attachDragCancellation(win:EventTarget,doc:EventTarget,hidden:()=>boolean,cancel:()=>void):()=>void {
  let listening=true;
  let generation=0;
  const capture={capture:true};
  let pending:ReturnType<typeof setTimeout>|undefined;
  const reset=()=>{if(!listening)return;generation++;if(pending!==undefined){clearTimeout(pending);pending=undefined;}cancel();};
  const drop=()=>{
    if(!listening)return;
    const expected=generation;
    if(pending!==undefined)clearTimeout(pending);
    // Native event dispatch can run microtasks between individual listeners.
    pending=setTimeout(()=>{pending=undefined;if(listening&&generation===expected)reset();},0);
  };
  const key=(event:Event)=>{if((event as KeyboardEvent).key==='Escape')reset();};
  const visibility=()=>{if(hidden())reset();};
  win.addEventListener('dragstart',reset,capture);
  win.addEventListener('dragend',reset,capture);
  win.addEventListener('drop',drop,capture);
  win.addEventListener('blur',reset);
  win.addEventListener('keydown',key,capture);
  doc.addEventListener('visibilitychange',visibility);
  return ()=>{
    listening=false;
    if(pending!==undefined)clearTimeout(pending);
    win.removeEventListener('dragstart',reset,capture);
    win.removeEventListener('dragend',reset,capture);
    win.removeEventListener('drop',drop,capture);
    win.removeEventListener('blur',reset);
    win.removeEventListener('keydown',key,capture);
    doc.removeEventListener('visibilitychange',visibility);
  };
}
const subscribers=new Set<()=>void>();
let detach:(()=>void)|undefined;
export function cancelTidyDrags():void {
  for(const cancel of [...subscribers])cancel();
}
export function subscribeDragCancellation(cancel:()=>void):()=>void {
  if(typeof window==='undefined'||typeof document==='undefined')return ()=>{};
  subscribers.add(cancel);
  detach??=attachDragCancellation(window,document,()=>document.hidden,cancelTidyDrags);
  return ()=>{
    subscribers.delete(cancel);
    if(!subscribers.size){detach?.();detach=undefined;}
  };
}
/** Crossing descendants is not leaving the drop recipient. */
export function staysInDropTarget(target:Node,related:EventTarget|null):boolean {
  return typeof Node!=='undefined'&&related instanceof Node&&target.contains(related);
}
