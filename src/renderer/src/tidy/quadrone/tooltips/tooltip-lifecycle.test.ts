import { describe, expect, it, vi } from 'vitest';
import { createTooltipOwnership, isTooltipAnchorUsable, tooltipOwnershipFor } from './tooltip-lifecycle';
import { getTooltipPosition } from './TooltipPortal';

describe('tooltip ownership', () => {
  it('dismisses the previous pending or open tooltip without releasing its successor', () => {
    const owner = createTooltipOwnership();
    const first = vi.fn(() => owner.release(first));
    const second = vi.fn();
    owner.claim(first);
    owner.claim(second);
    expect(first).toHaveBeenCalledTimes(1);
    expect(owner.owns(second)).toBe(true);
    owner.release(first);
    expect(owner.owns(second)).toBe(true);
  });

  it('isolates ownership across separate documents', () => {
    const firstDoc = {} as Document;
    const secondDoc = {} as Document;
    const first = vi.fn();
    const second = vi.fn();
    tooltipOwnershipFor(firstDoc).claim(first);
    tooltipOwnershipFor(secondDoc).claim(second);
    expect(tooltipOwnershipFor(firstDoc).owns(first)).toBe(true);
    expect(tooltipOwnershipFor(secondDoc).owns(second)).toBe(true);
    expect(first).not.toHaveBeenCalled();
  });

  it('keeps a repeated claim stable and permits cleanup followed by a new claim', () => {
    const owner = createTooltipOwnership();
    const dismiss = vi.fn();
    owner.claim(dismiss);
    owner.claim(dismiss);
    expect(dismiss).not.toHaveBeenCalled();
    owner.release(dismiss);
    expect(owner.owns(dismiss)).toBe(false);
    owner.claim(dismiss);
    expect(owner.owns(dismiss)).toBe(true);
  });
});

describe('tooltip anchor eligibility', () => {
  function anchor({ connected = true, hidden = false, rendered = true, visibility = 'visible' } = {}) {
    return {
      isConnected: connected,
      closest: () => hidden ? {} : null,
      getClientRects: () => ({ length: rendered ? 1 : 0 }),
      ownerDocument: { defaultView: { getComputedStyle: () => ({ visibility }) } },
    } as unknown as HTMLElement;
  }
  it('rejects missing, disconnected, hidden, unrendered and visibility-hidden anchors', () => {
    expect(isTooltipAnchorUsable(null)).toBe(false);
    expect(isTooltipAnchorUsable(anchor({ connected: false }))).toBe(false);
    expect(isTooltipAnchorUsable(anchor({ hidden: true }))).toBe(false);
    expect(isTooltipAnchorUsable(anchor({ rendered: false }))).toBe(false);
    expect(isTooltipAnchorUsable(anchor({ visibility: 'hidden' }))).toBe(false);
    expect(isTooltipAnchorUsable(anchor())).toBe(true);
  });
});

describe('tooltip viewport position', () => {
  it('prefers above, falls below and clamps both axes', () => {
    expect(getTooltipPosition({ left: 50, top: 80, bottom: 100, width: 20 }, { width: 40, height: 30 }, 200, 160)).toEqual({ left: 40, top: 42 });
    expect(getTooltipPosition({ left: 0, top: 5, bottom: 25, width: 10 }, { width: 40, height: 30 }, 200, 160)).toEqual({ left: 8, top: 33 });
    expect(getTooltipPosition({ left: 190, top: 5, bottom: 155, width: 10 }, { width: 40, height: 30 }, 200, 160)).toEqual({ left: 152, top: 122 });
  });
});
