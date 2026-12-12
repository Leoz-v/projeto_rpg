import { autoUpdate, computePosition, flip, hide, offset, shift, size, type ComputePositionConfig, type VirtualElement } from '@floating-ui/react';
import { useCallback, type ReactNode } from 'react';
import type { HudAnchor } from '../canvas/map-hud';

/** Keep the card inside the map, even when neither side has enough room. */
function positionCard(panel: HTMLElement, map: HTMLElement, reference: Element | VirtualElement) {
  const canvas = !(reference instanceof Element);
  const bounds = { boundary: map, padding: 12 };
  const options: ComputePositionConfig = {
    placement: canvas ? 'right-start' : 'left-start',
    middleware: [
      offset(canvas ? { mainAxis: 12, crossAxis: -24 } : 10),
      flip({ ...bounds, crossAxis: false }),
      shift({ ...bounds, crossAxis: true }),
      canvas ? hide({ boundary: map }) : size({
        ...bounds,
        apply({ availableHeight }) {
          panel.style.maxHeight = `${Math.max(0, Math.min(320, availableHeight))}px`;
        },
      }),
    ],
  };
  let revision = 0;
  const update = () => {
    const current = ++revision;
    void computePosition(reference, panel, options).then(({ x, y, middlewareData }) => {
      if (current !== revision) return;
      const visibility = middlewareData.hide?.referenceHidden ? 'hidden' : 'visible';
      Object.assign(panel.style, { left: `${x}px`, top: `${y}px`, visibility });
    });
  };
  // Pixi targets move without DOM events. Only track frames for an open canvas HUD.
  const stop = autoUpdate(reference, panel, update, { animationFrame: canvas });
  const resize = new ResizeObserver(update);
  resize.observe(map);
  return () => {
    revision++;
    stop();
    resize.disconnect();
  };
}

export function attachEffectCard(panel: HTMLDivElement | null) {
  const tile = panel?.parentElement;
  const map = tile?.closest<HTMLElement>('.map');
  if (!panel || !tile || !map) return;
  return positionCard(panel, map, tile);
}

interface Props {
  anchor: HudAnchor;
  label: string;
  name: string;
  className?: string;
  onClose: () => void;
  children: ReactNode;
}

export function MapHudDialog({ anchor, label, name, className, onClose, children }: Props) {
  const attach = useCallback((panel: HTMLDivElement | null) => {
    const map = panel?.parentElement;
    if (!panel || !map) return;
    const reference: VirtualElement = {
      contextElement: map,
      getBoundingClientRect() {
        const point = anchor();
        if (!point) return new DOMRect();
        const rect = map.getBoundingClientRect();
        return new DOMRect(rect.left + point.x, rect.top + point.y, Math.max(1, point.width), 1);
      },
    };
    const stop = positionCard(panel, map, reference);
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !event.isComposing) onClose();
    };
    window.addEventListener('keydown', escape);
    return () => {
      stop();
      window.removeEventListener('keydown', escape);
    };
  }, [anchor, onClose]);

  return (
    <div ref={attach} className={className ? 'token-hud ' + className : 'token-hud'} role="dialog" aria-label={label}
      onPointerDown={event => { event.stopPropagation(); }}
      onWheel={event => { event.stopPropagation(); }}
      onContextMenu={event => { event.preventDefault(); event.stopPropagation(); }}>
      <header className="token-hud-header">
        <strong>{name}</strong>
        <button type="button" className="link" aria-label="Fechar HUD" onClick={onClose}>×</button>
      </header>
      {children}
    </div>
  );
}
