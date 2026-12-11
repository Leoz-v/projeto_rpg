import { useLayoutEffect, useRef, useState, type RefObject } from 'react';

const modalSelector = '[data-tidy-window][aria-modal="true"]';
const hiddenAncestor = '[hidden], [inert], [aria-hidden="true"]';

export function isModalFocusTarget(element: Element | null | undefined): element is HTMLElement {
  return !!element?.isConnected && typeof (element as HTMLElement).focus === 'function' &&
    !element.matches(':disabled') && !element.closest(hiddenAncestor) &&
    element.getClientRects().length > 0 && element.ownerDocument.defaultView?.getComputedStyle(element).visibility === 'visible';
}

function topModal(doc: Document) {
  return [...doc.querySelectorAll(modalSelector)].reverse().find(isModalFocusTarget);
}

const tabbableSelector = 'a[href], area[href], button, input, select, textarea, iframe, summary, audio[controls], video[controls], [contenteditable], [tabindex]';

function sequentialStops(modal: HTMLElement, active: Element | null): HTMLElement[] {
  const eligible = [...modal.querySelectorAll<HTMLElement>(tabbableSelector)].filter(element =>
    element.tabIndex >= 0 && element.closest(modalSelector) === modal && isModalFocusTarget(element),
  );
  const radios = eligible.filter((element): element is HTMLInputElement =>
    element.tagName === 'INPUT' && (element as HTMLInputElement).type === 'radio' && !!(element as HTMLInputElement).name,
  );
  return eligible.filter(element => {
    if (!radios.includes(element as HTMLInputElement)) return true;
    const radio = element as HTMLInputElement;
    const group = radios.filter(candidate => candidate.name === radio.name && candidate.form === radio.form);
    return (group.find(candidate => candidate.checked) ?? group.find(candidate => candidate === active) ?? group[0]) === radio;
  }).sort((a, b) => (a.tabIndex || Infinity) - (b.tabIndex || Infinity));
}

export function tabBoundaryTarget<T>(
  stops: readonly T[], active: T | null, frame: T, backward: boolean,
): T | undefined {
  if (!stops.length) return frame;
  if (active === frame || active === null) return backward ? stops.at(-1) : stops[0];
  if (backward && active === stops[0]) return stops.at(-1);
  if (!backward && active === stops.at(-1)) return stops[0];
  return undefined;
}

export function canRestoreModalFocus(
  current: Element | null,
  body: HTMLElement,
  closing: HTMLElement,
  opener: HTMLElement,
  top?: HTMLElement,
): boolean {
  return (!current || current === body || closing.contains(current)) &&
    (!top || top === closing || top.contains(opener));
}

/** Apply only to standalone modals; floating windows remain Host-managed. */
export function useModalFocus(root: RefObject<HTMLDivElement | null>, enabled: boolean) {
  // A child may autofocus during commit, before the modal's layout effect runs.
  const [preCommitFocus] = useState(() => enabled && typeof document !== 'undefined' ? document.activeElement : null);
  const generation = useRef(0);

  useLayoutEffect(() => {
    const modal = root.current;
    if (!enabled || !modal) return;
    const doc = modal.ownerDocument;
    const current = doc.activeElement;
    const candidate = modal.contains(current) ? preCommitFocus : current;
    const opener = isModalFocusTarget(candidate) && candidate !== doc.body &&
      candidate.ownerDocument === doc && !modal.contains(candidate) ? candidate : undefined;
    const session = ++generation.current;

    if (!modal.contains(current) && !doc.querySelector('dialog:modal') && topModal(doc) === modal) {
      modal.focus({ preventScroll: true });
    }

    const onTab = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
      const focused = doc.activeElement;
      if (topModal(doc) !== modal || doc.querySelector('dialog:modal') ||
          (focused && focused !== doc.body && !modal.contains(focused))) return;
      const next = tabBoundaryTarget<Element>(sequentialStops(modal, focused), focused === doc.body ? null : focused, modal, event.shiftKey);
      if (next instanceof HTMLElement) {
        event.preventDefault();
        next.focus();
      }
    };
    doc.defaultView?.addEventListener('keydown', onTab);

    return () => {
      doc.defaultView?.removeEventListener('keydown', onTab);
      if (!opener) return;
      queueMicrotask(() => {
        if (session !== generation.current || doc.querySelector('dialog:modal') || !isModalFocusTarget(opener)) return;
        if (canRestoreModalFocus(doc.activeElement, doc.body, modal, opener, topModal(doc))) {
          opener.focus({ preventScroll: true });
        }
      });
    };
  }, [root, enabled, preCommitFocus]);
}
