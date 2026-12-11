type EscapeLayer = 'sheet' | 'tooltip' | 'menu';
type Dismiss = () => void;
type GetDismissal = (event: KeyboardEvent) => Dismiss | undefined;
const priority: Record<EscapeLayer, number> = { sheet: 0, tooltip: 1, menu: 2 };

export function createEscapeRouter() {
  const entries = new Set<{ layer: EscapeLayer; dismissal: GetDismissal }>();
  return {
    register(layer: EscapeLayer, dismissal: GetDismissal) {
      const entry = { layer, dismissal };
      entries.add(entry);
      return () => { entries.delete(entry); };
    },
    get empty() { return entries.size === 0; },
    route(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented || event.repeat || event.isComposing) return;
      // A native dialog in the browser top layer owns its own Escape/cancel.
      const target = event.target as Element | null;
      if (target?.closest?.('dialog:modal')) return;
      const ordered = [...entries].reverse().sort((a, b) => priority[b.layer] - priority[a.layer]);
      for (const entry of ordered) {
        if (!entries.has(entry)) continue;
        const dismiss = entry.dismissal(event);
        if (!dismiss) continue;
        event.preventDefault();
        dismiss();
        return;
      }
    },
  };
}

const routers = new WeakMap<Window, ReturnType<typeof createEscapeRouter>>();

/** Use a bubble listener so editor handlers get first refusal. */
export function registerEscapeLayer(view: Window, layer: EscapeLayer, dismissal: GetDismissal) {
  let router = routers.get(view);
  if (!router) {
    router = createEscapeRouter();
    routers.set(view, router);
    view.addEventListener('keydown', router.route);
  }
  const release = router.register(layer, dismissal);
  return () => {
    release();
    if (router.empty && routers.get(view) === router) {
      view.removeEventListener('keydown', router.route);
      routers.delete(view);
    }
  };
}
