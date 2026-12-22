import { useRef, useState } from 'react';
import type { TidyTheme } from '../types';
import { InlineSpellCasting } from './InlineSpellCasting';

export function NpcConcentrationCheckDialog({ name, modifier, theme, onCheck, onClose }: {
  name: string;
  modifier?: number;
  theme: TidyTheme;
  onCheck: (dc: number) => Promise<string | null>;
  onClose: () => void;
}) {
  const [dc, setDc] = useState(10);
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);
  const pendingRef = useRef(false);
  return <InlineSpellCasting spellName="Teste de concentração" theme={theme} onClose={onClose}>
    {({ onCancel, onDone, onPendingChange }) => <div className="stack">
      <p>{name} · Salvaguarda de Constituição {modifier === undefined ? '' : (modifier >= 0 ? '+' : '') + String(modifier)}</p>
      <label>CD<input type="number" min={10} max={30} value={Number.isNaN(dc) ? '' : dc} onChange={event => setDc(event.target.valueAsNumber)} /></label>
      {error && <p role="alert">{error}</p>}
      <div className="flexrow"><button type="button" className="button button-secondary" disabled={pending} onClick={onCancel}>Cancelar</button>
        <button type="button" className="button button-primary" disabled={pending || !Number.isInteger(dc) || dc < 10 || dc > 30}
          onClick={() => {
            if (pendingRef.current) return;
            pendingRef.current = true; setPending(true); onPendingChange(true);
            void onCheck(dc).then(problem => { if (problem) setError(problem); else onDone(); }, (cause: unknown) => setError(String(cause)))
              .finally(() => { pendingRef.current = false; setPending(false); onPendingChange(false); });
          }}>Rolar salvaguarda</button></div>
    </div>}
  </InlineSpellCasting>;
}
