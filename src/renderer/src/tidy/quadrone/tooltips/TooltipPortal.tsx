import { autoUpdate, computePosition, flip, offset, shift, type ComputePositionConfig } from '@floating-ui/react';
import {
  type HTMLAttributes,
  type ReactNode,
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { useTabPanelActive } from '../components/TidyPersistentTab';
import { registerEscapeLayer } from '../overlays/escape-router';
import { constrainOverlay, overlayAnchorVisible, overlayViewport, OVERLAY_GAP } from '../overlays/overlay-viewport';
import { resolveOverlayTheme, watchOverlayTheme } from '../overlays/overlay-theme';
import { tooltipOwnershipFor, isTooltipAnchorUsable } from './tooltip-lifecycle';

type TooltipTriggerProps = Pick<HTMLAttributes<HTMLElement>,
  'aria-describedby' | 'onMouseEnter' | 'onMouseLeave' | 'onFocus' | 'onBlur'
> & { ref: (element: HTMLElement | null) => void };

export interface TidyTooltipProps {
  content: ReactNode;
  theme?: 'theme-dark' | 'theme-light';
  delayMs?: number;
  disabled?: boolean;
  /** Plain text available to assistive technology before the visual delay. */
  accessibleDescription?: string;
  /** Opt in only when the default wrapper contains no focusable controls. */
  focusable?: boolean;
  /** Keep a caller-owned DOM ref synchronized with the actual trigger. */
  onAnchorChange?: (element: HTMLElement | null) => void;
  children: ReactNode;
}

type TooltipProps =
  | (TidyTooltipProps & { renderTrigger?: never })
  | (Omit<TidyTooltipProps, 'children'> & {
    children?: never;
    /** Attach all trigger props to a single existing DOM element. */
    renderTrigger: (props: TooltipTriggerProps) => ReactNode;
  });

export function tooltipPositionOptions(right: boolean): ComputePositionConfig {
  return {
    strategy: 'fixed',
    placement: right ? 'right' : 'top',
    middleware: [
      offset(OVERLAY_GAP),
      // Keep the sheet's placement order. Once below, clamp even if neither side fits.
      flip(({ placement }) => ({
        padding: OVERLAY_GAP,
        fallbackPlacements: right ? ['left', 'top', 'bottom'] : ['bottom'],
        mainAxis: placement !== 'bottom',
        crossAxis: false,
      })),
      shift({ padding: OVERLAY_GAP, crossAxis: true }),
    ],
  };
}

/**
 * Portal-rendered Quadrone tooltip with hover/focus triggers and viewport clamping.
 */
export function TidyTooltip({
  content,
  theme,
  delayMs = 220,
  disabled = false,
  accessibleDescription,
  focusable = false,
  onAnchorChange,
  children,
  renderTrigger,
}: TooltipProps) {
  const active = useTabPanelActive();
  const tooltipId = useId();
  const hovered = useRef(false);
  const focused = useRef(false);
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLElement | null>(null);
  const setTriggerRef = useCallback((element: HTMLElement | null) => {
    triggerRef.current = element;
    onAnchorChange?.(element);
  }, [onAnchorChange]);
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<{ view: Window; id: number } | null>(null);
  const ownerRef = useRef<ReturnType<typeof tooltipOwnershipFor> | null>(null);
  const cancellationRef = useRef<(() => void) | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      timerRef.current.view.clearTimeout(timerRef.current.id);
      timerRef.current = null;
    }
  }, []);

  const hide: () => void = useCallback(() => {
    clearTimer();
    cancellationRef.current?.();
    cancellationRef.current = null;
    ownerRef.current?.release(hide);
    ownerRef.current = null;
    hovered.current = false;
    focused.current = false;
    setOpen(false);
  }, [clearTimer]);

  const show = useCallback(() => {
    const anchor = triggerRef.current;
    if (!active || disabled || !isTooltipAnchorUsable(anchor)) return;
    const doc = anchor.ownerDocument;
    const view = doc.defaultView;
    if (!view || doc.hidden) return;
    const owner = tooltipOwnershipFor(doc);
    if (owner.owns(hide)) return;
    ownerRef.current = owner;
    owner.claim(hide);
    const onVisibility = () => { if (doc.hidden) hide(); };
    // Register while pending as well as open; Escape must cancel a hovered
    // tooltip before falling through to the sheet's dismissal handler.
    const releaseEscape = registerEscapeLayer(view, 'tooltip', () =>
      owner.owns(hide) && isTooltipAnchorUsable(triggerRef.current) ? hide : undefined,
    );
    view.addEventListener('blur', hide);
    doc.addEventListener('visibilitychange', onVisibility);
    doc.addEventListener('click', hide, true);
    doc.addEventListener('contextmenu', hide, true);
    cancellationRef.current = () => {
      releaseEscape();
      view.removeEventListener('blur', hide);
      doc.removeEventListener('visibilitychange', onVisibility);
      doc.removeEventListener('click', hide, true);
      doc.removeEventListener('contextmenu', hide, true);
    };
    timerRef.current = { view, id: view.setTimeout(() => {
      timerRef.current = null;
      if (!owner.owns(hide)) return;
      if (!isTooltipAnchorUsable(triggerRef.current) || doc.hidden) {
        hide();
        return;
      }
      setOpen(true);
    }, delayMs) };
  }, [active, disabled, delayMs, hide]);

  // Activity disconnects layout effects when a retained tab is hidden.
  // Invalidate both pending timers and retained open state before reactivation.
  useLayoutEffect(() => {
    if (!active || disabled) hide();
    return hide;
  }, [active, disabled, hide]);

  useLayoutEffect(() => {
    if (!active || !open || disabled) return;
    const trigger = triggerRef.current;
    const tip = tooltipRef.current;
    const view = trigger?.ownerDocument.defaultView;
    if (!trigger || !tip || !view) return;
    const releaseTheme = watchOverlayTheme(trigger, tip, theme);
    let listening = true;
    let revision = 0;
    const reposition = () => {
      if (!listening) return;
      if (!ownerRef.current?.owns(hide) || !isTooltipAnchorUsable(trigger)) { hide(); return; }
      const bounds = overlayViewport(view);
      const rect = trigger.getBoundingClientRect();
      if (!overlayAnchorVisible(rect, bounds)) { hide(); return; }
      constrainOverlay(tip, bounds, '22rem');
      const right = trigger.closest('[data-tooltip-direction]')?.getAttribute('data-tooltip-direction') === 'RIGHT';
      const current = ++revision;
      void computePosition(trigger, tip, tooltipPositionOptions(right)).then(({ x, y }) => {
        if (!listening || current !== revision || !ownerRef.current?.owns(hide)) return;
        Object.assign(tip.style, { left: x + 'px', top: y + 'px', visibility: 'visible' });
      }).catch(() => {
        if (listening && current === revision) hide();
      });
    };
    const stopUpdating = autoUpdate(trigger, tip, reposition);
    const realm = view as Window & typeof globalThis;
    const intersection = typeof realm.IntersectionObserver === 'undefined' ? undefined : new realm.IntersectionObserver(entries => {
      const entry = [...entries].reverse().find(candidate => candidate.target === trigger);
      if (listening && entry && (!entry.isIntersecting || entry.intersectionRect.width <= 0 || entry.intersectionRect.height <= 0)) hide();
    });
    intersection?.observe(trigger);
    const mutations = typeof realm.MutationObserver === 'undefined' ? undefined : new realm.MutationObserver(reposition);
    for (let node: HTMLElement | null = trigger; node; node = node.parentElement) {
      mutations?.observe(node, { childList: true, attributes: true, attributeFilter: ['hidden', 'inert', 'aria-hidden', 'style', 'class', 'open'] });
    }
    return () => {
      listening = false;
      mutations?.disconnect();
      stopUpdating();
      intersection?.disconnect();
      releaseTheme();
    };
  }, [active, open, disabled, hide, theme]);

  const description = active && !disabled ? accessibleDescription?.trim() : undefined;
  const descriptionId = description ? tooltipId + '-description' : undefined;
  // The layout CSS sets display on all children of some sheet rows. Keep
  // this aria-describedby target out of layout even inside those rows.
  const accessibleText = descriptionId && <span id={descriptionId} hidden style={{ display: 'none' }}>{description}</span>;

  const triggerProps: TooltipTriggerProps = {
    ref: setTriggerRef,
    'aria-describedby': descriptionId ?? (active && open && !disabled ? tooltipId : undefined),
    onMouseEnter: () => { hovered.current = true; show(); },
    onMouseLeave: () => { hovered.current = false; if (!focused.current) hide(); },
    onFocus: () => { focused.current = true; show(); },
    onBlur: (event) => {
      const realm = event.currentTarget.ownerDocument.defaultView as (Window & typeof globalThis) | null;
      if (realm && event.relatedTarget instanceof realm.Node && event.currentTarget.contains(event.relatedTarget)) return;
      focused.current = false;
      if (!hovered.current) hide();
    },
  };

  const portalDocument = triggerRef.current?.ownerDocument;
  const portalTarget = triggerRef.current?.closest('dialog[open]') ?? portalDocument?.body;
  const portal = active && open &&
    !disabled &&
    portalTarget &&
    createPortal(
      <div
        ref={tooltipRef}
        id={tooltipId}
        role="tooltip"
        className={`tidy5e-sheet application quadrone tooltip tidy-tooltip themed ${resolveOverlayTheme(triggerRef.current, theme)}`}
        style={{
          position: 'fixed',
          left: 0,
          top: 0,
          visibility: 'hidden',
          zIndex: 9998,
          overflow: 'hidden',
          pointerEvents: 'none',
        }}
      >
        {content}
      </div>,
      portalTarget,
    );

  if (renderTrigger) return <>{renderTrigger(triggerProps)}{accessibleText}{portal}</>;
  return <span {...triggerProps} tabIndex={focusable && active && !disabled ? 0 : undefined}
    style={{ display: 'inline-flex', alignItems: 'center' }}>{children}{accessibleText}{portal}</span>;
}
