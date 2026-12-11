/** Standalone translation of RowActionRuntimeBase.ts at upstream f4e01c7.
 * A domain's partition orders registered actions; eligibility is evaluated
 * once against row data and the same list determines presentation and width. */
export interface RowActionDefinition<T> {
  key: string;
  condition?: (data: T) => boolean;
}
export function resolveRowActions<T>(definitions: readonly RowActionDefinition<T>[], data: T, partition: readonly string[] = definitions.map(action => action.key)): string[] {
  const registry = new Map(definitions.map(action => [action.key, action]));
  return [...new Set(partition)].filter(key => {
    const definition = registry.get(key);
    return definition !== undefined && (definition.condition?.(data) ?? true);
  });
}
export function calculateRowActionWidthRems(count: number): number {
  return 1.5 * count + 0.1875;
}
export function getRowActionWidthRems<T>(entries: readonly T[], getActions: (entry: T) => readonly string[], sectionActions: readonly string[] = []): number {
  return calculateRowActionWidthRems(entries.reduce((max, entry) => Math.max(max, getActions(entry).length), Math.max(1, sectionActions.length)));
}

export interface InventoryActionData {
  editable: boolean;
  inspect: boolean;
  read: boolean;
  use: boolean;
  equip: boolean;
  attune: boolean;
}
export const INVENTORY_ROW_ACTIONS: readonly RowActionDefinition<InventoryActionData>[] = [
  { key: 'favorite' },
  { key: 'inspect', condition: d => d.inspect },
  { key: 'read', condition: d => d.editable && d.read },
  { key: 'use', condition: d => d.editable && d.use },
  { key: 'equip', condition: d => d.editable && d.equip },
  { key: 'attune', condition: d => d.editable && d.attune },
  { key: 'remove', condition: d => d.editable },
  { key: 'section' },
];
export const ATTACK_ROW_ACTIONS: readonly RowActionDefinition<boolean>[] = [
  { key: 'favorite' }, { key: 'attack', condition: canRoll => canRoll }, { key: 'damage', condition: canRoll => canRoll }, { key: 'critical', condition: canRoll => canRoll }, { key: 'section' },
];
export const FEATURE_ROW_ACTIONS: readonly RowActionDefinition<{ inFeatures?: boolean; menu?: boolean }>[] = [
  { key: 'favorite' }, { key: 'inspect', condition: data => !data.inFeatures }, { key: 'section' },
  { key: 'menu', condition: data => data.menu === true },
];
export const SPELL_ROW_ACTIONS: readonly RowActionDefinition<{ menu?: boolean }>[] = [
  { key: 'prepare' },
  { key: 'favorite' },
  { key: 'section' },
  { key: 'menu', condition: data => data.menu === true },
];
