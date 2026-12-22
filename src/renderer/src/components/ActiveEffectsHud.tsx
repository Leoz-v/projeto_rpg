import { confirmAction } from '../store/confirm';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { TableView } from '../../../shared/ipc';
import { attachEffectCard } from './MapHudDialog';
import { sendIntent } from '../store/table';
import { ActiveEffectIcon } from './active-effects-icons';
import { buildActiveEffects, resolveActiveEffectsToken, type VisualEffectEntry } from './active-effects-model';

/**
 * Painel visual de efeitos ativos (adaptado de Visual Active Effects, Zhell — MIT).
 * Fica ancorado no canto superior direito do mapa e exibe condições, concentração,
 * exaustão, efeitos temporários de combate, magias e ajustes do token selecionado
 * (ou do personagem do jogador quando não há seleção).
 *
 * Passar o mouse mostra o cartão à esquerda; clicar fixa o cartão aberto para
 * acionar botões de encerramento/remoção.
 */

interface Props {
  view: TableView;
  selectedIds: readonly string[];
}

function ClockBadge() {
  return (
    <span className="vae-badge" aria-hidden="true">
      <svg viewBox="0 0 16 16" width={12} height={12} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
        <circle cx="8" cy="8" r="6" />
        <path d="M8 4.5V8l2.2 1.5" />
      </svg>
    </span>
  );
}

function EffectTile({
  entry,
  isOpen,
  isPinned,
  busy,
  error,
  onHover,
  onLeave,
  onTogglePin,
  onTriggerAction,
}: {
  entry: VisualEffectEntry;
  isOpen: boolean;
  isPinned: boolean;
  busy: boolean;
  error: string | null;
  onHover: () => void;
  onLeave: () => void;
  onTogglePin: () => void;
  onTriggerAction: (entry: VisualEffectEntry) => void;
}) {
  return (
    <div className="vae-item" onMouseEnter={onHover} onMouseLeave={onLeave}>
      <button
        type="button"
        className={`vae-icon-btn ${entry.category}${isPinned ? ' pinned' : ''}`}
        aria-label={entry.name}
        aria-expanded={isOpen}
        onClick={onTogglePin}
      >
        <ActiveEffectIcon icon={entry.icon} color={entry.tint} />
        {entry.badge?.kind === 'clock' && <ClockBadge />}
        {entry.badge?.kind === 'level' && (
          <span className="vae-badge" aria-hidden="true">
            {entry.badge.text}
          </span>
        )}
      </button>

      {isOpen && (
        <div ref={attachEffectCard} className={`vae-tooltip ${entry.category}`} role={isPinned ? 'dialog' : 'tooltip'} aria-label={entry.name}>
          <div className="vae-tooltip-header">
            <h3 className="vae-tooltip-name">{entry.name}</h3>
            <div className="vae-tags">
              <span className={`vae-tag ${entry.category}`}>
                {entry.durationLabel ?? (entry.category === 'temporary' ? 'Temporário' : 'Passivo')}
              </span>
              {entry.sourceLabel && <span className="vae-tag source">{entry.sourceLabel}</span>}
            </div>
          </div>

          {entry.description && (
            <div className="vae-tooltip-body">
              <p>{entry.description}</p>
            </div>
          )}

          {entry.action && (
            <div className="vae-buttons">
              <button
                type="button"
                className="vae-action-btn"
                disabled={busy}
                onClick={() => {
                  onTriggerAction(entry);
                }}
              >
                {entry.action.label}
              </button>
            </div>
          )}

          {error && (
            <p className="vae-error" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export function ActiveEffectsHud({ view, selectedIds }: Props) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [pinnedId, setPinnedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const token = useMemo(() => resolveActiveEffectsToken(view, selectedIds), [view, selectedIds]);
  const grouped = useMemo(() => (token ? buildActiveEffects(view, token) : null), [view, token]);

  const activePinnedId = useMemo(() => {
    if (!grouped || pinnedId === null) return null;
    const exists = grouped.temporary.some((e) => e.id === pinnedId) || grouped.passive.some((e) => e.id === pinnedId);
    return exists ? pinnedId : null;
  }, [grouped, pinnedId]);

  useEffect(() => {
    if (activePinnedId === null) return;
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.code === 'Escape') {
        setPinnedId(null);
        setHoveredId(null);
      }
    };
    const onPointerDown = (e: PointerEvent): void => {
      const target = e.target;
      if (panelRef.current && target instanceof Node && !panelRef.current.contains(target)) {
        setPinnedId(null);
        setHoveredId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [activePinnedId]);

  if (!token || !grouped || (grouped.temporary.length === 0 && grouped.passive.length === 0)) {
    return null;
  }

  const openId = activePinnedId ?? hoveredId;

  const triggerAction = async (entry: VisualEffectEntry): Promise<void> => {
    if (!entry.action) return;
    if (entry.action.confirm && !(await confirmAction({ title: entry.action.confirm, action: entry.action.label }))) return;
    setBusy(true);
    setError(null);
    void sendIntent(entry.action.intent).then((refused) => {
      setBusy(false);
      if (refused) {
        setError(refused);
      } else {
        setPinnedId(null);
        setHoveredId(null);
      }
    });
  };

  const renderEntry = (entry: VisualEffectEntry) => (
    <EffectTile
      key={entry.id}
      entry={entry}
      isOpen={openId === entry.id}
      isPinned={activePinnedId === entry.id}
      busy={busy}
      error={openId === entry.id ? error : null}
      onHover={() => {
        if (activePinnedId === null) {
          setHoveredId(entry.id);
          setError(null);
        }
      }}
      onLeave={() => {
        setHoveredId((curr) => (curr === entry.id ? null : curr));
      }}
      onTogglePin={() => {
        setError(null);
        setPinnedId((curr) => (curr === entry.id ? null : entry.id));
      }}
      onTriggerAction={(target) => void triggerAction(target)}
    />
  );

  return (
    <div
      ref={panelRef}
      className="vae-panel"
      aria-label={`Efeitos ativos de ${token.name}`}
      onPointerDown={(e) => {
        e.stopPropagation();
      }}
      onWheel={(e) => {
        e.stopPropagation();
      }}
    >
      {grouped.temporary.map(renderEntry)}
      {grouped.temporary.length > 0 && grouped.passive.length > 0 && <hr className="vae-divider" />}
      {grouped.passive.map(renderEntry)}
    </div>
  );
}
