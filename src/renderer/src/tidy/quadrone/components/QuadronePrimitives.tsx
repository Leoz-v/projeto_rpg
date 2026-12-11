import {
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useState,
} from 'react';

/** Quadrone progress meter bar (`.meter.progress`). */
export function MeterBar({
  value,
  max,
  variant = 'hit-points',
  label,
  title,
  onClick,
}: {
  value: number;
  max: number;
  variant?: 'hit-points' | 'hit-die' | 'encumbrance' | 'capacity' | string;
  label?: ReactNode;
  title?: string;
  onClick?: () => void;
}) {
  const pct = max > 0 ? Math.max(0, Math.min(100, Math.round((value / max) * 100))) : 0;
  return (
    <div
      className={`meter progress ${variant}`}
      style={{ '--bar-percentage': `${pct}%` } as CSSProperties}
      title={title}
    >
      {onClick ? (
        <button type="button" className="label pointer" onClick={onClick}>
          {label ?? (
            <>
              <div className="value">{value}</div>
              <div className="separator">/</div>
              <div className="max">{max}</div>
            </>
          )}
        </button>
      ) : (
        <span className="label">
          {label ?? (
            <>
              <div className="value">{value}</div>
              <div className="separator">/</div>
              <div className="max">{max}</div>
            </>
          )}
        </span>
      )}
    </div>
  );
}

/** Interactive pip tracker for spell slots, feature uses, and limited pools. */
export function PipTracker({
  current,
  max,
  canEdit = false,
  label,
  onChange,
}: {
  current: number;
  max: number;
  canEdit?: boolean;
  label?: string;
  onChange?: (nextCurrent: number) => void;
}) {
  if (max <= 0) return null;
  return (
    <div className="pips flexrow" role="group" aria-label={label ?? 'Usos'} style={{ gap: '0.2rem' }}>
      {Array.from({ length: max }, (_, idx) => {
        const filled = idx < current;
        return (
          <button
            key={idx}
            type="button"
            className={`pip unbutton${filled ? ' filled' : ' empty'}`}
            disabled={!canEdit || !onChange}
            aria-label={`${label ?? 'Uso'} ${idx + 1} de ${max}`}
            aria-pressed={filled}
            style={{
              width: '0.65rem',
              height: '0.65rem',
              borderRadius: '50%',
              border: '1px solid var(--t5e-color-gold, #9f9275)',
              background: filled ? 'var(--t5e-color-gold, #9f9275)' : 'transparent',
            }}
            onClick={() => {
              if (!onChange) return;
              const next = filled && idx + 1 === current ? idx : idx + 1;
              onChange(next);
            }}
          />
        );
      })}
    </div>
  );
}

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

/** Collapsible Quadrone table section (`.tidy-table`). */
export function CollapsibleSection({
  sectionKey,
  title,
  icon,
  count,
  open,
  onToggle,
  onContextMenu,
  headerColumns,
  children,
}: {
  sectionKey: string;
  title: string;
  icon?: string;
  count?: number;
  open: boolean;
  onToggle: () => void;
  onContextMenu?: (e: ReactMouseEvent) => void;
  headerColumns?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="tidy-table" data-tidy-section-key={sectionKey}>
      <header className="tidy-table-header-row theme-dark" onContextMenu={onContextMenu}>
        <button
          type="button"
          className="tidy-table-header-cell header-label-cell primary unbutton flexrow"
          style={{ gap: '0.4rem', flex: '1 1 0%' }}
          aria-expanded={open}
          onClick={onToggle}
        >
          <i className={`fas fa-chevron-${open ? 'down' : 'right'} font-default-small`} />
          {icon && <i className={icon} />}
          <h3>{title}</h3>
          {count !== undefined && <span className="table-header-count">{count}</span>}
        </button>
        {headerColumns}
      </header>
      {open && <div className="item-table-body">{children}</div>}
    </section>
  );
}

/** Expandable inline summary drawer for items, spells, or features. */
export function InlineDrawer({
  open,
  children,
}: {
  open: boolean;
  children: ReactNode;
}) {
  if (!open) return null;
  return (
    <div
      className="item-summary"
      style={{
        padding: '0.45rem 0.75rem 0.6rem 1.75rem',
        borderTop: '1px solid rgba(159, 146, 117, 0.18)',
        background: 'rgba(0, 0, 0, 0.14)',
      }}
    >
      {children}
    </div>
  );
}

/** Quadrone pill list (`.pills`). */
export function PillList({
  items,
  size = 'small',
}: {
  items: readonly string[];
  size?: 'small' | 'medium';
}) {
  if (items.length === 0) return null;
  return (
    <ul className="pills">
      {items.map((item) => (
        <li key={item} className={`pill pill-${size}`}>
          <span className="label font-label-small">{item}</span>
        </li>
      ))}
    </ul>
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

/** Decorative gold filigree separator. */
export function FiligreeDivider() {
  return (
    <div
      className="filigree-divider"
      aria-hidden="true"
      style={{
        height: '1px',
        margin: '0.5rem 0',
        background:
          'linear-gradient(90deg, transparent, var(--t5e-color-gold, #9f9275), transparent)',
        opacity: 0.45,
      }}
    />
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
