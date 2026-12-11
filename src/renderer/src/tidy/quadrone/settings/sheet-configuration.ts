import type { SheetTabConfigEntry, SheetTabsConfiguration, TidySettingsState, SheetHeaderControlConfiguration } from './types';
import { useTidySettings } from './store';

export interface SheetConfigurationTarget { documentName: string; type: string; id?: string }
export interface ConfigurableTab { id: string; title: string; iconClass?: string }
export interface ConfigurableControl { id: string; label: string; icon: string }

/** Preferences are presentation only. Callers must filter host permissions and
 * capabilities before applying them; persisted IDs cannot grant access. */
export function effectiveTabConfiguration(settings: TidySettingsState, target: SheetConfigurationTarget): SheetTabsConfiguration | undefined {
  const personal = target.id === undefined ? undefined : settings.documentTabConfiguration[JSON.stringify([target.documentName, target.type, target.id])];
  return personal && Object.keys(personal.tabs).length ? personal : settings.tabConfiguration[target.documentName]?.[target.type];
}
export function documentConfigurationKey(target: SheetConfigurationTarget): string {
  return JSON.stringify([target.documentName, target.type, target.id]);
}
export function configuredTabRows<T extends ConfigurableTab>(tabs: readonly T[], config?: SheetTabsConfiguration): (T & { show: boolean })[] {
  const lastOrder=Math.max(-1,...Object.values(config?.tabs??{}).map(entry=>entry.order));
  return tabs.map((tab, index) => {
    const entry = Object.hasOwn(config?.tabs ?? {}, tab.id) ? config?.tabs[tab.id] : undefined;
    return { ...tab, show: entry?.show ?? true, order: entry?.order ?? lastOrder+1+index, index };
  }).sort((a,b) => a.order - b.order || a.index - b.index);
}
export function applyTabConfiguration<T extends ConfigurableTab>(tabs: readonly T[], config?: SheetTabsConfiguration): T[] {
  const rows = configuredTabRows(tabs, config);
  const visible = rows.filter(row => row.show);
  // Never leave a sheet with no reachable content after capabilities change.
  const ids = (visible.length ? visible : rows.slice(0,1)).map(row => row.id);
  return ids.flatMap(id => tabs.filter(tab => tab.id === id));
}
export function toTabConfiguration(rows: readonly (ConfigurableTab & { show: boolean })[], previous?: SheetTabsConfiguration): SheetTabsConfiguration {
  const entries: Record<string, SheetTabConfigEntry> = Object.fromEntries(rows.map((row, order) => [row.id, {
    key: row.id, order, show: row.show, visibilityLevel: previous?.tabs[row.id]?.visibilityLevel ?? 0,
  }]));
  return { tabs: { ...previous?.tabs, ...entries } };
}
export function useConfiguredTabs<T extends ConfigurableTab>(tabs: readonly T[], target: SheetConfigurationTarget): T[] {
  return applyTabConfiguration(tabs, effectiveTabConfiguration(useTidySettings(), target));
}
export function partitionHeaderControls<T extends ConfigurableControl>(controls: readonly T[], config?: SheetHeaderControlConfiguration) {
  const menu = new Set(config?.menu ?? []);
  const headerOrder = config?.header ?? [];
  const ordered = (items: readonly T[], order: readonly string[]) => [...items].sort((a,b) => {
    const index = (id: string) => { const i = order.indexOf(id); return i < 0 ? Number.MAX_SAFE_INTEGER : i; };
    return index(a.id) - index(b.id);
  });
  return { header: ordered(controls.filter(c => !menu.has(c.id)), headerOrder), menu: ordered(controls.filter(c => menu.has(c.id)), config?.menu ?? []) };
}
export function effectiveHeaderConfiguration(settings: TidySettingsState, target: SheetConfigurationTarget): SheetHeaderControlConfiguration | undefined {
  const personal = target.id === undefined ? undefined : settings.documentHeaderControlConfiguration[documentConfigurationKey(target)];
  return personal ?? settings.headerControlConfiguration[target.documentName]?.[target.type];
}

/** Change only the supplied optional controls; unavailable registrations keep their preferences. */
export function setHeaderControlLocation(menu: readonly string[], ids: readonly string[], location: 'menu' | 'header'): string[] {
  const changed = new Set(ids);
  return [...new Set([...menu.filter(id => !changed.has(id)), ...(location === 'menu' ? ids : [])])];
}

/** Merge the current registered draft into the latest scoped configuration. */
export function toHeaderControlConfiguration(controls: readonly ConfigurableControl[], menu: readonly string[], previous?: SheetHeaderControlConfiguration): SheetHeaderControlConfiguration {
  const known = new Set(controls.map(control => control.id));
  const selected = new Set(menu);
  const unknownMenu = [...new Set(previous?.menu ?? [])].filter(id => !known.has(id));
  const unknownMenuIds = new Set(unknownMenu);
  return {
    header: [...new Set([...(previous?.header ?? []).filter(id => !known.has(id) && !unknownMenuIds.has(id)), ...controls.filter(control => !selected.has(control.id)).map(control => control.id)])],
    menu: [...new Set([...unknownMenu, ...controls.filter(control => selected.has(control.id)).map(control => control.id)])],
  };
}

/** Move a stable tab ID into an insertion gap in the displayed order. */
export function moveTabToGap<T extends { id: string }>(rows: readonly T[], id: string, gap: number): T[] {
  const index = rows.findIndex(row => row.id === id);
  if (index < 0 || !Number.isInteger(gap) || gap < 0 || gap > rows.length || gap === index || gap === index + 1) return [...rows];
  const next = [...rows];
  const [row] = next.splice(index, 1);
  if (row) next.splice(gap > index ? gap - 1 : gap, 0, row);
  return next;
}

/** Scoped reset: delete only the requested override; keep unrelated types and documents. */
export function withoutDocumentConfiguration<T>(all:Record<string,T>,target:SheetConfigurationTarget):Record<string,T>{
  const next={...all};delete next[documentConfigurationKey(target)];return next;
}
export function withoutTypeConfiguration<T>(all:Record<string,Record<string,T>>,target:SheetConfigurationTarget):Record<string,Record<string,T>>{
  const next={...all},category={...next[target.documentName]};
  delete category[target.type];
  if(Object.keys(category).length)next[target.documentName]=category;else delete next[target.documentName];
  return next;
}
export function tabDraftSignature(rows:readonly (ConfigurableTab & {show:boolean})[]):string {
  return JSON.stringify(rows.map(row=>[row.id,row.show]));
}
export function headerDraftSignature(controls:readonly ConfigurableControl[],menu:readonly string[]):string {
  return JSON.stringify(controls.map(control=>[control.id,menu.includes(control.id)]));
}
/** Include inherited state in conflict detection even if the editor has an override. */
export function configurationSnapshot(settings:TidySettingsState,target:SheetConfigurationTarget,kind:'tabs'|'header'):string{
  return JSON.stringify(kind==='tabs'?[settings.tabConfiguration[target.documentName]?.[target.type],target.id===undefined?undefined:settings.documentTabConfiguration[documentConfigurationKey(target)]]:[settings.headerControlConfiguration[target.documentName]?.[target.type],target.id===undefined?undefined:settings.documentHeaderControlConfiguration[documentConfigurationKey(target)]]);
}
