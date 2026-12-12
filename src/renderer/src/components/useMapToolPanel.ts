import { autoUpdate, offset, shift, size, useFloating, type ReferenceType } from '@floating-ui/react';
import { useCallback, useId, useState } from 'react';
import type { FogTool } from '../canvas/fog-render';

type MapTool = 'targets' | 'ruler' | 'lighting' | 'walls' | 'fog';

/** The toolbar scrolls independently. Keep its panel below the scrollbar and inside the map. */
function observeMap(button: ReferenceType, panel: HTMLElement, update: () => void) {
  const stop = autoUpdate(button, panel, update);
  const observer = new ResizeObserver(update);
  if (panel.parentElement) observer.observe(panel.parentElement);
  if (button instanceof Element && button.parentElement) observer.observe(button.parentElement);
  return () => {
    observer.disconnect();
    stop();
  };
}

export function useMapToolPanel(
  fogTool: FogTool,
  onFogTool: (tool: FogTool) => void,
  onSwitch?: (tool: MapTool | null) => void,
) {
  const [selected, setSelected] = useState<MapTool | null>(null);
  // A fog brush can also be activated from the GM sidebar.
  const active = fogTool !== 'none' ? 'fog' : selected;
  const toggle = useCallback((tool: MapTool) => {
    const next = active === tool ? null : tool;
    onFogTool('none');
    onSwitch?.(next);
    setSelected(next);
  }, [active, onFogTool, onSwitch]);

  const id = useId();
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);
  const [panel, setPanel] = useState<HTMLDivElement | null>(null);
  const { floatingStyles, isPositioned } = useFloating<HTMLButtonElement>({
    elements: { reference: trigger, floating: panel },
    open: panel !== null,
    placement: 'bottom-end',
    transform: false,
    whileElementsMounted: observeMap,
    middleware: [
      offset(({ elements }) => {
        const button = elements.reference;
        const toolbar = button instanceof Element ? button.parentElement : null;
        return 8 + (toolbar ? toolbar.getBoundingClientRect().bottom - button.getBoundingClientRect().bottom : 0);
      }),
      shift({ padding: 12 }),
      size({
        padding: 12,
        apply({ elements, availableHeight }) {
          elements.floating.style.maxHeight = `${Math.max(0, availableHeight)}px`;
        },
      }),
    ],
  });
  const button = (tool: MapTool) => ({
    ref: active === tool ? setTrigger : undefined,
    className: active === tool ? 'active' : '',
    'aria-pressed': active === tool,
    'aria-controls': active === tool ? id : undefined,
    onClick: () => { toggle(tool); },
  });
  return {
    active, button, toggle, setPanel, id,
    style: { ...floatingStyles, opacity: isPositioned ? 1 : 0 },
  };
}
