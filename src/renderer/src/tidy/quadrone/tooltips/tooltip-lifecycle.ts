/** One pending or visible tooltip per document, matching the upstream manager.
 * A superseded trigger's delayed cleanup must never release its successor.
 */
export function createTooltipOwnership() {
  let current: (() => void) | undefined;
  return {
    claim(dismiss: () => void) {
      if (current === dismiss) return;
      const previous = current;
      current = dismiss;
      previous?.();
    },
    release(dismiss: () => void) {
      if (current === dismiss) current = undefined;
    },
    owns(dismiss: () => void) {
      return current === dismiss;
    },
  };
}

export function isTooltipAnchorUsable(anchor: HTMLElement | null): anchor is HTMLElement {
  return !!anchor?.isConnected
    && !anchor.closest('[hidden], [inert], [aria-hidden="true"]')
    && anchor.getClientRects().length > 0
    && anchor.ownerDocument.defaultView?.getComputedStyle(anchor).visibility === 'visible';
}

const documentOwners = new WeakMap<Document, ReturnType<typeof createTooltipOwnership>>();

/** Separate pop-out documents must not dismiss each other's tooltips. */
export function tooltipOwnershipFor(document: Document) {
  let owner = documentOwners.get(document);
  if (!owner) {
    owner = createTooltipOwnership();
    documentOwners.set(document, owner);
  }
  return owner;
}
