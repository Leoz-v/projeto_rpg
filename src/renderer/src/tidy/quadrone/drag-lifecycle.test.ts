import {describe,it,expect,vi} from 'vitest';
import {attachDragCancellation} from './features/drag-lifecycle';
describe('drag cancellation lifecycle',()=>{
  it('defers drop cleanup until the recipient has read its payload',async()=>{
    const win=new EventTarget(),doc=new EventTarget(),cancel=vi.fn();
    const detach=attachDragCancellation(win,doc,()=>false,cancel);
    win.dispatchEvent(new Event('drop'));
    expect(cancel).not.toHaveBeenCalled();
    await new Promise<void>(resolve=>setTimeout(resolve,0));
    expect(cancel).toHaveBeenCalledTimes(1);
    detach();
  });
  it('does not cancel a subsequent drag from a queued previous drop',async()=>{
    const win=new EventTarget(),doc=new EventTarget(),cancel=vi.fn();
    const detach=attachDragCancellation(win,doc,()=>false,cancel);
    win.dispatchEvent(new Event('drop'));
    win.dispatchEvent(new Event('dragstart'));
    await new Promise<void>(resolve=>setTimeout(resolve,0));
    expect(cancel).toHaveBeenCalledTimes(1);
    detach();
  });
  it('cleans up on cancellation and hidden document but not visible transition',async()=>{
    const win=new EventTarget(),doc=new EventTarget(),cancel=vi.fn();
    let hidden=false;
    const detach=attachDragCancellation(win,doc,()=>hidden,cancel);
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(cancel).not.toHaveBeenCalled();
    hidden=true;doc.dispatchEvent(new Event('visibilitychange'));
    win.dispatchEvent(new Event('dragend'));
    win.dispatchEvent(new Event('blur'));
    const escape=new Event('keydown');Object.defineProperty(escape,'key',{value:'Escape'});win.dispatchEvent(escape);
    expect(cancel).toHaveBeenCalledTimes(4);
    win.dispatchEvent(new Event('drop'));detach();
    win.dispatchEvent(new Event('dragend'));await new Promise<void>(resolve=>setTimeout(resolve,0));
    expect(cancel).toHaveBeenCalledTimes(4);
  });
});
