import { Activity, createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useTidyContextMenu } from '../context-menu/FloatingContextMenu';

const TabActiveContext = createContext(true);

/** Also used by host-popup boundaries: they must not reopen from a hidden tab. */
export function useTabPanelActive(): boolean {
  return useContext(TabActiveContext);
}

/** The native tab root is preserved; no extra layout element is introduced. */
export function tabPanelAttributes(id: string, active: boolean, classes = 'tidy-tab ' + id) {
  return {
    className: classes + (active ? ' active' : ''),
    'data-tab': id,
    'data-tab-contents-for': id,
    'data-tidy-sheet-part': 'tab-content',
    role: 'tabpanel' as const,
    hidden: !active,
    inert: !active,
  };
}

export function useTabPanelAttributes(id: string, classes?: string) {
  return tabPanelAttributes(id, useTabPanelActive(), classes);
}

/** Tabs that cease to be available are unmounted, including their retained
 * state. The host continues to control which definitions are available. */
export function TidyPersistentTab({ active, available = true, children }: {
  active: boolean;
  available?: boolean;
  children: ReactNode;
}) {
  const parentActive = useTabPanelActive();
  return available ? <RetainedTab active={parentActive && active}>{children}</RetainedTab> : null;
}

function RetainedTab({ active, children }: { active: boolean; children: ReactNode }) {
  const [visited, setVisited] = useState(active);
  const { closeMenu } = useTidyContextMenu();
  useEffect(() => {
    if (!active) return;
    setVisited(true);
    return closeMenu;
  }, [active, closeMenu]);

  // Unlike Foundry, avoid eagerly mounting host panels that may load data
  // or open controls. After the first visit, Activity preserves local state
  // and DOM while cleaning up effects until the panel is shown again.
  if (!visited && !active) return null;
  return (
    <TabActiveContext.Provider value={active}>
      <Activity mode={active ? 'visible' : 'hidden'}>{children}</Activity>
    </TabActiveContext.Provider>
  );
}
