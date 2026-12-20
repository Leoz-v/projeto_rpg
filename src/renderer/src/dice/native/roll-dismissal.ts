import type { DiceDismissal } from './table-preferences';

/** Created only after the Host result has been presented and chat released. */
export function createRollDismissal(stage: HTMLElement, pickup: boolean, initial: DiceDismissal, clear: () => void) {
  const landed = performance.now();
  let settings = initial;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let fade: Animation | undefined;
  let pinned = false;
  let disposed = false;
  let press: { id: number; x: number; y: number } | undefined;

  function stop() {
    clearTimeout(timer);
    if (fade) {
      fade.onfinish = null;
      fade.cancel();
      fade = undefined;
    }
  }

  function dismiss() {
    if (disposed || fade) return;
    clearTimeout(timer);
    if (!settings.fadeMs) { clear(); return; }
    try {
      const animation = stage.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: settings.fadeMs, easing: 'ease-out', fill: 'forwards',
      });
      fade = animation;
      animation.onfinish = () => {
        if (fade === animation && !disposed) clear();
      };
    } catch { clear(); }
  }

  function schedule() {
    if (pinned || !settings.autoHide) return;
    const delay = pickup ? settings.pickupMs : settings.holdMs;
    timer = setTimeout(dismiss, Math.max(0, delay - (performance.now() - landed)));
  }

  // The overlay is transparent to map input. Observe a tap without swallowing
  // normal map actions, panning gestures, dice grips, or clicks on the UI.
  const table = stage.parentElement;
  function onMap(target: EventTarget | null) {
    return target instanceof Element && !target.closest('button, a, input, select, textarea, [role="button"], [contenteditable]') &&
      !!target.closest('.map-canvas, main.waiting');
  }
  function down(event: PointerEvent) {
    press = settings.clickToDismiss && event.isPrimary && event.button === 0 && onMap(event.target)
      ? { id: event.pointerId, x: event.clientX, y: event.clientY } : undefined;
  }
  function move(event: PointerEvent) {
    if (press && (press.id !== event.pointerId || Math.hypot(press.x - event.clientX, press.y - event.clientY) > 6)) press = undefined;
  }
  function up(event: PointerEvent) {
    move(event);
    const tap = press;
    press = undefined;
    if (tap && settings.clickToDismiss && onMap(event.target)) dismiss();
  }
  function cancel() { press = undefined; }
  table?.addEventListener('pointerdown', down, true);
  table?.addEventListener('pointermove', move, true);
  table?.addEventListener('pointerup', up, true);
  table?.addEventListener('pointercancel', cancel, true);
  schedule();

  return {
    dismiss,
    pin() {
      if (disposed) return false;
      pinned = true;
      stop();
      return true;
    },
    configure(next: DiceDismissal) {
      const delayChanged = next.autoHide !== settings.autoHide ||
        (pickup ? next.pickupMs !== settings.pickupMs : next.holdMs !== settings.holdMs);
      settings = next;
      if (disposed || pinned || !delayChanged) return;
      stop();
      schedule();
    },
    dispose() {
      disposed = true;
      stop();
      table?.removeEventListener('pointerdown', down, true);
      table?.removeEventListener('pointermove', move, true);
      table?.removeEventListener('pointerup', up, true);
      table?.removeEventListener('pointercancel', cancel, true);
    },
  };
}
