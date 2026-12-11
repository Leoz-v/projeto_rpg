import { useLayoutEffect, useRef, type RefObject } from 'react';
import { registerEscapeLayer } from '../overlays/escape-router';

interface SheetRegistration {
  root: HTMLElement;
  floating: boolean;
  close: () => void;
}

const windows = new Set<SheetRegistration>();
const registeredViews = new WeakMap<Window, { count: number; release: () => void }>();

/** A visible modal covers other Tidy windows. Unrelated Host controls keep Escape. */
export function selectEscapeWindow<T extends { floating: boolean }>(
  entries: readonly T[],
  targeted: T | undefined,
  outsideHostControl: boolean,
): T | undefined {
  if (!targeted && !outsideHostControl) return undefined;
  return [...entries].reverse().find(entry => !entry.floating) ?? targeted;
}

function getSheetDismissal(view: Window, event: KeyboardEvent): (() => void) | undefined {
  const connected = [...windows].filter(({ root }) =>
    root.ownerDocument === view.document && root.isConnected &&
    !root.closest('[hidden], [inert], [aria-hidden="true"]') && root.getClientRects().length > 0,
  );
  // Equal-z-index backdrops paint in document order, not keyboard focus order.
  connected.sort((a, b) => {
    const relation = a.root.compareDocumentPosition(b.root);
    return relation & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : relation & Node.DOCUMENT_POSITION_PRECEDING ? 1 : 0;
  });
  const element = event.target instanceof Element ? event.target : null;
  const nearest = element?.closest('[data-tidy-window]');
  const targeted = connected.find(entry => entry.root === nearest);
  const outsideHostControl = !element || element === view.document.body || element === view.document.documentElement;
  return selectEscapeWindow(connected, targeted, outsideHostControl)?.close;
}

export function useSheetEscape(
  root: RefObject<HTMLDivElement | null>,
  floating: boolean,
  onClose: () => void,
): void {
  const callback = useRef(onClose);
  useLayoutEffect(() => { callback.current = onClose; }, [onClose]);
  useLayoutEffect(() => {
    const element = root.current;
    const view = element?.ownerDocument.defaultView;
    if (!element || !view) return;
    const entry: SheetRegistration = { root: element, floating, close: () => callback.current() };
    windows.add(entry);
    const registration = registeredViews.get(view) ?? {
      count: 0,
      release: registerEscapeLayer(view, 'sheet', event => getSheetDismissal(view, event)),
    };
    registeredViews.set(view, registration);
    registration.count++;
    return () => {
      windows.delete(entry);
      if (--registration.count === 0) {
        registration.release();
        registeredViews.delete(view);
      }
    };
  }, [root, floating]);
}
