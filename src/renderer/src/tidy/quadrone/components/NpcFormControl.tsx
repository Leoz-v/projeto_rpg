import { useId, useRef, useState, type ReactNode } from 'react';
import { SafeExtension } from './ExtensionBoundary';

export interface NpcFormControlRequest {
  pending: boolean;
  execute: (action: () => Promise<string | null>) => void;
}

export interface NpcFormControls {
  render: (request: NpcFormControlRequest) => ReactNode;
}

/** Host-owned form selection in the existing sheet configuration dialog
 * styling. The window action remains reachable even without a resolved block. */
export function NpcFormControl({ controls, pending, execute, error }: {
  controls: NpcFormControls;
  pending: boolean;
  error?: string | null;
  execute: NpcFormControlRequest['execute'];
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [open, setOpen] = useState(false);
  const close = () => {
    dialog.current?.close();
    setOpen(false);
  };
  return <>
    <button type="button" className="header-control" title="Forma da criatura"
      aria-label="Forma da criatura" aria-haspopup="dialog" aria-expanded={open}
      onClick={() => { if (dialog.current && !dialog.current.open) { dialog.current.showModal(); setOpen(true); } }}>
      <i className="fa-solid fa-shapes" aria-hidden="true" /><span>Forma</span>
    </button>
    <dialog ref={dialog} className="tidy-skill-config" aria-labelledby={heading}
      onClose={() => setOpen(false)}
      onCancel={event => { event.preventDefault(); event.stopPropagation(); close(); }}
      onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); } }}>
      <h2 id={heading}>Forma da criatura</h2>
      {error && <p role="alert" className="color-text-lighter">{error}</p>}
      {open && <SafeExtension id="npc-form-controls" context={null} render={() => controls.render({ pending, execute })} />}
      <button type="button" className="button button-secondary" onClick={close}>Fechar</button>
    </dialog>
  </>;
}
