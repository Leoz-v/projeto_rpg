import { autoUpdate, flip, offset, shift, size, useFloating } from '@floating-ui/react';
import { useCallback, useState } from 'react';

const gap = 8;

/** Native popovers own dismissal and focus. Only measure and observe an open panel. */
export function useAnchoredPopover(placement: 'bottom-end' | 'top-end') {
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);
  const [panel, setPanel] = useState<HTMLDivElement | null>(null);
  const { floatingStyles, isPositioned } = useFloating({
    placement,
    strategy: 'fixed',
    transform: false,
    open: panel !== null,
    elements: { reference: trigger, floating: panel },
    whileElementsMounted: autoUpdate,
    middleware: [
      offset(gap),
      flip({ padding: gap, crossAxis: false }),
      shift({ padding: gap }),
      size({
        padding: gap,
        apply({ elements, availableHeight, availableWidth }) {
          const style = elements.floating.style;
          style.maxHeight = `min(70vh, ${Math.max(0, availableHeight)}px)`;
          style.maxWidth = `${Math.max(0, availableWidth)}px`;
        },
      }),
    ],
  });

  // A panel can disappear without a closing toggle (e.g. combat ends remotely).
  const attachPanel = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    const sync = () => { setPanel(node.matches(':popover-open') ? node : null); };
    node.addEventListener('toggle', sync);
    return () => {
      node.removeEventListener('toggle', sync);
      setPanel(null);
    };
  }, []);

  return {
    setTrigger,
    attachPanel,
    style: { ...floatingStyles, opacity: isPositioned ? 1 : 0 },
    close: () => { panel?.hidePopover(); },
  };
}
