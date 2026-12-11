export interface OverlayViewport {
  left: number;
  top: number;
  width: number;
  height: number;
}

export const OVERLAY_GAP = 8;

export function overlayViewport(view: Pick<Window, 'visualViewport' | 'innerWidth' | 'innerHeight'>): OverlayViewport {
  const visual = view.visualViewport;
  return visual
    ? { left: visual.offsetLeft, top: visual.offsetTop, width: visual.width, height: visual.height }
    : { left: 0, top: 0, width: view.innerWidth, height: view.innerHeight };
}

export function overlayAnchorVisible(rect: Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>, bounds: OverlayViewport): boolean {
  return rect.right > bounds.left && rect.left < bounds.left + bounds.width &&
    rect.bottom > bounds.top && rect.top < bounds.top + bounds.height;
}

export function constrainOverlay(node: HTMLElement, bounds: OverlayViewport, widthLimit?: string) {
  const width = Math.max(0, bounds.width - 2 * OVERLAY_GAP) + 'px';
  node.style.maxWidth = widthLimit ? `min(${widthLimit}, ${width})` : width;
  node.style.maxHeight = Math.max(0, bounds.height - 2 * OVERLAY_GAP) + 'px';
}

export function watchOverlayViewport(view: Window, reposition: () => void) {
  const visual = view.visualViewport;
  view.addEventListener('resize', reposition);
  visual?.addEventListener('resize', reposition);
  visual?.addEventListener('scroll', reposition);
  return () => {
    view.removeEventListener('resize', reposition);
    visual?.removeEventListener('resize', reposition);
    visual?.removeEventListener('scroll', reposition);
  };
}
