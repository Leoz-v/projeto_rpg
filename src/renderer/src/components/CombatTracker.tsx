import { confirmThen } from '../store/confirm';
import { CombatSettings, EventForm, EventPortrait } from './DockEvents';
import { Icon } from './Icon';
import { useAnchoredPopover } from './useAnchoredPopover';
import { CombatPortrait, type DockProps } from './CombatPortrait';
import { DockPreferences, useDockPreferences } from './DockPreferences';
import { type CSSProperties, useContext, useSyncExternalStore, useId, useLayoutEffect, useEffect, useRef, useState } from 'react';
import type { TableView } from '../../../shared/ipc';
import { type Intent, MAX_INITIATIVE, MIN_INITIATIVE, type Token } from '../../../shared/protocol';
import { sendIntent } from '../store/table';
import { SidebarSection } from './SidebarSection';
import { initiativeRoster } from '../dice/chat-reveal';
import { DiceChatRevealContext } from '../dice/chat-reveal-context';

/**
 * Combate: ordem de turnos, rodada e o combatente da vez. O mestre inicia
 * (com os tokens do mapa e os surpresos), passa e volta turnos, ajusta a
 * iniciativa, tira e põe combatentes e encerra; o jogador passa o próprio
 * turno. A iniciativa dos monstros chega `null` para jogadores (só a ordem).
 */

/** O jogador controla o token: dono do token ou do personagem que ele representa. */
function controls(view: TableView, token: Token | undefined): boolean {
  if (!token) return false;
  if (view.info.role === 'gm' || token.ownerIds.includes(view.info.playerId)) return true;
  return token.characterId !== null && view.state.characters[token.characterId]?.ownerId === view.info.playerId;
}

function useSend(): { send: (intent: Intent) => void; error: string | null; busy: boolean } {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const send = (intent: Intent): void => {
    setBusy(true);
    void sendIntent(intent).then((refused) => {
      setBusy(false);
      setError(refused);
    });
  };
  return { send, error, busy };
}

/** Escolha dos tokens que entram no combate (início ou depois), com os surpresos. */
function JoinForm({ tokens, label, kind }: { tokens: readonly Token[]; label: string; kind: 'combat.start' | 'combat.add' }) {
  // No início, todos os tokens do mapa entram, menos os desmarcados; depois, só os marcados.
  const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set());
  const isPicked = (id: string): boolean => (kind === 'combat.start' ? !toggled.has(id) : toggled.has(id));
  const [surprised, setSurprised] = useState<ReadonlySet<string>>(new Set());
  const { send, error, busy } = useSend();
  const toggle = (set: ReadonlySet<string>, id: string): Set<string> => {
    const next = new Set(set);
    if (!next.delete(id)) next.add(id);
    return next;
  };
  const ids = tokens.map((t) => t.id).filter(isPicked);
  if (tokens.length === 0) return <p className="hint">{kind === 'combat.start' ? 'Ponha tokens no mapa para iniciar um combate.' : 'Todos os tokens do mapa já estão no combate.'}</p>;
  return (
    <div className="combat-join">
      <ul>
        {tokens.map((t) => (
          <li key={t.id}>
            <label>
              <input
                type="checkbox"
                checked={isPicked(t.id)}
                onChange={() => {
                  setToggled(toggle(toggled, t.id));
                }}
              />
              {t.name}
            </label>
            {isPicked(t.id) && (
              <label className="hint" title="Desvantagem na iniciativa">
                <input
                  type="checkbox"
                  checked={surprised.has(t.id)}
                  onChange={() => {
                    setSurprised(toggle(surprised, t.id));
                  }}
                />
                surpreso
              </label>
            )}
          </li>
        ))}
      </ul>
      <button
        type="button"
        className="small"
        disabled={busy || ids.length === 0}
        onClick={() => {
          const surprisedTokenIds = ids.filter((id) => surprised.has(id));
          send({ kind, data: { tokenIds: ids, ...(surprisedTokenIds.length > 0 ? { surprisedTokenIds } : {}) } });
          setToggled(new Set());
          setSurprised(new Set());
        }}
      >
        {label}
      </button>
      {kind === 'combat.start' && <button type="button" className="small secondary" disabled={busy || !ids.length}
        onClick={() => { send({ kind: 'combat.prepare', data: { tokenIds: ids, surprisedTokenIds: ids.filter(id => surprised.has(id)) } }); }}>
        Preparar iniciativa
      </button>}
      {error && <p className="error">{error}</p>}
    </div>
  );
}

