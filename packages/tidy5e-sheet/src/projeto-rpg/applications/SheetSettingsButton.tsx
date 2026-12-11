import { TooltipButton } from '../tooltips/TooltipButton';
import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { TidySheetSettingsDialog } from './SettingsDialogs';
import type { TidySheetSettingsDialogProps } from './SettingsDialogs';

export function SheetSettingsButton({onOpenChange,requestedPane,...props}: Omit<TidySheetSettingsDialogProps,'onClose'> & {onOpenChange?: (open:boolean)=>void; requestedPane?: 'traits' | null}) {
  const button=useRef<HTMLButtonElement>(null);
  const [localOpen,setOpen]=useState(false);
  const open=localOpen || requestedPane === 'traits';
  const close=()=>{setOpen(false);onOpenChange?.(false);};
  return <>
    <TooltipButton ref={button} type="button" className="header-control" aria-label="Configurações da ficha" title="Configurações da ficha" aria-haspopup="dialog" onClick={()=>{setOpen(true);onOpenChange?.(true);}}><i className="fas fa-cog" aria-hidden="true" /></TooltipButton>
    {open&&button.current&&createPortal(<TidySheetSettingsDialog {...props} initialPane={requestedPane ?? props.initialPane} onClose={close}/>,button.current.ownerDocument.body)}
  </>;
}
