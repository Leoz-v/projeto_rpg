import {useEffect,useRef} from 'react';
import {subscribeDragCancellation} from './drag-lifecycle';

/** One subscription per mounted controller; callback always reads latest state. */
export function useDragCancellation(cancel:()=>void):void {
  const latest=useRef(cancel);latest.current=cancel;
  useEffect(()=>subscribeDragCancellation(()=>latest.current()),[]);
}
