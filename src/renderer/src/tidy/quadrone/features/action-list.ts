import type { CharacterSheetView, InventoryLine, TidySpellPresentation } from '../host-api';
import type { SpellbookRow, SpellbookSection } from '../spellbook';

const ACTIVATIONS = [
  ['action', 'Ações — Magias'],
  ['bonus', 'Ações bônus — Magias'],
  ['reaction', 'Reações — Magias'],
  ['other', 'Outras magias'],
] as const;
type Activation = typeof ACTIVATIONS[number][0];
export type ActionSpellGrouping = 'timing' | 'origin';

/** The native spell catalog exposes castingTime text, not Foundry activation
 * objects. Recognize only the explicit canonical English labels and their
 * conditional suffixes. Mixed or unknown casting times remain unclassified. */
export function spellActivation(time?: string): Activation {
  const value = time?.trim().toLowerCase();
  if (!value || /\bor\b/.test(value.split(',')[0] ?? '')) return 'other';
  if (/^bonus action(?:$|,)/.test(value)) return 'bonus';
  if (/^reaction(?:$|,)/.test(value)) return 'reaction';
  if (/^action(?:$|,)/.test(value)) return 'action';
  return 'other';
}

export function actionInventory(lines: readonly InventoryLine[], details: CharacterSheetView['inventoryDetails'], includeConsumables: boolean, includeUsable=true): InventoryLine[] {
  // The host exposes usable items but not an explicit action-inclusion flag.
  if(!includeUsable)return [];
  return lines.filter(line => {
    if (!line.activities?.length && line.use == null && line.scroll?.spell == null && line.charges == null && line.spells == null && line.summon == null) return false;
    const definition = details?.[line.instanceId]?.definition;
    const consumable = line.scroll != null || (typeof definition === 'object' && definition !== null &&
      'consumable' in definition && definition.consumable === true);
    return includeConsumables || !consumable;
  });
}

/** Only recognize unambiguous canonical casting-time labels from the Host. */
export function longSpellCastingTime(time?:string):boolean {
  const value=time?.trim().toLowerCase();
  if(!value)return false;
  const match=/^([1-9]\d*)\s+(minute|hour|day)s?(?:\s*$)/.exec(value);
  return !!match;
}

/** Preserve source identity for duplicated class/grant rows and custom
 * sections. Do not infer damage, duration or effect flags from descriptions. */
export function actionSpellSections(sections: readonly SpellbookSection[], presentation: Readonly<Record<string, TidySpellPresentation>> | undefined,
  options: { limitToCantrips: boolean; hasCastableList: boolean; search: string; includeLongCasting?:boolean; grouping?: ActionSpellGrouping }): SpellbookSection[] {
  const grouped = new Map<Activation, SpellbookRow[]>();
  const custom: SpellbookSection[] = [];
  const query = options.search.trim().toLocaleLowerCase('pt-BR');
  const matches = (row: SpellbookRow, title: string) => [row.name, row.sourceLabel ?? '', title].some(value => value.toLocaleLowerCase('pt-BR').includes(query));
  const eligible = (row: SpellbookRow) => !(row.level !== undefined && row.level > 0 &&
    (options.limitToCantrips || (options.hasCastableList && !row.castable))) &&
    (options.includeLongCasting!==false || !longSpellCastingTime(presentation?.[row.id]?.castingTime));
  if (options.grouping === 'origin') {
    return sections.flatMap(section => {
      const rows = section.rows.filter(row => eligible(row) && matches(row, section.title));
      return rows.length ? [{ ...section, rows }] : [];
    });
  }
  for (const section of sections) {
    const rows = section.rows.filter(eligible);
    if (section.key.startsWith('custom:')) {
      const visible = rows.filter(row => matches(row, section.title));
      if (visible.length) custom.push({ ...section, rows: visible });
      continue;
    }
    for (const row of rows) {
      const activation = spellActivation(presentation?.[row.id]?.castingTime);
      const list = grouped.get(activation) ?? [];
      list.push({ ...row, sourceKey: row.sourceKey ?? section.key, sourceLabel: row.sourceLabel ?? section.title });
      grouped.set(activation, list);
    }
  }
  return [...ACTIVATIONS.flatMap(([key, title]) => {
    const rows = (grouped.get(key) ?? []).filter(row => matches(row, title));
    return rows.length ? [{ key: 'spell:activation:' + key, title, rows }] : [];
  }), ...custom];
}
