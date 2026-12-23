import { useState, type DragEvent } from 'react';
import { activeCompendiumCreatureDrag, consumeCompendiumCreatureDrag, type CompendiumCreatureDrag } from './map-drag';
import { useTabPanelActive } from '../tidy/quadrone/components/TidyPersistentTab';
import { useDragCancellation } from '../tidy/quadrone/features/use-drag-cancellation';
import { staysInDropTarget } from '../tidy/quadrone/features/drag-lifecycle';

/** Reuse the map drag, but consume it here only for a real Compendium creature.
 * Nested composition editors handle the gesture before the enclosing members tab. */
export function useEncounterCreatureDrag(enabled:boolean,onCreature:(creature:CompendiumCreatureDrag)=>void) {
  const active=useTabPanelActive();
  const [over,setOver]=useState(false);
  useDragCancellation(()=>{setOver(false);});
  const eligible=(node:HTMLElement)=>active&&enabled&&node.isConnected&&!node.closest('[hidden],[inert],[aria-hidden="true"]');
  return {over:over&&active&&enabled,handlers:{
    onDragOver:(event:DragEvent<HTMLElement>)=>{
      if(!activeCompendiumCreatureDrag(event.dataTransfer)){setOver(false);return;}
      event.stopPropagation();
      if(!eligible(event.currentTarget)){setOver(false);event.dataTransfer.dropEffect='none';return;}
      event.preventDefault();event.dataTransfer.dropEffect='copy';setOver(true);
    },
    onDragLeave:(event:DragEvent<HTMLElement>)=>{
      if(!staysInDropTarget(event.currentTarget,event.relatedTarget))setOver(false);
    },
    onDrop:(event:DragEvent<HTMLElement>)=>{
      setOver(false);
      if(!activeCompendiumCreatureDrag(event.dataTransfer))return;
      event.preventDefault();event.stopPropagation();
      const creature=consumeCompendiumCreatureDrag(event.dataTransfer);
      if(creature&&eligible(event.currentTarget))onCreature(creature);
    },
  }};
}
