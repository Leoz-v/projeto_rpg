import { autoUpdate, flip, offset, shift, size, useFloating, type ReferenceType } from '@floating-ui/react';
import { type KeyboardEvent, useCallback, useId, useState } from 'react';
import type { FogTool } from '../canvas/fog-render';
import { allowsMapShortcut } from '../canvas/map-keyboard';

type MapTool = 'targets' | 'ruler' | 'route' | 'lighting' | 'walls' | 'fog' | 'pins';

/** The toolbar scrolls independently. Keep its panel beside the rail and inside the map. */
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
    placement: 'left-start',
    transform: false,
    whileElementsMounted: observeMap,
    middleware: [
      offset(({ elements, placement }) => {
        const button = elements.reference;
        const toolbar = button instanceof Element ? button.closest('.map3d-hud') : null;
        if (!toolbar) return 8;
        const rail = toolbar.getBoundingClientRect();
        const rect = button.getBoundingClientRect();
        return 8 + (placement.startsWith('left') ? rect.left - rail.left : rail.right - rect.right);
      }),
      flip(({ elements }) => ({
        boundary: elements.floating.closest('.map') ?? undefined,
        padding: 12,
        crossAxis: false,
        fallbackPlacements: ['right-start'],
      })),
      shift(({ elements }) => ({ boundary: elements.floating.closest('.map') ?? undefined, padding: 12 })),
      size(({ elements }) => ({
        boundary: elements.floating.closest('.map') ?? undefined,
        padding: 12,
        apply({ elements: { floating }, availableHeight, availableWidth }) {
          floating.style.maxHeight = `${Math.max(0, availableHeight)}px`;
          floating.style.maxWidth = `${Math.max(0, availableWidth)}px`;
        },
      })),
    ],
  });
  const button = (tool: MapTool) => ({
    ref: active === tool ? setTrigger : undefined,
    className: active === tool ? 'active' : '',
    'aria-pressed': active === tool,
    'aria-expanded': active === tool && panel !== null,
    'aria-controls': active === tool && panel ? id : undefined,
    onClick: () => { toggle(tool); },
  });
  const panelProps = {
    id,
    ref: setPanel,
    style: { ...floatingStyles, opacity: isPositioned ? 1 : 0 },
    onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
      if (!active || event.key !== 'Escape' || !allowsMapShortcut(event.nativeEvent)) return;
      if (!(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return;
      event.preventDefault();
      event.stopPropagation();
      toggle(active);
      trigger?.focus();
    },
  };
  return { active, button, toggle, panelProps };
}
