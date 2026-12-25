import { configuredTabRows, type ConfigurableTab } from '../../settings/sheet-configuration';
import type { SheetTabsConfiguration } from '../../settings/types';

/** Keep editor validation fields reachable, without restoring unauthorized tabs. */
export function itemSheetTabs<T extends ConfigurableTab>(available: readonly T[], config: SheetTabsConfiguration | undefined,
  { editMode, requireDetails }: { editMode: boolean; requireDetails: boolean }): T[] {
  const rows = configuredTabRows(available, config);
  const visible = rows.filter(tab => editMode || tab.show || (requireDetails && tab.id === 'details'));
  const ids = (visible.length ? visible : rows.slice(0, 1)).map(tab => tab.id);
  return ids.flatMap(id => available.filter(tab => tab.id === id));
}
