import { TooltipButton } from '../tooltips/TooltipButton';

export interface SheetModeToggleProps {
  unlocked: boolean;
  label: string;
  title?: string;
  className?: string;
  onToggle: () => void;
}

/** Quadrone sliding pill lock switch for Play/Edit mode consistency across sheets.
 * Retains button semantics (`aria-pressed`, `aria-label`, `title`) so keyboard
 * and E2E automation target the same control across every actor and item sheet. */
export function SheetModeToggle({ unlocked, label, title, className, onToggle }: SheetModeToggleProps) {
  return (
    <TooltipButton
      type="button"
      className={`header-control tidy-mode-pill${unlocked ? ' active' : ''}${className ? ' ' + className : ''}`}
      aria-label={label}
      aria-pressed={unlocked}
      title={title ?? label}
      onClick={onToggle}
    >
      <span className="tidy-mode-pill-thumb" aria-hidden="true">
        <i className={`fas fa-${unlocked ? 'lock-open' : 'lock'}`} />
      </span>
    </TooltipButton>
  );
}
