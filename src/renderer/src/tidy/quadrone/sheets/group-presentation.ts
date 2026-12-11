import type { TidyGroupSheetData, TidyGroupTravel } from '../host-api';

export type GroupPresentationField = 'name' | 'xpPool' | 'summary' | 'description';
export type GroupPresentationEdit = { field: GroupPresentationField; text: string; expectedRevision: number };
export type GroupPresentationUpdate = { groupId: string; expectedRevision: number; field: GroupPresentationField; value: string | number };

export function groupFieldText(group: TidyGroupSheetData, field: GroupPresentationField): string {
  const value = group[field];
  return value === undefined ? '' : String(value);
}

export function groupPresentationUpdate(group: TidyGroupSheetData, edit: GroupPresentationEdit): GroupPresentationUpdate | undefined {
  if (!Number.isSafeInteger(group.revision) || group.revision !== edit.expectedRevision) return undefined;
  let value: string | number = edit.text;
  if (edit.field === 'name') {
    value = edit.text.trim();
    if (!value) return undefined;
  }
  if (edit.field === 'xpPool') {
    if (group.xpPool === undefined || !/^\d+$/.test(edit.text.trim())) return undefined;
    value = Number(edit.text);
    if (!Number.isSafeInteger(value) || value < 0) return undefined;
  }
  return {groupId:group.id, expectedRevision:edit.expectedRevision, field:edit.field, value};
}

export function adjacentGroupPace(travel: TidyGroupTravel | undefined, delta: -1 | 1) {
  if (!travel || new Set(travel.options.map(option=>option.key)).size !== travel.options.length) return undefined;
  const index = travel.options.findIndex(option=>option.key===travel.currentKey);
  return index < 0 ? undefined : travel.options[index+delta];
}
