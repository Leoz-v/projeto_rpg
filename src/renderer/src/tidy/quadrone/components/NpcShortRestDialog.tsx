import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { NpcHitDie } from 'rules-engine/rest';
import { DocumentSheetDialog } from '../applications/Dialogs';
import type { TidyTheme } from '../types';

type Pool = { die: NpcHitDie; count: number; available: number; spent: number };
export function NpcShortRestDialog({ name, pool, constitutionModifier, current, maximum, theme, onRest, onClose }: {
  name: string; pool: Pool; constitutionModifier: number; current: number; maximum: number; theme: TidyTheme;
  onRest: (pool: Pool, count: number) => Promise<string | null>; onClose: () => void;
}) {
  const [opened] = useState(pool);
  const [count, setCount] = useState(0);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const lock = useRef(false);
  const stale = opened.die !== pool.die || opened.count !== pool.count || opened.spent !== pool.spent;
  const valid = Number.isInteger(count) && count >= 0 && count <= opened.available;
  const close = () => { if (!lock.current) onClose(); };
  async function submit() {
    if (lock.current || stale || !valid) return;
    lock.current = true; setPending(true); setError(undefined);
    try { const failure = await onRest(opened, count); if (failure) setError(failure); else onClose(); }
    catch (cause) { setError(String(cause)); }
    finally { lock.current = false; setPending(false); }
  }
  const content = <DocumentSheetDialog title="Descanso curto" subtitle={name} initialTheme={theme}
    iconClass="fas fa-utensils" dialogClass="npc-short-rest-dialog" hideFooter onClose={close}>
    <div className="flexcol" style={{ gap: '.5rem' }}>
      <p>PV atuais: {current}/{maximum}</p>
      <p>Dados de Vida: {pool.available}/{pool.count} d{pool.die}. Cada dado recupera 1d{pool.die} {constitutionModifier >= 0 ? '+' : '−'} {Math.abs(constitutionModifier)} (mínimo 1), respeitando regras de cura.</p>
      <label>Dados de Vida a gastar<input type="number" min={0} max={opened.available} value={Number.isNaN(count) ? '' : count}
        disabled={pending || stale || opened.available === 0} onChange={event => setCount(event.target.valueAsNumber)} /></label>
      <p className="hint">Zero recupera apenas recursos de descanso curto. Descanso longo recupera a reserva de dados.</p>
      {stale && <p role="alert">A reserva mudou. Feche e abra o descanso novamente.</p>}
      {error && <p role="alert">{error}</p>}
      <div className="flexrow"><button type="button" className="button button-secondary" disabled={pending} onClick={close}>Cancelar</button>
        <button type="button" className="button button-primary" disabled={pending || stale || !valid} onClick={() => { void submit(); }}>Descansar</button></div>
    </div>
  </DocumentSheetDialog>;
  return typeof document === 'undefined' ? content : createPortal(content, document.body);
}
