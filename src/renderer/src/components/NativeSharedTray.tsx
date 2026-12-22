import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react';
import type { TrayGrab, TrayPiece } from '../dice/native/tray-renderer';
import type { TableView } from '../../../shared/ipc';
import { MAX_SHARED_THROW_DICE, SHARED_DIE_FINISHES, type Intent, type SharedDie, type SharedDieFlick } from '../../../shared/protocol';
import { sendIntent } from '../store/table';

type Point = SharedDie['position'];
type Target = { position: Point } & ({ die: SharedDie; slot?: never } | { slot: number; die?: never });
type Sample = { x: number; y: number; time: number };
type Drag = { target: Target; pointer: number; x: number; y: number; throwing: boolean;
  context: string; button: HTMLButtonElement; moved: boolean; trail: Sample[] };
// How long a local flight waits for the Host state after its intent is accepted.
const RELEASE_GRACE_MS = 1000;
const clamp = (n: number) => Math.min(0.95, Math.max(0.05, n));
const identity = (die: SharedDie) => ({ id: die.id, expectedRevision: die.revision });

// Keep raw pointer samples even beyond the tray. Clamping the visible die
// must not erase the velocity of a flick that ends outside the canvas.
function sampleMotion(trail: Sample[], event: globalThis.PointerEvent) {
  const time = event.timeStamp;
  const last = trail.at(-1);
  if (last && time < last.time) return;
  if (last && last.x === event.clientX && last.y === event.clientY) return;
  trail.push({ x: event.clientX, y: event.clientY, time });
  while (trail.length > 2 && (trail[1]?.time ?? time) < time - 72) trail.shift();
}

function releaseDirection(start: Drag, now: number, size: number): SharedDieFlick['direction'] {
  const end = start.trail.at(-1);
  if (!end) return { x: 0, y: 0.16 };
  // A short window tracks last-second changes of direction. Give the newest
  // motion more weight and let a pause bleed momentum away.
  let vx = 0, vy = 0, weight = 0;
  for (const point of start.trail.slice(0, -1)) {
    const elapsed = Math.max(8, end.time - point.time);
    const w = Math.min(1, elapsed / 24) * Math.exp(-elapsed / 38);
    vx += (end.x - point.x) * w / elapsed;
    vy += (point.y - end.y) * w / elapsed;
    weight += w;
  }
  const magnitude = Math.hypot(vx, vy);
  const decay = Math.exp(-Math.max(0, now - end.time - 18) / 45);
  const speed = magnitude * 1000 * decay / (Math.max(weight, 1e-6) * size);
  if (magnitude < 1e-6) return { x: 0, y: 0.16 };
  // A long sweep gives extra carry only along the final stroke. A reversal
  // should follow the wrist, and holding still before release should soften it.
  const forward = ((end.x - start.x) * vx + (start.y - end.y) * vy) / magnitude;
  const sweep = Math.min(1, Math.max(0, forward / (size * 0.48)));
  const strength = Math.min(1, 0.16 + speed * 0.43 + sweep * 0.55 * Math.min(1, speed * 1.6));
  return { x: vx / magnitude * strength, y: vy / magnitude * strength };
}

/** A click carries no gesture. Vary it so consecutive throws do not share one path. */
function clickFlick(position: Point): SharedDieFlick {
  return { position, direction: {
    x: 0.5 - position.x + (Math.random() - 0.5) * 0.4, y: 0.6 + Math.random() * 0.15,
  } };
}

