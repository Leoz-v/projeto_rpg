import { confirmThen } from '../../../store/confirm';
import { useRef, useState } from 'react';
import type { TidyCharacterContext } from '../types';

const TARGETS = [
  ['ac', 'CA'], ['hp_max', 'PV máximos'], ['initiative', 'Iniciativa'],
  ['speed.walk', 'Deslocamento (ft)'], ['save.all', 'Salvaguardas'],
  ['attack.weapon', 'Ataques com arma'], ['damage.weapon', 'Dano com arma'],
  ['spell_save_dc', 'CD de magia'],
] as const;

/** Fallback for hosts without the full native adjustment editor. */
export function AdjustmentPanel({ ctx }: { ctx: TidyCharacterContext }) {
  const { adapter, character } = ctx;
  const canAdjust = ctx.isGm && ctx.canEdit && ctx.unlocked;
  const [name, setName] = useState('');
  const [target, setTarget] = useState<string>('ac');
  const [value, setValue] = useState('1');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  async function run(operation: () => Promise<string | null>, onApplied?: () => void) {
    if (!canAdjust || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      const failure = await operation();
      setError(failure);
      if (failure === null) onApplied?.();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally { pending.current = false; setBusy(false); }
  }
  return <section className="flexcol" aria-label="Ajustes e efeitos" style={{ gap: '0.5rem' }}>
    <h3>Ajustes e efeitos</h3>
    {character.adjustments.length === 0 && <p>Nenhum ajuste ativo.</p>}
    <ul>{character.adjustments.map((adjustment) => <li key={adjustment.id}>
      <div className="flexrow"><strong className="flex1">{adjustment.name}</strong>
        {canAdjust && <button type="button" disabled={busy} className="button button-borderless" onClick={() => {
          confirmThen({ title: 'Remover o ajuste "' + adjustment.name + '"?', action: 'Remover', danger: true }, () => void run(() => adapter.removeAdjustment(character.id, adjustment.id)));
        }}>Remover</button>}
      </div>
      <details><summary>Efeitos ({adjustment.effects.length})</summary><pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{JSON.stringify(adjustment.effects, null, 2)}</pre></details>
    </li>)}</ul>
    {canAdjust && <form onSubmit={(e) => {
      e.preventDefault();
      const amount = /^[+-]?\d+$/.test(value.trim()) ? Number(value) : NaN;
      if (!Number.isSafeInteger(amount) || amount === 0 || Math.abs(amount) > 100000 || !TARGETS.some(([id]) => id === target)) {
        setError('Informe um modificador inteiro diferente de zero.');
        return;
      }
      void run(() => adapter.addAdjustment(character.id, name, [{ type: 'flat_bonus', target, value: amount }]), () => { setName(''); setValue('1'); });
    }}>
      <fieldset className="flexcol" disabled={busy}>
        <label>Nome<input required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label>Modificar<select value={target} onChange={(e) => setTarget(e.target.value)}>{TARGETS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        <label>Valor<input type="number" step="1" min="-100000" max="100000" required value={value} onChange={(e) => setValue(e.target.value)} /></label>
        <button type="submit" className="button button-primary">{busy ? 'Enviando…' : 'Adicionar ajuste'}</button>
      </fieldset>
    </form>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
