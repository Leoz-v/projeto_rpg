import type { TidyItemActivity } from '../../host-api';

/** Never infer or edit a resource pool in the table. */
export function activityUsesLabel(uses: TidyItemActivity['uses']): { text: string; title: string } | undefined {
  if (!uses || !Number.isSafeInteger(uses.available) || !Number.isSafeInteger(uses.max) ||
    uses.available < 0 || uses.max < 0 || uses.available > uses.max ||
    (uses.scope !== 'item' && uses.scope !== 'activity')) return undefined;
  const text = `${uses.available}/${uses.max}`;
  const title = [uses.scope === 'item' ? 'Cargas compartilhadas do item' : 'Usos da atividade', text, uses.recovery].filter(Boolean).join(' · ');
  return { text, title };
}
