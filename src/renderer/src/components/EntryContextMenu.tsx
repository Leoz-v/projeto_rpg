import { type ComponentProps, useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';

type IconName = ComponentProps<typeof Icon>['name'];

export interface ContextMenuItem {
  id: string;
  label: string;
  icon?: IconName;
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

export interface ContextMenuState {
  x: number;
  y: number;
  label: string;
  items: ContextMenuItem[];
}

/**
 * Menu de contexto na camada superior (`popover="manual"`), para funcionar tanto
 * na barra lateral da Biblioteca quanto dentro dos diálogos modais (Homebrew e Importar).
 */
export function EntryContextMenu({ state, onClose }: { state: ContextMenuState | null; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!state || !el) return;
    try {
      if (!el.matches(':popover-open')) el.showPopover();
    } catch {
      // Fallback caso o ambiente de teste não suporte showPopover.
    }
    const rect = el.getBoundingClientRect();
    const maxX = Math.max(8, window.innerWidth - rect.width - 8);
    const maxY = Math.max(8, window.innerHeight - rect.height - 8);
    el.style.left = `${Math.min(state.x, maxX)}px`;
    el.style.top = `${Math.min(state.y, maxY)}px`;
    el.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    return () => {
      try {
        if (el.matches(':popover-open')) el.hidePopover();
      } catch {
        // Ignora ao desmontar.
      }
    };
  }, [state]);

  useEffect(() => {
    if (!state) return;
    const onPointerDown = (event: PointerEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    const onScroll = () => { onClose(); };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onScroll);
    };
  }, [state, onClose]);

  if (!state) return null;

  return createPortal(
    <div
      ref={ref}
      popover="manual"
      role="menu"
      aria-label={state.label}
      className="compendium-context-menu"
      style={{ left: state.x, top: state.y }}
      onContextMenu={event => { event.preventDefault(); }}
    >
      {state.items.map(item => (
        <button
          key={item.id}
          type="button"
          role="menuitem"
          disabled={item.disabled}
          className={item.danger ? 'danger' : undefined}
          onClick={() => {
            onClose();
            item.onSelect();
          }}
        >
          {item.icon && <Icon name={item.icon} />}
          <span>{item.label}</span>
        </button>
      ))}
    </div>,
    document.body,
  );
}
