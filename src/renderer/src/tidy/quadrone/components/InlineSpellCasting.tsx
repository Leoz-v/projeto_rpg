import { createPortal } from 'react-dom';
import { useRef, type ReactNode } from 'react';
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
  const close = () => { if (!pending.current) onClose(); };
  const window = (
    <DocumentSheetDialog title={spellName ?? 'Conjurar magia'} subtitle={spellName ? 'Conjuração' : undefined}
      initialTheme={theme} iconClass="fas fa-wand-sparkles" dialogClass="spell-casting-dialog" hideFooter onClose={close}>
      <div data-tidy-sheet-part="spell-casting-row">
        {children({ onCancel: close, onDone: onClose, onPendingChange: value => { pending.current = value; } })}
      </div>
    </DocumentSheetDialog>
  );
  // Também permite renderização estática dos componentes nos testes.
  return typeof document === 'undefined' ? window : createPortal(window, document.body);
}
