import { autoUpdate, computePosition, flip, hide, offset, shift, size, type ComputePositionConfig } from '@floating-ui/react';
import {
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { useTidySettings } from '../settings/store';
import { registerEscapeLayer } from '../overlays/escape-router';
import { constrainOverlay, overlayViewport, OVERLAY_GAP } from '../overlays/overlay-viewport';
import { resolveOverlayTheme, watchOverlayTheme } from '../overlays/overlay-theme';

export interface ContextMenuItem {
  id: string;
  label: string;
  icon?: string;
  group?: string;
  danger?: boolean;
  disabled?: boolean;
  visible?: boolean;
  onSelect: () => void;
}

type OpenMenuState = {
  invocation: number;
  items: readonly ContextMenuItem[];
  theme?: 'theme-dark' | 'theme-light';
} & ({ button: HTMLButtonElement } | { button: null; x: number; y: number; scrollOffsets: ContextMenuScrollOffsets });

export type MenuEvent = Pick<MouseEvent, 'clientX' | 'clientY' | 'preventDefault' | 'stopPropagation'> & Partial<Pick<MouseEvent, 'type' | 'detail' | 'target' | 'currentTarget'>>;

interface ContextMenuController {
  menuId?: string;
  buttonId?: string;
  openMenu: (
    event: MenuEvent | ReactMouseEvent,
    items: readonly ContextMenuItem[],
    theme?: 'theme-dark' | 'theme-light',
  ) => void;
  closeMenu: () => void;
}

// Preserve the invocation point, shifting inward only when the menu would clip.
export const contextMenuPositionOptions: ComputePositionConfig = {
  strategy: 'fixed',
  placement: 'bottom-start',
  middleware: [shift({ padding: OVERLAY_GAP, crossAxis: true })],
};

// Keep the trigger reachable even when a long menu must scroll on the larger side.
const buttonMenuPositionOptions: ComputePositionConfig = {
  strategy: 'fixed',
  placement: 'bottom-start',
  middleware: [
    offset(OVERLAY_GAP),
    flip({ padding: OVERLAY_GAP, crossAxis: false }),
    shift({ padding: OVERLAY_GAP }),
    size({
      padding: OVERLAY_GAP,
      apply({ elements, availableHeight }) {
        elements.floating.style.maxHeight = Math.max(0, availableHeight) + 'px';
      },
    }),
    hide(),
  ],
};

/** Keyboard-activated buttons often report (0,0); anchor to the invoking element instead. */
export function getContextMenuAnchor(event: Pick<MenuEvent, 'clientX' | 'clientY' | 'detail'>, rect?: Pick<DOMRect, 'left' | 'bottom'>) {
  if (rect && event.clientX === 0 && event.clientY === 0 && !event.detail) return {x:rect.left,y:rect.bottom};
  return {x:event.clientX,y:event.clientY};
}

type ScrollOrigin = Pick<Element, 'scrollLeft' | 'scrollTop'>;
type ContextMenuScrollOffsets = ReadonlyMap<EventTarget, { origin: ScrollOrigin; x: number; y: number }>;

function captureContextMenuScrollOffsets(anchor: HTMLElement | null, document: Document): ContextMenuScrollOffsets {
  const offsets = new Map<EventTarget, { origin: ScrollOrigin; x: number; y: number }>();
  const capture = (target: EventTarget, origin: ScrollOrigin) => {
    offsets.set(target, { origin, x: origin.scrollLeft, y: origin.scrollTop });
  };
  for (let element: Element | null = anchor; element; element = element.parentElement) {
    capture(element, element);
  }
  if (document.scrollingElement) {
    capture(document, document.scrollingElement);
    if (document.defaultView) capture(document.defaultView, document.scrollingElement);
  }
  return offsets;
}

/** Chromium can deliver a queued scroll notification after the pointer event
 * that opened the menu. Only dismiss if the scroll position actually changed
 * since that invocation. A scroll outside the anchor tree still dismisses it. */
export function contextMenuScrollChanged(offsets: ContextMenuScrollOffsets, target: EventTarget | null): boolean {
  const before = target && offsets.get(target);
  return !before || before.x !== before.origin.scrollLeft || before.y !== before.origin.scrollTop;
}

function usableAnchor(element: HTMLElement | null): element is HTMLElement {
  return !!element?.isConnected && !element.closest('[hidden], [inert], [aria-hidden="true"]');
}

const ContextMenuContext = createContext<ContextMenuController | null>(null);
const inactiveController: ContextMenuController = {openMenu:()=>{},closeMenu:()=>{}};
let activeMenuCloser: (() => void) | undefined;

/**
 * Floating Context Menu portal matching Tidy 5e Quadrone's `.floating-context-menu`.
 */
export function TidyContextMenuProvider({ children, explicitActions = false }: { children: ReactNode; explicitActions?: boolean }) {
  const { useContextMenu } = useTidySettings();
  // Explicit application commands remain reachable even when optional row
  // context menus are disabled. Use a dedicated provider for that trigger.
  const enabled = explicitActions || useContextMenu;
  const menuId = useId();
  const previousFocus = useRef<HTMLElement | null>(null);
  const owner = useRef<HTMLElement | null>(null);
  const invocation = useRef(0);
  const liveInvocation = useRef<number | null>(null);
  const restoreFocus = useCallback(() => { if (usableAnchor(previousFocus.current)) previousFocus.current.focus(); }, []);
  const [menu, setMenu] = useState<OpenMenuState | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const closeMenu: () => void = useCallback(() => {
    if (activeMenuCloser === closeMenu) activeMenuCloser = undefined;
    liveInvocation.current = null;
    setMenu(null);
  }, []);

  const openMenu = useCallback<ContextMenuController['openMenu']>(
    (event, items, theme) => {
      if (!enabled) return;
      const visibleItems = items.filter((item) => item.visible !== false);
      if (visibleItems.length === 0) return;
      event.preventDefault();
      event.stopPropagation();
      const invoking = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
      const button = event.type === 'click' && invoking instanceof HTMLButtonElement ? invoking : null;
      if (button && menu?.button === button) {
        closeMenu();
        return;
      }
      if (activeMenuCloser && activeMenuCloser !== closeMenu) activeMenuCloser();
      activeMenuCloser = closeMenu;
      const target = event.target instanceof Element ? event.target.closest<HTMLElement>('button, a[href], input, [tabindex]') : null;
      const focused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const anchor = target ?? invoking ?? focused;
      owner.current = invoking ?? anchor;
      previousFocus.current = target ?? (invoking && invoking.contains(focused) ? focused : invoking?.matches('button, a[href], input, [tabindex]') ? invoking : null) ?? (invoking ? null : focused);
      const position = button ? { button } : { button: null, ...getContextMenuAnchor(event, anchor?.getBoundingClientRect()),
        scrollOffsets: captureContextMenuScrollOffsets(anchor, document) };
      const id = ++invocation.current;
      liveInvocation.current = id;
      setMenu({ ...position, invocation:id, items: visibleItems, theme });
    },
    [enabled, closeMenu, menu?.button],
  );

  useLayoutEffect(() => {
    if (!menu || !menuRef.current) return;
    const node = menuRef.current;
    const view = node.ownerDocument.defaultView;
    if (!view) return;
    const releaseTheme = watchOverlayTheme(owner.current, node, menu.theme);
    const reference = menu.button === null
      ? { getBoundingClientRect: () => new DOMRect(menu.x, menu.y, 0, 0) }
      : menu.button;
    const options = menu.button ? buttonMenuPositionOptions : contextMenuPositionOptions;
    let revision = 0;
    const reposition = () => {
      const current = ++revision;
      const bounds = overlayViewport(view);
      constrainOverlay(node, bounds);
      // Preserve the native minimum except when the visible area is narrower.
      node.style.minWidth = `min(11.25rem, ${node.style.maxWidth})`;
      void computePosition(reference, node, options).then(({ x, y, middlewareData }) => {
        if (current !== revision || liveInvocation.current !== menu.invocation) return;
        if (middlewareData.hide?.referenceHidden) { closeMenu(); return; }
        Object.assign(node.style, { left: x + 'px', top: y + 'px', opacity: '1' });
      }).catch(() => {
        if (current === revision && liveInvocation.current === menu.invocation) closeMenu();
      });
    };
    const stopUpdating = autoUpdate(reference, node, reposition, { ancestorScroll: !!menu.button });
    return () => {
      revision++;
      stopUpdating();
      releaseTheme();
    };
  }, [menu, closeMenu]);

  useEffect(() => {
    if (!enabled) closeMenu();
    return () => { if (activeMenuCloser === closeMenu) activeMenuCloser = undefined; liveInvocation.current=null; };
  }, [enabled, closeMenu]);

  useEffect(() => {
    if (!menu) return;
    const onPointerDown = (e: PointerEvent): void => {
      // Let the subsequent click toggle this button instead of reopening it.
      if (e.button === 0 && menu.button?.contains(e.target as Node)) return;
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        closeMenu();
      }
    };
    const releaseEscape = registerEscapeLayer(window, 'menu', () => {
      if (activeMenuCloser !== closeMenu || liveInvocation.current !== menu.invocation || !menuRef.current?.isConnected) return;
      if (owner.current && !usableAnchor(owner.current)) return;
      return () => { closeMenu(); restoreFocus(); };
    });
    const onKeyDown = (e: KeyboardEvent): void => {
      if (activeMenuCloser !== closeMenu || liveInvocation.current !== menu.invocation || e.defaultPrevented || e.isComposing) return;
      if (e.key === 'Tab') {
        closeMenu();
        restoreFocus();
      } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
        const buttons = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]:not(:disabled)') ?? []);
        if (!buttons.length) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        const index = buttons.findIndex((button) => button === document.activeElement);
        const next = e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1
          : index === -1 ? (e.key === 'ArrowDown' ? 0 : buttons.length - 1)
          : (index + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
        buttons[next]?.focus();
      }
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    const first = menuRef.current?.querySelector<HTMLButtonElement>('button[role="menuitem"]:not(:disabled)');
    (first ?? menuRef.current)?.focus({ preventScroll: true });
    window.addEventListener('keydown', onKeyDown, true);
    const onScroll = (event: Event) => {
      if (event.target instanceof Node && menuRef.current?.contains(event.target)) return;
      if (!menu.button && !contextMenuScrollChanged(menu.scrollOffsets, event.target)) return;
      closeMenu();
    };
    if (!menu.button) window.addEventListener('scroll', onScroll, true);
    const observer = typeof MutationObserver === 'undefined' || !owner.current ? undefined : new MutationObserver(() => {
      if (owner.current && !usableAnchor(owner.current)) closeMenu();
    });
    observer?.observe(document.body, {childList:true,subtree:true,attributes:true,attributeFilter:['hidden','inert','aria-hidden']});
    return () => {
      observer?.disconnect();
      releaseEscape();
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [menu, closeMenu, restoreFocus]);

  // Group items preserving order
  const groups: { name: string | undefined; items: ContextMenuItem[] }[] = [];
  if (menu) {
    for (const item of menu.items) {
      const last = groups[groups.length - 1];
      if (last && last.name === item.group) {
        last.items.push(item);
      } else {
        groups.push({ name: item.group, items: [item] });
      }
    }
  }

  return (
    <ContextMenuContext.Provider value={{ openMenu, closeMenu, menuId: enabled ? menuId : undefined, buttonId: menu?.button?.id }}>
      {children}
      {menu &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            key={menu.invocation}
            id={menuId}
            aria-labelledby={menu.button?.id}
            ref={menuRef}
            className={`tidy5e-sheet floating-context-menu themed ${resolveOverlayTheme(owner.current, menu.theme)}`}
            role="menu"
            tabIndex={-1}
            style={{
              position: 'fixed',
              left: 0,
              top: 0,
              // Keep the first action focusable while the initial measurement resolves.
              opacity: 0,
              zIndex: 9999,
            }}
          >
            <menu className="unlist context-items" role="presentation">
              {groups.map((group, gIdx) => (
                <li key={`${group.name ?? 'default'}-${gIdx}`} className="context-group" role="none">
                  <ol className="unlist" role="presentation">
                    {group.items.map((item) => (
                      <li key={item.id} role="none">
                        <button
                          type="button"
                          role="menuitem"
                          disabled={item.disabled}
                          className={`context-item${item.danger ? ' danger' : ''}`}
                          tabIndex={-1}
                          onClick={() => {
                            if (activeMenuCloser !== closeMenu || liveInvocation.current !== menu.invocation || item.disabled) return;
                            if (owner.current && !usableAnchor(owner.current)) { closeMenu(); return; }
                            closeMenu();
                            restoreFocus();
                            item.onSelect();
                          }}
                        >
                          {item.icon && (
                            <i
                              className={item.icon}
                              aria-hidden="true"
                            />
                          )}
                          <span className="font-label-medium flex1">{item.label}</span>
                        </button>
                      </li>
                    ))}
                  </ol>
                </li>
              ))}
            </menu>
          </div>,
          document.body,
        )}
    </ContextMenuContext.Provider>
  );
}

export function useTidyContextMenu(): ContextMenuController {
  const ctx = useContext(ContextMenuContext);
  if (!ctx) {
    return inactiveController;
  }
  return ctx;
}

/** Reuse the owning provider when the sheet already has one. */
export function TidyContextMenuBoundary({ children }: { children: ReactNode }) {
  const existing = useContext(ContextMenuContext);
  return existing ? <>{children}</> : <TidyContextMenuProvider>{children}</TidyContextMenuProvider>;
}
