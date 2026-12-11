import { describe, expect, it, vi } from 'vitest';
import { createEscapeRouter } from './escape-router';

const escape = (overrides: Partial<KeyboardEvent> = {}): KeyboardEvent => ({
  key: 'Escape', preventDefault: vi.fn(), ...overrides,
}) as unknown as KeyboardEvent;

describe('Escape router', () => {
  it('consumes only one layer in paint order, independent of registration order', () => {
    const router = createEscapeRouter();
    const sheet = vi.fn(), tooltip = vi.fn(), menu = vi.fn();
    const closeMenu = router.register('menu', () => menu);
    const closeTooltip = router.register('tooltip', () => tooltip);
    router.register('sheet', () => sheet);
    const first = escape();
    router.route(first);
    expect(first.preventDefault).toHaveBeenCalledOnce();
    expect(menu).toHaveBeenCalledOnce();
    expect(tooltip).not.toHaveBeenCalled();
    expect(sheet).not.toHaveBeenCalled();
    closeMenu();
    router.route(escape());
    expect(tooltip).toHaveBeenCalledOnce();
    closeTooltip();
    router.route(escape());
    expect(sheet).toHaveBeenCalledOnce();
  });

  it('leaves editors, held keys, composition and native dialogs alone', () => {
    const router = createEscapeRouter();
    const close = vi.fn();
    router.register('sheet', () => close);
    router.route(escape({ defaultPrevented: true }));
    router.route(escape({ repeat: true }));
    router.route(escape({ isComposing: true }));
    router.route(escape({ target: { closest: () => ({}) } as unknown as EventTarget }));
    expect(close).not.toHaveBeenCalled();
  });

  it('skips inactive layers and releases registrations without touching successors', () => {
    const router = createEscapeRouter();
    const closeMenu = vi.fn(), closeSheet = vi.fn();
    const old = router.register('menu', () => undefined);
    const current = router.register('menu', () => closeMenu);
    const sheet = router.register('sheet', () => closeSheet);
    old();
    router.route(escape());
    expect(closeMenu).toHaveBeenCalledOnce();
    current();
    router.register('tooltip', () => undefined)();
    router.route(escape());
    expect(closeSheet).toHaveBeenCalledOnce();
    sheet();
    expect(router.empty).toBe(true);
  });
});
