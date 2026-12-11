import { useEffect, useState } from 'react';
import { visibleSpellCastRow } from '../spell-casting-row';
import type { SpellbookSection } from '../spellbook';
import type { TidyCharacterContext } from '../types';
import type { ItemTableControls } from '../components/TidyItemTable';

/** One active row per tab, including mixed Actions sections. Closing or
 * filtering a row discards the host form draft rather than restoring it later. */
export function useInlineSpellCasting(ctx: TidyCharacterContext, controls: ItemTableControls, sections: readonly SpellbookSection[]) {
  const [selected, setSelected] = useState<string | undefined>();
  const visible = selected !== undefined && visibleSpellCastRow(selected, sections, controls.layout.sections.hidden,
    controls.collapsed, ctx.canEdit, Boolean(ctx.slots.castSpellForm), ctx.sheet.spellcasting.canCast);
  useEffect(() => {
    if (selected !== undefined && !visible) setSelected(undefined);
  }, [selected, visible]);
  return {
    key: visible ? selected : undefined,
    toggle: (key: string) => setSelected(previous => previous === key ? undefined : key),
    clear: () => setSelected(undefined),
  };
}
