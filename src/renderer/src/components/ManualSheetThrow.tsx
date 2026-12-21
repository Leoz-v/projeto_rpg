import { useEffect, useRef, useState } from 'react';
import { MANUAL_SHEET_ROLL_TTL_MS, type IntentData, type SharedDieFlick } from '../../../shared/protocol';
import { sendIntent } from '../store/table';
import './manual-sheet-throw.css';
import { ABILITY_LABEL, SKILL_LABEL } from './sheet-labels';

export type ManualThrowRequest = Omit<IntentData<'roll.manual_prepare'>, 'requestId'> |
  Omit<IntentData<'roll.manual_attack_prepare'>, 'requestId'> | IntentData<'roll.damage'> | IntentData<'hit_dice.spend'>;
export type ManualThrowPresentation = { label?: string; onRolled?: () => void };
type Stage = { id: string; phase: 'preparing' | 'ready' | 'throwing' | 'error'; description: string; trayDie: number | null; onRolled?: (() => void) | undefined; error?: string };
type Point = { x: number; y: number };

const unavailable = 'Não foi possível comunicar com a mesa.';
const dismiss = (id: string): void => {
  void sendIntent({ kind: 'roll.manual_cancel', data: { requestId: id } }).catch(() => {});
};

export function useManualSheetThrow() {
  const active = useRef<string | null>(null);
  const throwing = useRef(false);
  const [stage, setStage] = useState<Stage | null>(null);
  useEffect(() => () => {
    const id = active.current;
    active.current = null;
    if (id) dismiss(id);
  }, []);

  function cancel() {
    if (throwing.current) return;
    const id = active.current;
    active.current = null;
    if (id) dismiss(id);
    setStage(null);
  }

  function prepare(data: ManualThrowRequest, options?: ManualThrowPresentation) {
    if (active.current !== null || stage !== null) return;
    const id = crypto.randomUUID();
    active.current = id;
    const hitDie = 'die' in data;
    const damage = 'instanceId' in data;
    const trayDie = hitDie ? data.die : damage ? null : 20;
    const checkLabel = hitDie ? 'Dado de Vida: d' + String(data.die) : damage ? (data.critical ? 'Dano crítico' : 'Dano de arma')
      : !('target' in data) || data.target.kind === 'attack' ? 'Ataque de arma'
      : data.target.kind === 'skill' ? SKILL_LABEL[data.target.skill]
      : (data.target.kind === 'save' ? 'Salvaguarda de ' : 'Teste de ') + ABILITY_LABEL[data.target.ability].long;
    const label = options?.label ?? checkLabel;
    const mode = hitDie ? '' : damage ? (data.versatile ? ' · Duas mãos' : '')
      : data.advantage ? ' · Vantagem declarada' : data.disadvantage ? ' · Desvantagem declarada' : '';
    const description = label + (!hitDie && data.visibility === 'gm' ? ' · Rolagem secreta' : ' · Rolagem pública') + mode;
    const presentation = { id, description, trayDie, onRolled: options?.onRolled };
    setStage({ ...presentation, phase: 'preparing' });
    const requestId = id;
    const intent = hitDie ? { kind: 'roll.manual_hit_die_prepare' as const, data: { ...data, requestId } }
      : damage ? { kind: 'roll.manual_damage_prepare' as const, data: { ...data, requestId } }
      : 'attacker' in data ? { kind: 'roll.manual_attack_prepare' as const, data: { ...data, requestId } }
      : { kind: 'roll.manual_prepare' as const, data: { ...data, requestId } };
    void sendIntent(intent).then(error => {
      if (active.current !== id) { if (!error) dismiss(id); return; }
      if (error) {
        active.current = null;
        setStage({ ...presentation, phase: 'error', error });
      } else setStage({ ...presentation, phase: 'ready' });
    }, () => {
      if (active.current !== id) return;
      active.current = null;
      dismiss(id);
      setStage({ ...presentation, phase: 'error', error: unavailable });
    });
  }

  function launch(flick?: SharedDieFlick) {
    const id = active.current;
    if (!id || stage?.phase !== 'ready' || throwing.current) return;
    throwing.current = true;
    setStage({ ...stage, phase: 'throwing' });
    const finish = (error: string | null): void => {
      throwing.current = false;
      if (active.current !== id) return;
      active.current = null;
      if (error) {
        dismiss(id);
        setStage({ ...stage, phase: 'error', error });
      } else {
        setStage(null);
        stage.onRolled?.();
      }
    };
    void sendIntent({ kind: 'roll.manual_throw', data: { requestId: id, ...(flick ? { flick } : {}) } })
      .then(finish, () => { finish(unavailable); });
  }

  return { prepare, panel: stage ? <ManualSheetThrow key={stage.id} stage={stage} cancel={cancel} launch={launch} /> : null };
}

