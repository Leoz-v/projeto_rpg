import { type RefObject, useEffect, useState } from 'react';

/** Quadrone character thresholds from upstream AbilitiesContainer.svelte.
 * The constant accounts for portrait/vitals, AC, initiative and header spacing.
 */
export function characterAbilityLayout(widthRems: number, abilityCount: number): '' | 'abilities-size-small' | 'abilities-size-compact' {
  if (!Number.isFinite(widthRems) || widthRems <= 0) return '';
  const compactThreshold = abilityCount * 3.5 + 20.5;
  const smallThreshold = abilityCount * 4 + 20.5;
  if (widthRems < compactThreshold) return 'abilities-size-compact';
  if (widthRems < smallThreshold) return 'abilities-size-small';
  return '';
}

/** Observe the actual sheet, not the viewport (floating windows resize independently). */
export function useCharacterAbilityLayout(headerRef: RefObject<HTMLElement | null>, abilityCount: number, enabled = true) {
  const [layout, setLayout] = useState<ReturnType<typeof characterAbilityLayout>>('');
  useEffect(() => {
    if (!enabled) return;
    const sheet = headerRef.current?.closest('.tidy5e-sheet');
    if (!sheet) return;
    const update = () => {
      const rem = parseFloat(getComputedStyle(sheet.ownerDocument.documentElement).fontSize) || 16;
      setLayout(characterAbilityLayout(sheet.getBoundingClientRect().width / rem, abilityCount));
    };
    update();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update);
      return () => window.removeEventListener('resize', update);
    }
    const observer = new ResizeObserver(update);
    observer.observe(sheet);
    return () => observer.disconnect();
  }, [headerRef, abilityCount, enabled]);
  return layout;
}
