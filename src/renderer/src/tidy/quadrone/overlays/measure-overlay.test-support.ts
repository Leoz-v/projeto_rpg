import { computePosition, platform as domPlatform, type Platform, type ComputePositionConfig, type Rect } from '@floating-ui/react';

// Supply measured rectangles in Node while running the real Floating UI middleware.
export async function measureOverlay(
  options: ComputePositionConfig, reference: Rect, floating: Pick<Rect, 'width' | 'height'>, viewport: Rect,
) {
  const platform: Platform = {
    ...domPlatform,
    isRTL: () => false,
    isElement: () => true,
    getScale: () => ({ x: 1, y: 1 }),
    getOffsetParent: () => ({} as Window),
    convertOffsetParentRelativeRectToViewportRelativeRect: ({ rect }) => rect,
    getElementRects: () => ({
      reference,
      floating: { x: 0, y: 0, ...floating },
    }),
    getClippingRect: () => viewport,
  };
  const result = await computePosition({} as HTMLElement, {} as HTMLElement, {
    ...options, platform,
  });
  return { left: result.x, top: result.y };
}