/** The overlay requests actions only. All persistent positions, revisions and faces come from the Host. */
export function NativeSharedTray({ view, slots, collapsed, toggle, grab, onGrab, endRelease, throwMode, setThrowMode }: {
  view: TableView; collapsed: boolean; toggle: () => void;
  slots: readonly (TrayPiece & { slot: number })[];
  grab: TrayGrab | undefined; onGrab: (grab?: TrayGrab) => void;
  endRelease: (flick: SharedDieFlick) => void;
  throwMode: boolean; setThrowMode: (enabled: boolean) => void;
}) {
  const { state, info } = view;
  const dice = state.sharedDice ?? [];
  const pending = state.pendingTrayRolls?.find(roll => roll.authorId === info.playerId);
  const editable = (die: SharedDie) => info.role === 'gm' || (state.sharedDiceAccess !== 'gm' && die.ownerId === info.playerId);
  const [ids, setIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const drag = useRef<Drag | null>(null);
  const selected = ids.flatMap(id => dice.filter(die => die.id === id && editable(die)));
  const context = JSON.stringify([collapsed, pending?.id, pending?.slots, state.sharedDiceAccess,
    dice.map(die => [die.id, die.revision, die.ownerId]), ids]);

  const cancelDrag = useCallback(() => {
    const start = drag.current;
    drag.current = null;
    if (start?.button.hasPointerCapture(start.pointer)) start.button.releasePointerCapture(start.pointer);
    onGrab(undefined);
  }, [onGrab]);

  useEffect(() => {
    const cancel = () => { if (drag.current) cancelDrag(); };
    if (drag.current && drag.current.context !== context) cancel();
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && drag.current) {
        event.preventDefault();
        event.stopPropagation();
        cancel();
      }
    };
    window.addEventListener('keydown', escape, true);
    window.addEventListener('blur', cancel);
    document.addEventListener('visibilitychange', cancel);
    return () => {
      window.removeEventListener('keydown', escape, true);
      window.removeEventListener('blur', cancel);
      document.removeEventListener('visibilitychange', cancel);
    };
  }, [context, cancelDrag]);

  function submit(intent: Intent, release?: TrayGrab) {
    if (sending.current) return;
    const flick = release?.flick;
    if (release) onGrab(release);
    sending.current = true;
    setBusy(true);
    setError(null);
    void sendIntent(intent).then(message => {
      setError(message);
      // The reply can arrive before the state with the roll. Ending the flight
      // here would put the die back and replay the throw from the start: the
      // playback takes it over, and the timer covers throws it does not show.
      if (flick) {
        if (message) endRelease(flick);
        else setTimeout(() => { endRelease(flick); }, RELEASE_GRACE_MS);
      }
      if (!message && intent.kind !== 'dice.move') setIds([]);
    }, () => {
      setError('Não foi possível atualizar a bandeja.');
      if (flick) endRelease(flick);
    }).finally(() => {
      sending.current = false;
      setBusy(false);
    });
  }

  function roll(anchor: SharedDie, flick?: SharedDieFlick) {
    const group = selected.some(item => item.id === anchor.id) ? selected : [anchor];
    const refs = group.map(identity);
    const launch = flick ? { anchorId: anchor.id, flick } : undefined;
    const release = flick ? { id: anchor.id, revision: anchor.revision, position: flick.position, flick } : undefined;
    if (pending) {
      const slots = pending.slots.filter(slot => !slot.thrown).map(slot => slot.sides);
      for (const die of group) {
        const slot = slots.indexOf(die.sides);
        if (slot < 0) { setError('Escolha dados compatíveis com o arremesso pendente.'); return; }
        slots.splice(slot, 1);
      }
      submit({ kind: 'dice.tray_roll_parked', data: { id: pending.id, dice: refs, launch } }, release);
    } else if (group.length > 1) submit({ kind: 'dice.throw_group', data: { dice: refs, launch } }, release);
    else submit({ kind: 'dice.throw', data: { ...identity(anchor), flick } }, release);
  }

  function select(die: SharedDie) {
    setError(null);
    const current = selected.map(item => item.id);
    if (current.includes(die.id)) setIds(current.filter(id => id !== die.id));
    else if (current.length < MAX_SHARED_THROW_DICE) setIds([...current, die.id]);
    else setError('Selecione até oito dados.');
  }

  function launchSlot(slot: number, flick?: SharedDieFlick, allRemaining = false) {
    if (!pending || pending.slots[slot]?.thrown !== false) return;
    const piece = slots.find(item => item.slot === slot);
    if (!piece) return;
    const launch = flick ?? clickFlick(piece.position);
    submit({ kind: 'dice.tray_roll_throw', data: { id: pending.id, slot, flick: launch, ...(allRemaining && { allRemaining: true }) } },
      { id: piece.id, revision: piece.revision, position: launch.position, flick: launch });
  }

  function hold({ die, slot }: Target, position: Point, throwing: boolean) {
    const piece = die ?? slots.find(item => item.slot === slot);
    if (!piece) return;
    const group = slot !== undefined ? slots : selected.some(item => item.id === piece.id) ? selected : [piece];
    onGrab({ id: piece.id, revision: piece.revision, position,
      ...(throwing && { throwIds: group.map(item => item.id) }) });
  }

  function track(event: PointerEvent<HTMLButtonElement>, release: boolean) {
    const start = drag.current;
    if (!start || start.pointer !== event.pointerId || start.button !== event.currentTarget) return;
    const { die, slot, position: origin } = start.target;
    const tray = event.currentTarget.parentElement?.getBoundingClientRect();
    if (start.context !== context || busy || !tray?.width || !tray.height || (die && !editable(die))) {
      cancelDrag();
      return;
    }
    const dx = event.clientX - start.x;
    const dy = start.y - event.clientY;
    const distance = Math.hypot(dx, dy);
    if (start.throwing) {
      for (const point of event.nativeEvent.getCoalescedEvents()) sampleMotion(start.trail, point);
      sampleMotion(start.trail, event.nativeEvent);
    }
    if (release) cancelDrag();
    if (!start.moved && distance < 6) {
      if (release) {
        if (die) select(die);
        else launchSlot(slot);
      }
      return;
    }
    start.moved = true;
    const position = { x: clamp(origin.x + dx / tray.width), y: clamp(origin.y + dy / tray.height) };
    if (!release) {
      hold(start.target, position, start.throwing);
    } else if (start.throwing) {
      const direction = releaseDirection(start, event.timeStamp, Math.min(tray.width, tray.height));
      const flick = { position, direction };
      if (die) roll(die, flick);
      else launchSlot(slot, flick, true);
    } else if (die) submit({ kind: 'dice.move', data: { ...identity(die), position } });
  }

  function handlers(target: Target) {
    return {
      onPointerDown(event: PointerEvent<HTMLButtonElement>) {
        if (!event.isPrimary || event.button !== 0 || drag.current || busy) return;
        setError(null);
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { target, pointer: event.pointerId, button: event.currentTarget, context, moved: false,
          trail: [{ x: event.clientX, y: event.clientY, time: event.timeStamp }],
          x: event.clientX, y: event.clientY, throwing: event.shiftKey || throwMode || target.slot !== undefined };
        // A tap still throws one die. Lift the whole pending set once a drag starts.
        if (drag.current.throwing && (target.slot === undefined || slots.length === 1)) hold(target, target.position, true);
      },
      onPointerMove(event: PointerEvent<HTMLButtonElement>) { track(event, false); },
      onPointerUp(event: PointerEvent<HTMLButtonElement>) { track(event, true); },
      onPointerCancel(event: PointerEvent<HTMLButtonElement>) { if (drag.current?.pointer === event.pointerId) cancelDrag(); },
      onLostPointerCapture(event: PointerEvent<HTMLButtonElement>) { if (drag.current?.pointer === event.pointerId) cancelDrag(); },
    };
  }

  const first = selected[0];
  return <div className="vtt-parked" role="group" aria-label="Bandeja de dados compartilhados">
    {!collapsed && dice.map(die => {
      const label = 'd' + String(die.sides);
      const name = state.players[die.ownerId]?.displayName ?? 'Jogador';
      const description = label + ' · ' + name + ' · ' + (die.face === null ? 'Ainda não rolado' : String(die.face));
      const finish = SHARED_DIE_FINISHES[die.finish ?? 'midnight'];
      const canMove = editable(die);
      const held = grab?.id === die.id && grab.revision === die.revision;
      const point = held ? grab.position : die.position;
      return <button key={die.id} type="button" className="vtt-parked-die" aria-label={description}
        aria-pressed={selected.includes(die)} disabled={!canMove} aria-disabled={busy} data-held={held}
        title={description + (canMove ? ' • Clique para selecionar. Arraste para ' + (throwMode ? 'arremessar' : 'mover') + '. Shift + arraste para arremessar. Setas movem, R rola.' : '')}
        style={{ left: String(point.x * 100) + '%', bottom: String(point.y * 100) + '%' }}
        {...handlers({ position: die.position, die })}
        onKeyDown={event => {
          if (event.ctrlKey || event.metaKey || event.altKey || drag.current) return;
          const dx = Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft');
          const dy = Number(event.key === 'ArrowUp') - Number(event.key === 'ArrowDown');
          if (!dx && !dy && !['Escape', 'r', 'R'].includes(event.key)) return;
          event.stopPropagation();
          event.preventDefault();
          if (busy || event.repeat) return;
          if (event.key === 'Escape') { setIds([]); setThrowMode(false); setError(null); }
          else if (!dx && !dy) roll(die);
          else if (event.shiftKey) roll(die, { position: die.position, direction: { x: dx, y: dy } });
          else submit({ kind: 'dice.move', data: { ...identity(die), position: {
            x: clamp(die.position.x + dx * 0.04), y: clamp(die.position.y + dy * 0.06),
          } } });
        }}
        onClick={event => { if (!busy && event.detail === 0) select(die); }}>
        {die.face === null
          ? <span style={{ background: finish.diceColor, color: finish.labelColor }}>{label}</span>
          : <small>{die.face}</small>}
      </button>;
    })}
    {!collapsed && slots.map(({ slot, sides, position, id }) => {
      const held = grab?.id === id;
      const point = held ? grab.position : position;
      return <button type="button" className="vtt-pending-die" key={id} data-held={held}
        aria-label={'Arremessar d' + String(sides) + ' pendente ' + String(slot + 1)} disabled={busy}
        title={'d' + String(sides) + ' · Arraste para arremessar todos os dados pendentes. Clique ou use as setas para arremessar só este. Esc cancela.'}
        style={{ left: String(point.x * 100) + '%', bottom: String(point.y * 100) + '%' }}
        {...handlers({ slot, position })}
        onKeyDown={event => {
          if (event.ctrlKey || event.metaKey || event.altKey || drag.current) return;
          const x = Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft');
          const y = Number(event.key === 'ArrowUp') - Number(event.key === 'ArrowDown');
          if (!x && !y) return;
          event.preventDefault();
          event.stopPropagation();
          if (!event.repeat && !busy) launchSlot(slot, { position, direction: { x, y } });
        }}
        onClick={event => { if (event.detail === 0) launchSlot(slot); }}>
        <span aria-hidden="true">{sides}</span>
      </button>;
    })}
    <div className="vtt-dsn-tray-tools">
      {!collapsed && error && <span role="alert">{error}</span>}
      {!collapsed && pending && <span role="status">Pendentes · {slots.length}</span>}
      {!collapsed && dice.some(editable) && <button type="button" className="secondary" aria-pressed={throwMode}
        disabled={busy} onClick={() => { cancelDrag(); setThrowMode(!throwMode); }}>
        {throwMode ? 'Arrastar para arremessar' : 'Arrastar para mover'}
      </button>}
      {!collapsed && first && <>
        <button type="button" disabled={busy} onClick={() => { roll(first); }}>{pending ? 'Arremessar' : selected.every(die => die.face !== null) ? 'Rolar de novo' : 'Rolar'} ({selected.length})</button>
        <button type="button" className="secondary" onClick={() => { setIds([]); setError(null); }}>Limpar seleção</button>
      </>}
      <button type="button" className="secondary" aria-expanded={!collapsed} onClick={() => { cancelDrag(); setIds([]); setThrowMode(false); toggle(); }}>
        {collapsed ? 'Mostrar dados' : 'Ocultar dados'}
      </button>
    </div>
  </div>;
}
