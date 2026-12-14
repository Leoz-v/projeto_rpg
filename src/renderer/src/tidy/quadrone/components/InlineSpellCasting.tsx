import { createPortal } from 'react-dom';
import { useId, useRef, type ReactNode } from 'react';
import { TeleportDraftOwnerContext, useAreaPlacement } from '../../../store/area-placement';
import { DocumentSheetDialog } from '../applications/Dialogs';
import type { TidyTheme } from '../types';

interface CastingDialogControls {
  onCancel: () => void;
  onDone: () => void;
  onPendingChange: (pending: boolean) => void;
}

/** A conjuração usa a mesma janela e o tema da ficha, com um único rodapé. */
export function InlineSpellCasting({ spellName, theme, onClose, children }: {
  spellName?: string;
  theme: TidyTheme;
  onClose: () => void;
  children: (controls: CastingDialogControls) => ReactNode;
}) {
  const pending = useRef(false);
  const owner=useId();
  const placing=useAreaPlacement();
  const suspended=placing?.teleport?.draftOwner===owner;
  const close = () => { if (!pending.current) onClose(); };
  const window = (
    <DocumentSheetDialog title={spellName ?? 'Conjurar magia'} subtitle={spellName ? 'Conjuração' : undefined}
      initialTheme={theme} iconClass="fas fa-wand-sparkles" dialogClass="spell-casting-dialog" hideFooter suspended={suspended} onClose={close}>
      <div data-tidy-sheet-part="spell-casting-row">
        <TeleportDraftOwnerContext.Provider value={owner}>
          {children({ onCancel: close, onDone: onClose, onPendingChange: value => { pending.current = value; } })}
        </TeleportDraftOwnerContext.Provider>
      </div>
    </DocumentSheetDialog>
  );
  // Também permite renderização estática dos componentes nos testes.
  return typeof document === 'undefined' ? window : createPortal(window, document.body);
}
