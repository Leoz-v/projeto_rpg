import { TooltipButton } from '../tooltips/TooltipButton';
import type { ReactNode } from 'react';

/** Standalone host equivalent of upstream row use: Foundry's activity use
 * dialog is unavailable, so mount the host casting workflow after the row.
 * The host owns casting choices, rules and mutation; no local roll/slot logic. */
export function InlineSpellCasting({ spellName, onClose, children }: {
  spellName: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return <div className="tidy5e-embedded-panel" data-tidy-sheet-part="spell-casting-row" role="group" aria-label={'Opções de conjuração: ' + spellName}>
    <TooltipButton type="button" className="button button-borderless button-icon-only" aria-label={'Fechar conjuração: ' + spellName} onClick={onClose}><i className="fas fa-times" aria-hidden="true" /></TooltipButton>
    {children}
  </div>;
}
