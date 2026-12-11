import { TooltipButton } from '../tooltips/TooltipButton';
export type ProficiencyValue = 0 | 0.5 | 1 | 2;

const states: Record<ProficiencyValue, { icon: string; label: string }> = {
  0: { icon: 'fa-regular fa-circle', label: 'Sem proficiência' },
  0.5: { icon: 'fa-solid fa-circle-half-stroke', label: 'Meia proficiência' },
  1: { icon: 'fa-solid fa-circle', label: 'Proficiente' },
  // Font Awesome Free does not include the upstream Pro circle-star.
  2: { icon: 'fa-solid fa-star', label: 'Especialização' },
};

export function proficiencyValue(level: 'none' | 'half' | 'proficient' | 'expertise'): ProficiencyValue {
  return level === 'expertise' ? 2 : level === 'proficient' ? 1 : level === 'half' ? 0.5 : 0;
}

/** ProficiencyCycle.svelte's native control shape. Unlike Foundry, the host
 * derives proficiency from sources rather than a writable actor field.
 * Never cycle a derived value or suggest that it can be changed directly. */
export function ProficiencyIndicator({ value, name }: { value: ProficiencyValue; name: string }) {
  const state = states[value];
  return <TooltipButton type="button" className="button button-borderless button-icon-only proficiency"
    data-proficiency={String(value)} disabled
    aria-label={name + ': ' + state.label} title={state.label + ' — derivada das fontes do personagem'}>
    <i className={state.icon} aria-hidden="true" />
  </TooltipButton>;
}
