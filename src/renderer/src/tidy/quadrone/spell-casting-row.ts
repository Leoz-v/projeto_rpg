import type { SpellbookRow, SpellbookSection } from './spellbook';

/** Keep duplicated spell IDs from class/grant/custom sections independent. */
export function spellCastRowKey(sectionKey: string, row: SpellbookRow): string {
  return JSON.stringify([sectionKey, row.sourceKey, row.id]);
}

/** Use host eligibility rather than guessing from preparation or slot counts. */
export function canCastSpellRow(row: SpellbookRow, canEdit: boolean, hasForm: boolean, canCast: boolean | undefined): boolean {
  return row.castable && canEdit && hasForm && canCast !== false;
}

export function visibleSpellCastRow(key: string, sections: readonly SpellbookSection[], hidden: readonly string[], collapsed: ReadonlySet<string>, canEdit: boolean, hasForm: boolean, canCast: boolean | undefined): boolean {
  return sections.some(section => !hidden.includes(section.key) && !collapsed.has(section.key) &&
    section.rows.some(row => spellCastRowKey(section.key, row) === key && canCastSpellRow(row, canEdit, hasForm, canCast)));
}
