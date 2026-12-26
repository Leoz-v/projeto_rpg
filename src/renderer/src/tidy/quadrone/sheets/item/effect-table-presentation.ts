import type { TidyItemEffect, TidyItemSheetData } from '../../host-api';

/** Declaration categories only. Actual temporary/passive/suppressed states
 * require the host's runtime effect context and are not inferred here. */
export function itemEffectSections(entries: readonly TidyItemEffect[]) {
  const sections = [
    { key: 'base', label: 'Efeitos', rows: [] as TidyItemEffect[] },
    { key: 'condition', label: 'Condições declaradas', rows: [] as TidyItemEffect[] },
    { key: 'enchantment', label: 'Encantamentos declarados', rows: [] as TidyItemEffect[] },
  ];
  for (const entry of entries) {
    const section = (entry.configuration?.kind === 'condition' || entry.declarationCategory === 'condition') ? sections[1] : entry.configuration?.kind === 'enchantment' ? sections[2] : sections[0];
    section?.rows.push(entry);
  }
  return sections.filter(section => section.key === 'base' || section.rows.length > 0);
}

/** Show references, not duplicated effect documents. Ambiguous or missing
 * targets stay visible and no traversal of imported cyclic graphs is needed. */
export function itemEffectRiderRows(item: TidyItemSheetData, entry: TidyItemEffect) {
  const riders = entry.configuration?.riders;
  if (!riders) return [];
  return (['activities', 'effects', 'items'] as const).flatMap(kind =>
    (riders[kind] ?? []).map((id, index) => {
      const matches = kind === 'items' ? [] : (item[kind] ?? []).filter(row => row.id === id);
      const resolved = kind !== 'items' && matches.length === 1 && !(kind === 'effects' && id === entry.id);
      return { key: kind + ':' + index, kind, id, name: resolved ? matches[0]?.name ?? id : id,
        unavailable: kind !== 'items' && !resolved };
    }));
}
export function itemEffectTags(entry: TidyItemEffect): string[] {
  const config = entry.configuration;
  return [...new Set([
    ...(config?.statuses ?? []),
    ...(entry.disabled ? ['Desativado'] : []),
    ...(config?.kind === 'enchantment' ? ['Encantamento'] : []),
    ...(config?.transfer ? ['Transferência declarada'] : []),
    ...(config?.magical ? ['Mágico'] : []),
  ])];
}
