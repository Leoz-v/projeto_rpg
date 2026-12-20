import { useRef, useState } from 'react';
import { missingParkedTrayDice, type Intent, type PendingTrayRoll, type SharedDie, type SharedDieFlick } from '../../../shared/protocol';
import { sendIntent } from '../store/table';
import './manual-sheet-throw.css';

function TraySlot({ sides, slot, disabled, launch }: {
  sides: number; slot: number; disabled: boolean; launch: (slot: number, flick?: SharedDieFlick) => void;
}) {
  const pointer = useRef<{ id: number; x: number; y: number } | null>(null);
  const clamp = (x: number) => Math.max(0.05, Math.min(0.95, x));
  return <button type="button" className="pending-tray-slot" disabled={disabled}
    aria-label={'Arremessar d' + String(sides) + ' (' + String(slot + 1) + ')'}
    onClick={event => { if (event.detail === 0) launch(slot); }}
    onPointerDown={event => {
      if (disabled || !event.isPrimary || event.button !== 0) return;
      pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
      event.currentTarget.setPointerCapture(event.pointerId);
    }}
    onPointerCancel={() => { pointer.current = null; }}
    onLostPointerCapture={() => { pointer.current = null; }}
    onPointerUp={event => {
      const start = pointer.current;
      pointer.current = null;
      if (!start || start.id !== event.pointerId || disabled) return;
      const dx = event.clientX - start.x, dy = start.y - event.clientY;
      const distance = Math.hypot(dx, dy);
      if (distance < 12) { launch(slot); return; }
      const rect = event.currentTarget.getBoundingClientRect();
      launch(slot, {
        position: { x: clamp((start.x - rect.left) / rect.width), y: clamp(1 - (start.y - rect.top) / rect.height) },
        direction: { x: dx / distance, y: dy / distance },
      });
    }}>d{sides}</button>;
}

export function PendingTrayRollEntry({ roll, name, own, gm, canUseParked, ownedDice }: {
  roll: PendingTrayRoll; name: string; own: boolean; gm: boolean; canUseParked: boolean; ownedDice: readonly SharedDie[];
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const completed = roll.slots.filter(die => die.thrown).length;
  const missing = own && canUseParked ? missingParkedTrayDice(roll.slots, ownedDice) : [];
  function submit(intent: Intent) {
    setBusy(true);
    setError(null);
    void sendIntent(intent)
      .then(setError, () => { setError('Não foi possível atualizar o arremesso.'); })
      .finally(() => { setBusy(false); });
  }
  return <li className="entry" aria-label="Arremesso pendente">
    <p><strong>{own ? 'Seu arremesso' : 'Arremesso de ' + name}</strong>{roll.label ? ': ' + roll.label : ''} <code>{roll.formula}</code></p>
    <p role="status">{completed} de {roll.slots.length} dados arremessados.</p>
    {own && <p className="hint">Arraste um dado para arremessar todos os pendentes. Clique ou pressione Enter para arremessar só um.</p>}
    <div className="pending-tray-slots">
      {roll.slots.map((die, slot) => own && !die.thrown
        ? <TraySlot key={slot} sides={die.sides} slot={slot} disabled={busy} launch={(index, flick) => {
          submit({ kind: 'dice.tray_roll_throw', data: { id: roll.id, slot: index, ...(flick ? { flick, allRemaining: true } : {}) } });
        }} />
        : <span key={slot}>d{die.sides}{die.thrown ? ' (feito)' : ''}</span>)}
    </div>
    {missing.length > 0 && <button type="button" disabled={busy} onClick={() => {
      submit({ kind: 'dice.tray_roll_spawn', data: { id: roll.id } });
    }}>Colocar dados que faltam ({missing.length})</button>}{' '}
    {(own || gm) && <button type="button" disabled={busy} onClick={() => {
      submit({ kind: 'dice.tray_roll_finish', data: { id: roll.id } });
    }}>Encerrar arremesso</button>}
    {error && <p role="alert">{error}</p>}
  </li>;
}
