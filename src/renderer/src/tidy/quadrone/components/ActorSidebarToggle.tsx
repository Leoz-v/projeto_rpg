import { TooltipButton } from '../tooltips/TooltipButton';
import { useTidySetting, useTidySettingsStore } from '../settings/store';

type ActorSidebarType = 'character' | 'npc' | 'vehicle';

/** The upstream preference is per actor type and selected primary tab, not
 * per actor document. The existing scoped store supplies campaign/user isolation. */
export function useActorSidebarPreference(actorType: ActorSidebarType, tabId: string) {
  const [preferences] = useTidySetting('sidebarExpansionState');
  const store = useTidySettingsStore();
  const defaultExpanded = actorType === 'character' && tabId !== 'attributes';
  const read = (state: typeof preferences) => {
    const tabs = Object.hasOwn(state, actorType) ? state[actorType] : undefined;
    return tabs && Object.hasOwn(tabs, tabId) ? tabs[tabId] ?? defaultExpanded : defaultExpanded;
  };
  const expanded = read(preferences);
  const toggle = () => {
    // Read the latest snapshot so another open sheet's preferences are not lost.
    const current = store.get('sidebarExpansionState');
    store.set('sidebarExpansionState', {
      ...current,
      [actorType]: { ...current[actorType], [tabId]: !read(current) },
    });
  };
  return { expanded, toggle };
}

/** Shared Quadrone sidebar-toggle markup; native buttons provide Enter/Space. */
export function ActorSidebarToggle({ expanded, onToggle }: { expanded: boolean; onToggle: () => void }) {
  const label = expanded ? 'Recolher barra lateral' : 'Expandir barra lateral';
  return (
    <TooltipButton type="button" className="sidebar-toggle button button-borderless"
      title={label} aria-label={label} aria-expanded={expanded} onClick={onToggle}>
      {expanded ? (
        <>
          <i className="fa-solid fa-caret-left" aria-hidden="true" />
          <i className="fa-solid fa-sidebar-flip" aria-hidden="true" />
        </>
      ) : (
        <>
          <i className="fa-solid fa-sidebar" aria-hidden="true" />
          <i className="fa-solid fa-caret-right" aria-hidden="true" />
        </>
      )}
    </TooltipButton>
  );
}
