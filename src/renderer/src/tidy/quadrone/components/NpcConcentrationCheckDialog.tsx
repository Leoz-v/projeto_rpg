import { useRef, useState } from 'react';
import type { TidyTheme } from '../types';
import type { DeclaredRollMode } from '../host-api';
import { InlineSpellCasting } from './InlineSpellCasting';

export function NpcConcentrationCheckDialog({ name, modifier, theme, onCheck, onClose }: {
  name: string;
  modifier?: number;
  theme: TidyTheme;
  onCheck: (dc: number, mode: DeclaredRollMode) => Promise<string | null>;
  onClose: () => void;
}) {
  const [dc, setDc] = useState(10);
  const [mode, setMode] = useState<DeclaredRollMode>('normal');
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);
  const pendingRef = useRef(false);
  return <InlineSpellCasting spellName="Teste de concentração" theme={theme} onClose={onClose}>
    {({ onCancel, onDone, onPendingChange }) => <div className="stack">
      <p>{name} · Salvaguarda de Constituição {modifier === undefined ? '' : (modifier >= 0 ? '+' : '') + String(modifier)}</p>
      <label>CD<input type="number" min={10} max={30} value={Number.isNaN(dc) ? '' : dc} onChange={event => setDc(event.target.valueAsNumber)} /></label>
      <label>Modo de rolagem
        <select value={mode} disabled={pending} onChange={event => setMode(event.target.value as DeclaredRollMode)}>
          <option value="normal">Normal</option>
          <option value="advantage">Vantagem</option>
          <option value="disadvantage">Desvantagem</option>
        </select>
      </label>
      <p className="hint">Os modificadores de regras continuam a ser aplicados automaticamente.</p>
      {error && <p role="alert">{error}</p>}
      <div className="flexrow"><button type="button" className="button button-secondary" disabled={pending} onClick={onCancel}>Cancelar</button>
        <button type="button" className="button button-primary" disabled={pending || !Number.isInteger(dc) || dc < 10 || dc > 30}
          onClick={() => {
            if (pendingRef.current) return;
            pendingRef.current = true; setPending(true); onPendingChange(true);
            void onCheck(dc, mode).then(problem => { if (problem) setError(problem); else onDone(); }, (cause: unknown) => setError(String(cause)))
              .finally(() => { pendingRef.current = false; setPending(false); onPendingChange(false); });
          }}>Rolar salvaguarda</button></div>
    </div>}
  </InlineSpellCasting>;
}
