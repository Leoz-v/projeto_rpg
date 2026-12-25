import type { InventoryLine } from '../host-api';

export type InventoryActivityRoute = 'scroll' | 'inline' | 'sheet';
export function inventoryActivityRoute(line: InventoryLine, capabilities: {
  canEdit: boolean; useForm: boolean; chargesForm: boolean; itemSheet: boolean;
}): InventoryActivityRoute | undefined {
  if (!capabilities.canEdit) return undefined;
  if (line.activities?.length && capabilities.itemSheet) return 'sheet';
  if (line.scroll?.spell != null) return 'scroll';
  if (line.summon != null && capabilities.itemSheet) return 'sheet';
  if ((line.use != null && capabilities.useForm) ||
      ((line.charges != null || line.spells != null) && capabilities.chargesForm)) return 'inline';
  return undefined;
}

/** Only mount interaction controls for a live row in a visible section. */
export function visibleInventoryRow(id: string, sections: readonly { key: string; rows: readonly Pick<InventoryLine, 'instanceId'>[] }[],
  hidden: readonly string[], collapsed: ReadonlySet<string>): boolean {
  return sections.some(section => !hidden.includes(section.key) && !collapsed.has(section.key) &&
    section.rows.some(row => row.instanceId === id));
}