/** Iniciativa editável pelo mestre (override): grava ao sair do campo ou com Enter. */
function InitiativeInput({ tokenId, value, name }: { tokenId: string; value: number; name: string }) {
  const [draft, setDraft] = useState(String(value));
  const [saved, setSaved] = useState(value);
  const { send } = useSend();
  // O valor mudou no estado (outro override): o campo acompanha.
  if (saved !== value) {
    setSaved(value);
    setDraft(String(value));
  }
  const commit = (): void => {
    const n = Number(draft);
    if (draft.trim() === '' || !Number.isInteger(n) || n < MIN_INITIATIVE || n > MAX_INITIATIVE) {
      setDraft(String(value));
      return;
    }
    if (n !== value) send({ kind: 'combat.set_initiative', data: { tokenId, initiative: n } });
  };
  return (
    <input
      type="number"
      className="initiative-input"
      aria-label={`Iniciativa de ${name}`}
      min={MIN_INITIATIVE}
      max={MAX_INITIATIVE}
      value={draft}
      onChange={(e) => {
        setDraft(e.target.value);
      }}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit();
      }}
    />
  );
}


const noInitiativeMask = () => null;
const noInitiativeSubscription = () => () => {};

export function CombatTracker(props: DockProps & { onOpenCarouselSettings?: () => void; candidateTokenIds?: readonly string[] | undefined }) {
  const { view, onOpenCarouselSettings } = props;
  const diceReveal = useContext(DiceChatRevealContext);
  const initiativeMask = useSyncExternalStore(diceReveal?.subscribe ?? noInitiativeSubscription, diceReveal?.initiativeSnapshot ?? noInitiativeMask);
  const { state, info } = view;
  const combat = state.combat;
  const gm = info.role === 'gm';
  const { send, error, busy } = useSend();
  const mapTokens = Object.values(state.tokens).filter(t => t.mapId === state.activeMapId && (combat || !props.candidateTokenIds || props.candidateTokenIds.includes(t.id)));
  const preferences = useDockPreferences();
  const { prefs } = preferences;
  const vertical = ['left', 'right', 'column'].includes(prefs.position);
  const floating = prefs.position === 'float' || prefs.position === 'column';
  const move = useRef<{ x: number; y: number } | null>(null);
  const { setTrigger, attachPanel, style: panelStyle } = useAnchoredPopover(prefs.position === 'bottom' ? 'top-end' : 'bottom-end');
  const panelId = useId();

  const list = useRef<HTMLOListElement>(null);
  const active = useRef<HTMLLIElement>(null);
  const positions = useRef(new Map<string, number>());
  const dragged = useRef('');
  const [available, setAvailable] = useState(0);
  const [maxima, setMaxima] = useState<Record<string, number>>({});
  const current = combat && !combat.preparing && !combat.hiddenTurn ? combat.combatants[combat.turn] : undefined;
  const shownCurrent = initiativeMask?.showCurrent === false ? undefined : current;
  const hasActors = combat?.combatants.some(c => state.tokens[c.tokenId]?.characterId);
  const running = !!combat;
  useLayoutEffect(() => {
    const before = positions.current;
    const after = new Map<string, number>();
    const animate = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    for (const node of list.current?.querySelectorAll('li') ?? []) {
      const id = node.dataset.id;
      if (!id) continue;
      const position = vertical ? node.offsetTop : node.offsetLeft;
      const previous = before.get(id);
      after.set(id, position);
      if (animate && previous !== undefined && previous !== position) {
        const from = (vertical ? 'translateY(' : 'translateX(') + String(previous - position) + 'px)';
        node.animate([{ transform: from }, { transform: 'none' }], { duration: 230, easing: 'ease-out' });
      }
    }
    positions.current = after;
  }, [shownCurrent?.tokenId, combat?.combatants, initiativeMask, vertical, prefs.order, prefs.hideDead]);
  useEffect(() => {
    if (!hasActors) return;
    let alive = true;
    void window.vtt.characterHpMaxima().then(result => {
      if (alive) setMaxima(result.ok ? result.value : {});
    }, () => { if (alive) setMaxima({}); });
    return () => { alive = false; };
  }, [hasActors, view.rev]);

  useLayoutEffect(() => {
    const node = list.current;
    if (!node) return;
    const table = node.closest('.table');
    let container: Element | null = null;
    const measure = () => {
      if (!container?.isConnected) return;
      const extent = vertical ? container.clientHeight : container.clientWidth;
      // An unmounted or temporarily hidden viewer must not collapse the portraits.
      if (extent > 0) setAvailable(Math.max(1, extent - (vertical ? 245 : 80)));
    };
    const observer = new ResizeObserver(measure);
    const bind = () => {
      const next = table ? table.querySelector(':scope > .map') : node.parentElement?.parentElement ?? null;
      if (next === container) return;
      observer.disconnect();
      container = next;
      if (container) {
        measure();
        observer.observe(container);
      } else {
        setAvailable(0);
      }
    };
    // MapView replaces the entire map element when switching between 2D and 3D.
    // Observe the stable table for that replacement, not the viewer's subtree.
    const replacements = table ? new MutationObserver(bind) : null;
    if (table && replacements) replacements.observe(table, { childList: true });
    bind();
    return () => {
      replacements?.disconnect();
      observer.disconnect();
      container = null;
    };
  }, [vertical, running]);
  useEffect(() => {
    active.current?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }, [shownCurrent?.tokenId, combat?.round, initiativeMask, prefs.order, available]);

  if (!combat) {
    if (!gm) return null;
    return (
      <SidebarSection id="combat" title="Combate" ariaLabel="Combate" className="combat" defaultOpen>
        <JoinForm tokens={mapTokens} label="Iniciar combate" kind="combat.start" />
      </SidebarSection>
    );
  }

  const outside = mapTokens.filter(t => !combat.combatants.some(c => c.tokenId === t.id));
  const orderedRoster = initiativeRoster(combat.combatants, initiativeMask);
  const roster = orderedRoster.filter(c => c === current || !prefs.hideDead || !c.defeated);
  const turn = shownCurrent ? roster.indexOf(shownCurrent) : -1;
  const start = turn < 0 || prefs.order === 'fixed' ? 0 :
    (turn + roster.length - (prefs.order === 'center' ? Math.floor(roster.length / 2) : 0)) % roster.length;
  const fit = (available - (vertical ? 52 : 72)) / ((roster.length * 1.2 + .2) * (vertical ? prefs.aspect : 1));
  const size = prefs.fit && available ? Math.max(44, Math.min(fit, prefs.size)) : prefs.size;
  const style = { '--size': String(size) + 'px', '--aspect': prefs.aspect, '--radius': String(prefs.radius) + '%',
    '--alignment': prefs.alignment, '--hp': prefs.color, '--temp': prefs.secondary, '--damage': prefs.damageColor,
    '--float-x': String(prefs.x) + '%', '--float-y': String(prefs.y) + '%',
    ...(prefs.background ? { '--portrait-bg': 'url(vtt-asset://' + prefs.background + ')' } : {}) } as CSSProperties;
  const command = (icon: string, title: string, action: () => void) =>
    <button type="button" title={title} aria-label={title} disabled={busy} onClick={action}><i className={'fa-solid fa-' + icon} /></button>;
  const end = () => { confirmThen({ title: 'Encerrar o combate?', action: 'Encerrar combate', danger: true }, () => { send({ kind: 'combat.end', data: {} }); }); };
  const manage = (selector: string) => {
    const button = document.getElementById(panelId + '-trigger') as HTMLButtonElement | null;
    if (!button) return;
    if (!button.popoverTargetElement?.matches(':popover-open')) button.click();
    const input = button.popoverTargetElement?.querySelector<HTMLInputElement>(selector);
    input?.focus();
    input?.select();
  };

  return (
    <section className={'combat battle-dock dock-' + prefs.position + (vertical ? ' vertical' : '')}
      aria-label="Combate" style={style}>
      {floating && <button type="button" aria-label="Mover carrossel" className="drag-dock" onPointerDown={e => {
        const dock = e.currentTarget.parentElement;
        if (!dock) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const box = dock.getBoundingClientRect();
        move.current = { x: e.clientX - box.left, y: e.clientY - box.top };
      }} onPointerMove={e => {
        const dock = e.currentTarget.parentElement;
        const surface = dock?.closest('.table')?.querySelector('.map');
        if (!dock || !surface || !move.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const box = surface.getBoundingClientRect();
        const percent = (delta: number, span: number) => Math.max(0, Math.min(100, 100 * delta / Math.max(1, span)));
        preferences.update({
          x: percent(e.clientX - box.left - move.current.x, box.width - dock.offsetWidth),
          y: percent(e.clientY - box.top - move.current.y, box.height - dock.offsetHeight),
        });
      }} onLostPointerCapture={() => { move.current = null; }}><i className="fa-solid fa-up-down-left-right" /></button>}
      {gm && <div className="dock-tools">
        {command('users', 'Rolar todas as iniciativas', () => { send({ kind: 'combat.reroll', data: { scope: 'all' } }); })}
        {command('users-gear', 'Rolar iniciativas de NPCs', () => { send({ kind: 'combat.reroll', data: { scope: 'npc' } }); })}
        {!prefs.compact && command('rotate-left', 'Zerar iniciativas', () => {
          confirmThen({ title: 'Zerar todas as iniciativas?', action: 'Zerar', danger: true }, () => { send({ kind: 'combat.reroll', data: { scope: 'reset' } }); });
        })}
        {!combat.preparing && command('chevron-left', 'Turno anterior', () => { send({ kind: 'combat.previous', data: {} }); })}
        {!combat.preparing && !prefs.compact && command('angles-left', 'Rodada anterior', () => { send({ kind: 'combat.round', data: { direction: -1 } }); })}
      </div>}
      <ol className="turn-order" aria-label="Ordem dos turnos" ref={list}
        onWheel={e => { if (!vertical && list.current) list.current.scrollLeft += e.deltaY; }}>
        {roster.map((c, i) => {
          const token = state.tokens[c.tokenId];
          const isCurrent = c === shownCurrent;
          const initiativePending = initiativeMask?.tokens.has(c.tokenId) === true && c.initiative !== null;
          return <li key={c.tokenId} data-id={c.tokenId} ref={isCurrent ? active : null} className={isCurrent ? 'current' : undefined}
            style={{ order: (i + roster.length - start) % roster.length, animationDelay: String(Math.min(8, (i + roster.length - start) % roster.length) * 35) + 'ms' }} aria-current={isCurrent ? 'step' : undefined}
            draggable={gm && !initiativeMask && !c.follows} onDragStart={e => { dragged.current = c.tokenId; e.dataTransfer.effectAllowed = 'move'; }}
            onDragEnd={() => { dragged.current = ''; }}
            onDragOver={e => { if (gm && !initiativeMask && dragged.current && !c.follows) e.preventDefault(); }}
            onDrop={e => {
              e.preventDefault();
              const tokenId = dragged.current;
              if (gm && !initiativeMask && tokenId && tokenId !== c.tokenId && !c.follows) send({ kind: 'combat.reorder', data: { tokenId, destination: c.tokenId } });
            }}>
            {c.event && <EventPortrait entry={c} round={combat.round} gm={gm} busy={busy} send={send}
              manage={() => { manage('[data-token="' + c.tokenId + '"] input'); }} />}
            {token && <CombatPortrait {...props} token={token} entry={c} initiativePending={initiativePending} prefs={prefs} maxima={maxima}
              send={send} busy={busy} controlled={controls(view, token)} pass={!gm && isCurrent && controls(view, token)}
              manage={() => { manage('[data-token="' + token.id + '"] input'); }} />}
          </li>;
        })}
        <div role="presentation" className="round-marker" style={{ order: roster.length - start - 1 }}>
          <i className={'fa-solid fa-angle-' + (vertical ? 'down' : 'right')} />
          <span aria-live="polite">{combat.preparing ? 'Iniciativa' : 'rodada ' + String(combat.round)}</span>
        </div>
      </ol>
      <div className="dock-tools">
        {gm && command('globe', 'Adicionar evento', () => { manage('[name="event"]'); })}
        {gm && command('ban', 'Finalizar encontro', end)}
        {!gm && onOpenCarouselSettings
          ? <button type="button" aria-label="Aparência do carrossel" title="Aparência do carrossel" aria-haspopup="dialog" onClick={onOpenCarouselSettings}>
            <i className="fa-solid fa-gear" />
          </button>
          : <button type="button" id={panelId + '-trigger'} ref={setTrigger}
            popoverTarget={panelId} aria-label={gm ? 'Gerenciar combate' : 'Aparência do carrossel'} title={gm ? 'Gerenciar combate' : 'Aparência do carrossel'}>
            <i className="fa-solid fa-gear" />
          </button>}
        {gm && combat.preparing && command('play', 'Começar rodada', () => { send({ kind: 'combat.begin', data: {} }); })}
        {gm && !combat.preparing && command('chevron-right', 'Próximo turno', () => { send({ kind: 'combat.next', data: {} }); })}
        {gm && !combat.preparing && !prefs.compact && command('angles-right', 'Próxima rodada', () => {
          confirmThen({ title: 'Iniciar a próxima rodada?', detail: 'Os turnos restantes desta rodada serão processados.', action: 'Próxima rodada' }, () => { send({ kind: 'combat.round', data: { direction: 1 } }); });
        })}
      </div>
      <div className="dock-notices">
        {combat.hiddenTurn && <span>Vez do mestre</span>}
        {combat.events?.map(event => <span key={event.name}>{event.hidden && <i className="fa-solid fa-eye-slash" />}{event.name} · {event.expires - combat.round}
          {gm && command('xmark', 'Remover evento ' + event.name, () => { send({ kind: 'combat.event', data: { name: event.name, duration: 0 } }); })}</span>)}
        {error && <span role="alert">{error}</span>}
      </div>
      <div id={panelId} className="battle-options" popover="auto" ref={attachPanel} style={panelStyle}>
        {gm && <>
          <h3>Iniciativa</h3>
          <ul>
            {orderedRoster.map((c) => {
              const name = c.event?.name ?? state.tokens[c.tokenId]?.name ?? 'Fora da visão';
              return (
                <li key={c.tokenId} data-token={c.tokenId}>
                  <span>{name}</span>
                  {c.initiative !== null && (initiativeMask?.tokens.has(c.tokenId)
                    ? <span aria-label={`Iniciativa de ${name} em andamento`}><i aria-hidden className="fa-solid fa-hourglass-half" /></span>
                    : <InitiativeInput tokenId={c.tokenId} value={c.initiative} name={name} />)}
                  <button type="button" className="secondary danger" disabled={busy}
                    title="Tirar do combate" aria-label={`Tirar ${name} do combate`}
                    onClick={() => { send({ kind: 'combat.remove', data: { tokenId: c.tokenId } }); }}>
                    <Icon name="xmark" />
                  </button>
                </li>
              );
            })}
          </ul>
          {outside.length > 0 && (
            <details>
              <summary>Adicionar ao combate</summary>
              <JoinForm tokens={outside} label="Adicionar" kind="combat.add" />
            </details>
          )}

          <EventForm key={state.campaign.id} campaign={state.campaign.id} send={send} busy={busy} />
          <CombatSettings combat={combat} send={send} busy={busy} />
        </>}
        {onOpenCarouselSettings && <button type="button" className="secondary" aria-haspopup="dialog" onClick={() => {
          document.getElementById(panelId)?.hidePopover();
          onOpenCarouselSettings();
        }}>Configurações do carrossel</button>}
        <DockPreferences {...preferences} />
        {gm && <button type="button" className="secondary danger" disabled={busy} onClick={end}>Encerrar combate</button>}
        {error && <p role="alert">{error}</p>}
      </div>
    </section>
  );
}
