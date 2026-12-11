import { createPortal } from 'react-dom';
import type { ReactNode } from 'react';
import { DocumentSheetDialog } from '../applications/Dialogs';

/** A conjuração usa uma janela própria, sem depender da expansão da linha. */
export function InlineSpellCasting({ spellName, onClose, children }: {
  spellName: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return createPortal(
    <DocumentSheetDialog title="Conjurar magia" subtitle={spellName} iconClass="fas fa-wand-sparkles" onClose={onClose}>
      <div data-tidy-sheet-part="spell-casting-row">{children}</div>
    </DocumentSheetDialog>,
    document.body,
  );
}
