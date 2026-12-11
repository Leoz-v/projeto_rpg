import { useRef, useState } from 'react';
import type { SessionCharacter } from '../../../shared/protocol';
export function EncumbranceRuleControl({ character }: { character: SessionCharacter }) {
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
      else if (r.value.status === 'pending_gm') setError('Aguardando aprovação do mestre');
    } catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)); }
    finally { pending.current = false; setBusy(false); }
  }
  return <div className="stack"><label className="check"><input type="checkbox" disabled={busy} checked={character.movementEncumbrance ?? false} onChange={(e) => { void update(e.target.checked); }} /> Regra opcional: penalidade de deslocamento por carga</label>
    <p className="hint">Acima de 1/3 da capacidade: −10 ft; acima de 2/3: −20 ft. Não altera testes ou salvaguardas. Peso conhecido é limite inferior.</p>
    {error && <p role="alert" className="error">{error}</p>}</div>;
}
