import { TooltipButton } from '../tooltips/TooltipButton';

export interface SheetModeToggleProps {
  unlocked: boolean;
  label: string;
  title?: string;
  useTooltip?: boolean;
  className?: string;
  onToggle: () => void;
}

/** Quadrone sliding pill lock switch for Play/Edit mode consistency across sheets.
 * Retains button semantics (`aria-pressed`, `aria-label`, `title`) so keyboard
 * and E2E automation target the same control across every actor and item sheet. */
export function SheetModeToggle({ unlocked, label, title, useTooltip = false, className, onToggle }: SheetModeToggleProps) {
  const classes = `header-control tidy-mode-pill${unlocked ? ' active' : ''}${className ? ' ' + className : ''}`;
  const thumb = (
    <span className="tidy-mode-pill-thumb" aria-hidden="true">
      <i className={`fas fa-${unlocked ? 'lock-open' : 'lock'}`} />
    </span>
  );
  if (useTooltip) {
    return (
      <TooltipButton
        type="button"
        className={classes}
        aria-label={label}
        aria-pressed={unlocked}
        title={title ?? label}
        onClick={onToggle}
      >
        {thumb}
      </TooltipButton>
    );
  }
  return (
    <button
      type="button"
      className={classes}
      aria-label={label}
      aria-pressed={unlocked}
      title={title ?? label}
      onClick={onToggle}
    >
      {thumb}
    </button>
  );
}
