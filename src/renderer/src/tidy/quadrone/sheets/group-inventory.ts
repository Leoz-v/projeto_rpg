import type { TidyContainerItem, TidyGroupMember } from '../host-api';
import { containerInventoryColumns, containerItemValue, inlineContainerStatus } from './container-inventory';
import { knownNumber } from './group-statistics';

/** Group weapon/default inventory partition and native widths at f4e01c7.
 * Unsupported optional columns are omitted rather than populated with defaults. */
export function groupInventoryColumns(kind: string, rows: readonly TidyContainerItem[]) {
  if (kind === 'container') return containerInventoryColumns(kind);
  const loot = kind === 'loot';
  const consumable = kind === 'consumable';
  return [
    ...(!loot && rows.some(item => item.uses !== undefined) ? [{key:'uses',label:'Usos',widthRems:4,priority:consumable ? 300 : 400}] : []),
    ...(!loot && rows.some(item => item.activationTime !== undefined) ? [{key:'time',label:'Tempo',widthRems:4,priority:500}] : []),
    ...(rows.some(item => item.price !== undefined) ? [{key:'price',label:'Preço',widthRems:5.5,priority:loot || consumable ? 200 : 100}] : []),
    ...containerInventoryColumns(kind),
  ];
}

export function groupInventoryCellValue(item: TidyContainerItem, key: string): string {
  if (key === 'uses') {
    const value = knownNumber(item.uses?.value), max = knownNumber(item.uses?.max);
    return value === undefined || max === undefined || value < 0 || max < 0 ? '—' : value + '/' + max;
  }
  if (key === 'time') return item.activationTime?.trim() || '—';
  if (key === 'price') {
    const value = knownNumber(item.price?.value);
    return value === undefined || value < 0 || !item.price?.denomination.trim() ? '—' : value.toLocaleString('pt-BR', {maximumFractionDigits:2}) + ' ' + item.price.denomination;
  }
  return containerItemValue(item, key);
}

/** Do not infer death, currency value, or load from unavailable/hidden data. */
export function groupInventoryMemberSummary(member: TidyGroupMember) {
  return member.canObserve === false ? undefined : member.inventorySummary;
}

/** Use stable stock identity across sorting/filtering; duplicates are never expandable. */
export function groupInventoryExpansionKey(item: TidyContainerItem, groupId: string, items: readonly TidyContainerItem[]): string | undefined {
  return inlineContainerStatus(item, [groupId], items) === 'invalid' ? undefined : item.id;
}
