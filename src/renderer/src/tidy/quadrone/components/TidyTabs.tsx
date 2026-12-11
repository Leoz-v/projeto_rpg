import { TooltipButton } from '../tooltips/TooltipButton';
import { useEffect } from 'react';
import type { ProjetoRpgTabDefinition } from '../ProjetoRpgTidyApi';

interface Props {
  tabs: readonly ProjetoRpgTabDefinition[];
  selectedTabId: string;
  extraTabs?: ReadonlySet<string>;
  onTabSelected: (id: string) => void;
  onExtraTab?: (id: string) => void;
  cssClass: string;
  label: string;
  tabContext?: unknown;
  tabCssClass?: string;
  showIcons?: boolean;
}

function countFor(tab: ProjetoRpgTabDefinition, context: unknown): number {
  try {
    const count = tab.itemCount?.(context) ?? 0;
    return Number.isSafeInteger(count) && count > 0 ? count : 0;
  } catch (error) {
    console.error('Tidy tab count failed:', tab.id, error);
    return 0;
  }
}

/** React counterpart of upstream Tabs.svelte. Extra selection is opt-in
 * through the caller's Truesight setting, as on the upstream actor sheets.
 */
export function TidyTabs({
  tabs, selectedTabId, extraTabs, onTabSelected, onExtraTab, cssClass, label, tabContext, tabCssClass, showIcons = true,
}: Props) {
  const selectedTab = tabs.some(tab => tab.id === selectedTabId) ? selectedTabId : tabs[0]?.id;
  useEffect(() => {
    if (selectedTab !== undefined && selectedTab !== selectedTabId) onTabSelected(selectedTab);
  }, [selectedTab, selectedTabId, onTabSelected]);

  return (
    <div className={`tidy-tabs ${cssClass}`} role="tablist" aria-label={label}
      aria-multiselectable={onExtraTab !== undefined ? true : undefined}>
      {tabs.map((tab, index) => {
        const active = selectedTab === tab.id || !!extraTabs?.has(tab.id);
        const itemCount = countFor(tab, tabContext);
        const classes = [
          'tab-option', 'item',
          active && 'active',
          index === 0 && 'first-tab',
          index === tabs.length - 1 && 'no-border-on-last-tab',
          tabCssClass,
          showIcons && tab.iconClass && 'icon-start',
        ].filter(Boolean).join(' ');
        return (
          <TooltipButton key={tab.id} type="button" role="tab" aria-selected={active}
            tabIndex={active ? 0 : -1} className={classes} data-tab={tab.id}
            data-tab-id={tab.id} title={tab.title}
            onClick={(event) => {
              if (event.ctrlKey && onExtraTab && selectedTab !== tab.id) {
                onExtraTab(tab.id);
                return;
              }
              onTabSelected(tab.id);
            }}
            onKeyDown={(e) => {
              const delta = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1
                : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
              if (!delta) return;
              e.preventDefault();
              const nextIndex = (index + delta + tabs.length) % tabs.length;
              const nextTab = tabs[nextIndex];
              if (!nextTab) return;
              onTabSelected(nextTab.id);
              e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[nextIndex]?.focus();
            }}>
            {showIcons && tab.iconClass && <i className={`tab-icon ${tab.iconClass}`} aria-hidden="true" />}
            <span className="tab-title">{tab.title}</span>
            {itemCount > 0 && <span className="tab-title-count font-label-medium theme-dark">{itemCount}</span>}
          </TooltipButton>
        );
      })}
    </div>
  );
}
