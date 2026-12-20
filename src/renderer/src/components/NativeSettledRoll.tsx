import { useEffect, useRef, useState, type PointerEvent } from 'react';
import type { PhysicsPose } from '../dice/native/physics';
import type { NativeDiceTrayRenderer } from '../dice/native/tray-renderer';
import { sendIntent } from '../store/table';

export interface SettledRoll {
  entryId: string;
  poses: readonly PhysicsPose[];
  renderer: NativeDiceTrayRenderer;
  draw: (poses: readonly PhysicsPose[]) => void;
  pin: () => boolean;
  dismiss: () => void;
}

type Point = { x: number; y: number };
type Grip = {
  pointer: number; id: string; start: Point; last: Point; time: number; velocity: Point;
  original: readonly PhysicsPose[];
};

// Both pieces of a percentile roll are one logical die.
function root(pose: PhysicsPose) {
  return pose.kind === 'd100' || pose.kind === 'd10ones' ? pose.id.replace(/:(tens|ones)$/u, '') : pose.id;
}

/** Repositioning is local. The explicit button requests a separate public Host roll. */
export function NativeSettledRoll({ roll }: { roll: SettledRoll }) {
  const { renderer } = roll;
  const [poses, setPoses] = useState(roll.poses);
  const [selected, setSelected] = useState<PhysicsPose>();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const drag = useRef<Grip | null>(null);
  const frame = useRef(0);
  const surface = useRef<HTMLDivElement>(null);
  const kind = selected?.kind === 'd10ones' ? 'd100' : selected?.kind;

  useEffect(() => {
    const element = surface.current;
    if (!element) return;
    const observer = new ResizeObserver(() => { setPoses(current => [...current]); });
    observer.observe(element);
    return () => { observer.disconnect(); cancelAnimationFrame(frame.current); };
  }, []);

  function show(next: readonly PhysicsPose[]) {
    roll.draw(next);
    setPoses(next);
  }
  function cancel() {
    cancelAnimationFrame(frame.current);
    const grip = drag.current;
    drag.current = null;
    if (grip) show(grip.original);
  }
  function move(original: readonly PhysicsPose[], id: string, dx: number, dy: number, lift: boolean) {
    // Clamp the pair together and keep its relative spacing through the drag.
    const origin = renderer.project([0, 0, 0]);
    const edge = renderer.project([1, 0, -1]);
    const mx = Math.abs(edge.x - origin.x);
    const my = origin.y - edge.y;
    for (const pose of original) {
      if (root(pose) !== id) continue;
      const p = renderer.project(pose.position);
      dx = Math.max(mx - p.x, Math.min(1 - mx - p.x, dx));
      dy = Math.max(my - p.y, Math.min(1 - my - p.y, dy));
    }
    show(original.map(pose => {
      if (root(pose) !== id) return pose;
      const p = renderer.project(pose.position);
      const position = renderer.atScreen(p.x + dx, p.y + dy, pose.position[1] + (lift ? 0.85 : 0));
      return { ...pose, position };
    }));
    return { x: dx, y: dy };
  }
  function track(event: PointerEvent<HTMLButtonElement>, release: boolean) {
    const grip = drag.current;
    const bounds = surface.current?.getBoundingClientRect();
    if (!grip || grip.pointer !== event.pointerId || !bounds?.width || !bounds.height) return;
    const dx = (event.clientX - grip.start.x) / bounds.width;
    const dy = (event.clientY - grip.start.y) / bounds.height;
    const dt = event.timeStamp - grip.time;
    if (dt > 0 && (!release || dt > 65 || event.clientX !== grip.last.x || event.clientY !== grip.last.y)) {
      const limit = (n: number) => Math.max(-3.5, Math.min(3.5, n * 1000 / Math.max(dt, 8)));
      grip.velocity.x = limit((event.clientX - grip.last.x) / bounds.width);
      grip.velocity.y = limit((event.clientY - grip.last.y) / bounds.height);
      grip.time = event.timeStamp;
      grip.last = { x: event.clientX, y: event.clientY };
    }
    let position = move(grip.original, grip.id, dx, dy, !release);
    if (!release) return;
    drag.current = null;
    if (Math.hypot(dx * bounds.width, dy * bounds.height) < 8 ||
      Math.hypot(grip.velocity.x, grip.velocity.y) < 0.45) return;
    let last = 0;
    const glide = (now: number) => {
      const seconds = last ? Math.max(0, now - last) / 1000 : 0;
      last = now;
      const drag = Math.exp(-4 * seconds);
      const step = (1 - drag) / 4;
      const x = position.x + grip.velocity.x * step;
      const y = position.y + grip.velocity.y * step;
      position = move(grip.original, grip.id, x, y, false);
      // Reflect only the blocked component. A percentile pair shares a single velocity.
      grip.velocity.x *= drag * (position.x === x ? 1 : -0.66);
      grip.velocity.y *= drag * (position.y === y ? 1 : -0.66);
      if (Math.hypot(grip.velocity.x, grip.velocity.y) > 0.025) frame.current = requestAnimationFrame(glide);
    };
    frame.current = requestAnimationFrame(glide);
  }

  function reroll() {
    if (!kind || busy || !roll.pin()) return;
    cancel();
    setBusy(true);
    setError(null);
    void sendIntent({ kind: 'dice.roll', data: {
      formula: '1' + kind, visibility: 'public', interactive: 'never', label: 'Nova rolagem da bandeja',
    } }).then(message => {
      if (message) setError(message);
      else roll.dismiss();
    }, () => { setError('Não foi possível rolar o dado.'); }).finally(() => { setBusy(false); });
  }

  return <div ref={surface} className="vtt-parked vtt-settled" role="group" aria-label="Seus dados recém-rolados"
    onKeyDown={event => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        if (drag.current) cancel();
        else roll.dismiss();
      }
    }}>
    {poses.map(pose => {
      const point = renderer.project(pose.position);
      const label = pose.kind === 'd100' ? 'Dezenas' : pose.kind === 'd10ones' ? 'Unidades' : pose.kind;
      return <button key={pose.id} type="button" className="vtt-settled-die" disabled={busy}
        aria-label={label + ' · ' + String(pose.value)} aria-pressed={!!selected && root(selected) === root(pose)}
        style={{ left: String(point.x * 100) + '%', top: String(point.y * 100) + '%' }}
        title="Arraste para mover ou selecione para rolar outro dado."
        onFocus={() => { roll.pin(); }}
        onPointerDown={event => {
          if (event.button !== 0 || !event.isPrimary || drag.current || !roll.pin()) return;
          cancelAnimationFrame(frame.current);
          event.currentTarget.setPointerCapture(event.pointerId);
          const start = { x: event.clientX, y: event.clientY };
          drag.current = { id: root(pose), pointer: event.pointerId, original: poses, start, last: start,
            time: event.timeStamp, velocity: { x: 0, y: 0 } };
          setSelected(pose);
          move(poses, root(pose), 0, 0, true);
        }}
        onPointerMove={event => { track(event, false); }} onPointerUp={event => { track(event, true); }}
        onLostPointerCapture={event => { if (drag.current?.pointer === event.pointerId) cancel(); }}
        onPointerCancel={cancel}
        onClick={event => { if (event.detail === 0 && roll.pin()) setSelected(pose); }}
        onKeyDown={event => {
          const x = Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft');
          const y = Number(event.key === 'ArrowDown') - Number(event.key === 'ArrowUp');
          if ((!x && !y) || drag.current || !roll.pin()) return;
          event.preventDefault();
          event.stopPropagation();
          cancelAnimationFrame(frame.current);
          setSelected(pose);
          move(poses, root(pose), x * 0.04, y * 0.06, false);
        }} />;
    })}
    <div className="vtt-dsn-tray-tools" onFocus={() => { roll.pin(); }}>
      {error && <span role="alert">{error}</span>}
      {kind ? <button type="button" disabled={busy} onClick={reroll}>Rolar novo {kind} em público</button>
        : <span>Arraste um dado para mover</span>}
      <button className="secondary" type="button" onClick={roll.dismiss}>Dispensar</button>
    </div>
  </div>;
}
