import { useRef, useState, type PointerEvent } from 'react';
import type { TableView } from '../../../shared/ipc';
import { MAX_SHARED_THROW_DICE, SHARED_DIE_FINISHES, type Intent, type SharedDie, type SharedDieFlick } from '../../../shared/protocol';
import { sendIntent } from '../store/table';

type Drag = { id: string; revision: number; pointer: number; x: number; y: number; throwing: boolean };
const clamp = (n: number) => Math.min(0.95, Math.max(0.05, n));
const identity = (die: SharedDie) => ({ id: die.id, expectedRevision: die.revision });

/** The overlay requests actions only. All persistent positions, revisions and faces come from the Host. */
export function NativeSharedTray({ view, collapsed, toggle }: {
  view: TableView; collapsed: boolean; toggle: () => void;
}) {
  const { state, info } = view;
  const dice = state.sharedDice ?? [];
  const pending = state.pendingTrayRolls?.find(roll => roll.authorId === info.playerId);
  const editable = (die: SharedDie) => info.role === 'gm' || (state.sharedDiceAccess !== 'gm' && die.ownerId === info.playerId);
  const [ids, setIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const drag = useRef<Drag | null>(null);
  const selected = ids.flatMap(id => dice.filter(die => die.id === id && editable(die)));
  const [ghost, setGhost] = useState<{ x: number; y: number; text: string } | null>(null);

  function submit(intent: Intent) {
    if (busy) return;
    setBusy(true);
    setError(null);
    void sendIntent(intent).then(message => {
      setError(message);
      if (!message) setIds([]);
    }, () => { setError('Não foi possível atualizar a bandeja.'); }).finally(() => { setBusy(false); });
  }

  function roll(anchor: SharedDie, flick?: SharedDieFlick) {
    const group = selected.includes(anchor) ? selected : [anchor];
    const refs = group.map(identity);
    const launch = flick ? { anchorId: anchor.id, flick } : undefined;
    if (pending) {
      const slots = pending.slots.filter(slot => !slot.thrown).map(slot => slot.sides);
      for (const die of group) {
        const slot = slots.indexOf(die.sides);
        if (slot < 0) { setError('Escolha dados compatíveis com o arremesso pendente.'); return; }
        slots.splice(slot, 1);
      }
      submit({ kind: 'dice.tray_roll_parked', data: { id: pending.id, dice: refs, launch } });
    } else if (group.length > 1) submit({ kind: 'dice.throw_group', data: { dice: refs, launch } });
    else submit({ kind: 'dice.throw', data: { ...identity(anchor), flick } });
  }

  function select(die: SharedDie) {
    setError(null);
    const current = selected.map(item => item.id);
    if (current.includes(die.id)) setIds(current.filter(id => id !== die.id));
    else if (current.length < MAX_SHARED_THROW_DICE) setIds([...current, die.id]);
    else setError('Selecione até oito dados.');
  }

  function track(event: PointerEvent<HTMLButtonElement>, die: SharedDie, release: boolean) {
    const start = drag.current;
    if (!start || start.pointer !== event.pointerId || start.id !== die.id) return;
    if (release) { drag.current = null; setGhost(null); }
    const tray = event.currentTarget.parentElement?.getBoundingClientRect();
    if (!tray?.width || !tray.height || start.revision !== die.revision || !editable(die)) return;
    const dx = event.clientX - start.x;
    const dy = start.y - event.clientY;
    const distance = Math.hypot(dx, dy);
    if (distance < 6) {
      if (release) select(die);
      else setGhost(null);
      return;
    }
    const position = { x: clamp(die.position.x + dx / tray.width), y: clamp(die.position.y + dy / tray.height) };
    if (!release) setGhost({ ...position, text: start.throwing ? 'Arremessar' : 'Mover' });
    else if (start.throwing) roll(die, { position: die.position, direction: { x: dx / distance, y: dy / distance } });
    else submit({ kind: 'dice.move', data: { ...identity(die), position } });
  }

  const first = selected[0];
  return <div className="vtt-parked" role="group" aria-label="Bandeja de dados compartilhados">
    {!collapsed && dice.map(die => {
      const label = 'd' + String(die.sides);
      const name = state.players[die.ownerId]?.displayName ?? 'Jogador';
      const description = label + ' · ' + name + ' · ' + (die.face === null ? 'Ainda não rolado' : String(die.face));
      const finish = SHARED_DIE_FINISHES[die.finish ?? 'midnight'];
      const canMove = editable(die);
      return <button key={die.id} type="button" className="vtt-parked-die" aria-label={description}
        aria-pressed={selected.includes(die)} disabled={busy || !canMove}
        title={description + (canMove ? ' • Clique para selecionar, arraste para mover ou use Shift + arraste para arremessar.' : '')}
        style={{ left: String(die.position.x * 100) + '%', bottom: String(die.position.y * 100) + '%' }}
        onPointerDown={event => {
          if (!event.isPrimary || event.button !== 0 || drag.current) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { id: die.id, revision: die.revision, pointer: event.pointerId,
            x: event.clientX, y: event.clientY, throwing: event.shiftKey };
        }}
        onPointerMove={event => { track(event, die, false); }}
        onPointerUp={event => { track(event, die, true); }}
        onLostPointerCapture={event => {
          if (drag.current?.pointer === event.pointerId) { drag.current = null; setGhost(null); }
        }}
        onClick={event => { if (event.detail === 0) select(die); }}>
        {die.face === null
          ? <span style={{ background: finish.diceColor, color: finish.labelColor }}>{label}</span>
          : <small>{die.face}</small>}
      </button>;
    })}
    {ghost && <span className="vtt-parked-ghost" style={{ left: String(ghost.x * 100) + '%', bottom: String(ghost.y * 100) + '%' }}>{ghost.text}</span>}
    <div className="vtt-dsn-tray-tools">
      {!collapsed && error && <span role="alert">{error}</span>}
      {!collapsed && first && <>
        <button type="button" disabled={busy} onClick={() => { roll(first); }}>{pending ? 'Arremessar' : 'Rolar'} ({selected.length})</button>
        <button type="button" className="secondary" onClick={() => { setIds([]); setError(null); }}>Limpar seleção</button>
      </>}
      <button type="button" className="secondary" aria-expanded={!collapsed} onClick={toggle}>
        {collapsed ? 'Mostrar dados' : 'Ocultar dados'}
      </button>
    </div>
  </div>;
}
