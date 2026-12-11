import { useCallback, useEffect, useState } from 'react';
import type { ProjetoRpgTabDefinition } from '../ProjetoRpgTidyApi';
import { useConfiguredTabs, type SheetConfigurationTarget } from '../settings/sheet-configuration';
import { useTidySetting } from '../settings/store';

export type ActorTabDefinition = ProjetoRpgTabDefinition & { available?: boolean };

/** Match upstream actor Tabs/TabContents: Ctrl-click adds an extra tab in
 * Truesight, ordinary selection clears extras. Never expose unavailable host
 * panels or allow an extension to shadow a reserved built-in identifier.
 */
export function useActorTabs(
  builtIns: readonly ActorTabDefinition[],
  extensions: readonly ProjetoRpgTabDefinition[],
  initialTab: string,
  target: SheetConfigurationTarget,
) {
  const [truesight] = useTidySetting('truesight');
  const [primary, setPrimary] = useState(initialTab);
  const [extras, setExtras] = useState<ReadonlySet<string>>(() => new Set());
  const tabs = useConfiguredTabs([
    ...builtIns.filter(tab => tab.available !== false),
    ...extensions.filter(tab => !builtIns.some(builtIn => builtIn.id === tab.id)),
  ], target);
  const ids = tabs.map(tab => tab.id);
  const selectedTabId = ids.includes(primary) ? primary : ids[0] ?? initialTab;
  const extraTabs = new Set(truesight && primary === selectedTabId
    ? ids.filter(id => id !== selectedTabId && extras.has(id)) : []);
  const selectTab = useCallback((id: string) => {
    setPrimary(id);
    setExtras(previous => previous.size === 0 ? previous : new Set());
  }, []);
  const addExtraTab = useCallback((id: string) => {
    setExtras(previous => previous.has(id) ? previous : new Set([...previous, id]));
  }, []);

  // Forget invalid selections when permissions/capabilities or extension
  // predicates change, including when an unavailable tab later returns.
  const availableKey = JSON.stringify(ids);
  useEffect(() => {
    if (primary !== selectedTabId) {
      selectTab(selectedTabId);
      return;
    }
    const available = new Set<string>(JSON.parse(availableKey) as string[]);
    setExtras(previous => {
      const next = new Set(truesight ? [...previous].filter(id => available.has(id) && id !== selectedTabId) : []);
      return next.size === previous.size ? previous : next;
    });
  }, [availableKey, primary, selectedTabId, truesight, selectTab]);

  const isTabActive = (id: string) => selectedTabId === id || extraTabs.has(id);
  return {
    tabs,
    selectedTabId,
    extraTabs,
    selectTab,
    onExtraTab: truesight ? addExtraTab : undefined,
    isTabActive,
    isTabAvailable: (id: string) => ids.includes(id),
    customTabs: tabs.filter(tab => !builtIns.some(builtIn => builtIn.id === tab.id)),
    contentsClass: `tidy-tab-contents${extraTabs.size ? ' tidy-multi-tab-contents' : ''}`,
    contentsStyle: extraTabs.size ? { gridTemplateColumns: `repeat(${extraTabs.size + 1}, minmax(0, 1fr))` } : undefined,
  };
}
