import { useRef, useState } from 'react';
import type { SessionCharacter } from '../../../shared/protocol';
import { formatLength, useMeasurements } from '../store/measurements';
export function EncumbranceRuleControl({ character }: { character: SessionCharacter }) {
  const { length: lengthUnit } = useMeasurements();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);
  async function update(enabled: boolean) {
    if (pending.current) return;
    pending.current = true; setBusy(true); setError(null);
    try {
      const r = await window.vtt.sendIntent({ kind: 'character.encumbrance', data: { characterId: character.id, enabled } });
      if (!r.ok) setError(r.error.message);
      else if (r.value.status === 'rejected') setError(r.value.message);
    } catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)); }
    finally { pending.current = false; setBusy(false); }
  }
  return <div className="stack"><label className="check"><input type="checkbox" disabled={busy} checked={character.movementEncumbrance ?? false} onChange={(e) => { void update(e.target.checked); }} /> Regra opcional: penalidade de deslocamento por carga</label>
    <p className="hint">Acima de 1/3 da capacidade: −{formatLength(10, lengthUnit)}; acima de 2/3: −{formatLength(20, lengthUnit)}. Não altera testes ou salvaguardas. Peso conhecido é limite inferior.</p>
    {error && <p role="alert" className="error">{error}</p>}</div>;
}
