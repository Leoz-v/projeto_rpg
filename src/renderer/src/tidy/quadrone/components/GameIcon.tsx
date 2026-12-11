import { CONDITION_ICONS } from '../assets/condition-icons';
import { SHEET_ICONS } from '../assets/sheet-icons';

const icons = { ...CONDITION_ICONS, ...SHEET_ICONS };
/** Standalone Dnd5eIcon equivalent. Original Game-icons foreground paths,
 * theme-tinted inline SVGs (no URL, remote resource or data URI). */
export function GameIcon({ name, className = '' }: { name: string; className?: string }) {
  if (!Object.hasOwn(icons, name)) return null;
  const icon = icons[name as keyof typeof icons];
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 512 512" className={`tidy-game-icon ${className}`} fill="currentColor">
      {icon.paths.map((d, index) => <path key={index} d={d} />)}
    </svg>
  );
}
