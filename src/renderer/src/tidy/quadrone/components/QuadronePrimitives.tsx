import {
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useState,
} from 'react';

/** Accessible Quadrone toggle switch. */
export function TidyToggle({
  checked,
  label,
  disabled = false,
  onChange,
}: {
  checked: boolean;
  label?: string;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <label className="tidy-switch flexrow" style={{ gap: '0.45rem', cursor: disabled ? 'default' : 'pointer' }}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => {
          onChange(e.target.checked);
        }}
      />
      {label && <span className="font-label-medium">{label}</span>}
    </label>
  );
}

/** Pinned quick-access card (`.pin-card`) for Character Sheet / Sidebar. */
export function PinCard({
  title,
  subtitle,
  badge,
  icon = 'fas fa-star',
  onClick,
  onUnpin,
  onContextMenu,
}: {
  title: string;
  subtitle?: string;
  badge?: string;
  icon?: string;
  onClick?: () => void;
  onUnpin?: () => void;
  onContextMenu?: (e: ReactMouseEvent) => void;
}) {
  return (
    <div
      className="pin-card flexrow"
      style={{
        padding: '0.35rem 0.55rem',
        gap: '0.45rem',
        borderRadius: '5px',
        background: 'var(--t5e-component-card-default, rgba(0,0,0,0.2))',
        border: '1px solid rgba(159, 146, 117, 0.3)',
      }}
      onContextMenu={onContextMenu}
    >
      <button
        type="button"
        className="unbutton flexrow flex1"
        style={{ gap: '0.45rem', textAlign: 'left', minWidth: 0 }}
        onClick={onClick}
      >
        <i className={`${icon} color-text-gold`} />
        <div className="flexcol flex1" style={{ minWidth: 0 }}>
          <span className="font-label-medium color-text-default truncate">{title}</span>
          {subtitle && (
            <span className="font-default-small color-text-lighter truncate">{subtitle}</span>
          )}
        </div>
        {badge && <strong className="font-data-medium color-text-gold">{badge}</strong>}
      </button>
      {onUnpin && (
        <button
          type="button"
          className="button button-borderless button-icon-only"
          title="Desafixar"
          aria-label="Desafixar"
          onClick={onUnpin}
        >
          <i className="fas fa-times font-default-small color-text-lighter" />
        </button>
      )}
    </div>
  );
}

/** Standard Quadrone search & filter action bar. */
export function SearchActionBar({
  value,
  placeholder,
  onChange,
  trailing,
}: {
  value: string;
  placeholder: string;
  onChange: (next: string) => void;
  trailing?: ReactNode;
}) {
  return (
    <div className="action-bar flexrow" style={{ gap: '0.5rem' }}>
      <div className="search-container flex1">
        <i className="fas fa-search" />
        <input
          type="search"
          className="search uninput"
          placeholder={placeholder}
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
          }}
        />
        {value !== '' && (
          <button
            type="button"
            className="button button-borderless button-icon-only"
            aria-label="Limpar busca"
            onClick={() => {
              onChange('');
            }}
          >
            <i className="fas fa-times" />
          </button>
        )}
      </div>
      {trailing}
    </div>
  );
}

/** ResizeObserver hook for responsive Quadrone column hiding. */
export function useResizeWidth(ref: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    setWidth(el.getBoundingClientRect().width);
    const observer = new ResizeObserver((entries) => {
      const first = entries[0];
      if (first) setWidth(first.contentRect.width);
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, [ref]);

  return width;
}