function ManualSheetThrow({ stage, cancel, launch }: { stage: Stage; cancel: () => void; launch: (flick?: SharedDieFlick) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const gesture = useRef<(Point & { pointerId: number }) | null>(null);
  const heldButton = useRef<HTMLButtonElement | null>(null);
  const [position, setPosition] = useState<Point | null>(null);
  const [hint, setHint] = useState('');
  const [expired, setExpired] = useState(false);
  const enabled = stage.phase === 'ready' && !expired;
  useEffect(() => {
    const node = dialog.current;
    if (node && !node.open) node.showModal();
    return () => { node?.close(); };
  }, []);
  useEffect(() => {
    if (stage.phase !== 'ready') return;
    const timer = window.setTimeout(() => { setExpired(true); }, MANUAL_SHEET_ROLL_TTL_MS);
    return () => { window.clearTimeout(timer); };
  }, [stage.phase]);
  const clamp = (value: number) => Math.max(0.05, Math.min(0.95, value));

  const diceLabel = stage.trayDie === null ? null : 'd' + String(stage.trayDie);

  return <dialog className="manual-sheet-throw" ref={dialog} aria-label="Arremessar dado da ficha"
    onKeyDownCapture={event => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      if (!(event.target instanceof HTMLButtonElement)) return;
      // Wait for release so a held key cannot activate the underlying sheet after close.
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat && !event.target.disabled) heldButton.current = event.target;
    }}
    onKeyUpCapture={event => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      event.stopPropagation();
      const button = heldButton.current;
      heldButton.current = null;
      if (button && event.target === button && !button.disabled) button.click();
    }}
    onCancel={event => { event.preventDefault(); cancel(); }}>
    <h2>Arremessar dado da ficha</h2>
    <p>{stage.description}</p>
    <p className="hint">Arraste e solte {diceLabel ? 'o ' + diceLabel : 'os dados'} para arremessar. Ou use o botão sem gesto. O Host decide o resultado.</p>
    <button className="manual-sheet-tray" type="button" disabled={!enabled} aria-label={diceLabel ? 'Bandeja do ' + diceLabel : 'Bandeja de dano'}
      onClick={event => { if (event.detail === 0) launch(); }}
      onPointerDown={event => {
        if (!enabled || !event.isPrimary || event.button !== 0) return;
        gesture.current = { x: event.clientX, y: event.clientY, pointerId: event.pointerId };
        event.currentTarget.setPointerCapture(event.pointerId);
        setHint('');
      }}
      onPointerMove={event => {
        if (gesture.current?.pointerId !== event.pointerId) return;
        const rect = event.currentTarget.getBoundingClientRect();
        setPosition({ x: clamp((event.clientX - rect.left) / rect.width), y: clamp((event.clientY - rect.top) / rect.height) });
      }}
      onPointerCancel={() => { gesture.current = null; setPosition(null); }}
      onLostPointerCapture={() => { gesture.current = null; setPosition(null); }}
      onPointerUp={event => {
        const start = gesture.current;
        if (!start || start.pointerId !== event.pointerId) return;
        gesture.current = null;
        setPosition(null);
        const dx = event.clientX - start.x, dy = start.y - event.clientY, distance = Math.hypot(dx, dy);
        if (distance < 24) { setHint('Arraste um pouco mais antes de soltar.'); return; }
        const rect = event.currentTarget.getBoundingClientRect();
        launch({
          position: { x: clamp((start.x - rect.left) / rect.width), y: clamp(1 - (start.y - rect.top) / rect.height) },
          direction: { x: dx / distance, y: dy / distance },
        });
      }}>
      <span className="manual-sheet-die" style={position ? { left: String(position.x * 100) + '%', top: String(position.y * 100) + '%' } : undefined} aria-hidden="true">{diceLabel ?? 'Dados'}</span>
    </button>
    {stage.error ? <p role="alert">{stage.error}</p> :
      expired ? <p role="alert">O arremesso expirou. Abra uma nova rolagem na ficha.</p> :
      <p role="status">{stage.phase === 'preparing' ? 'Preparando…' : stage.phase === 'throwing' ? 'Arremessando…' : hint}</p>}
    <div className="manual-sheet-actions">
      <button type="button" disabled={!enabled} onClick={() => { launch(); }}>Arremessar sem gesto</button>
      <button type="button" disabled={stage.phase === 'throwing'} onClick={cancel}>{stage.phase === 'error' || expired ? 'Fechar' : 'Cancelar'}</button>
    </div>
  </dialog>;
}
