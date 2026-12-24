import { useRef, useState } from 'react';
import type { InventoryEntry, ItemIdentification } from 'rules-engine';
import type { InventoryIdentificationHolder } from '../../../shared/protocol';
import { sendIntent } from '../store/table';
import { useInventoryLabels } from './inventory-labels';

/** Estado narrativo editável exclusivamente pelo mestre, com conflito explícito. */
export function IdentificationControls({ entry, holder, disabled = false }: { entry: InventoryEntry; holder: InventoryIdentificationHolder; disabled?: boolean }) {
  const saved = entry.identification ?? null;
  const [draft, setDraft] = useState<{ expected: ItemIdentification | null; value: ItemIdentification; holder: InventoryIdentificationHolder } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);
  const conflict = draft !== null && (JSON.stringify(draft.expected) !== JSON.stringify(saved) || JSON.stringify(draft.holder) !== JSON.stringify(holder));
  const value = draft?.value ?? saved ?? { identified: true, name: 'Item não identificado', description: '' };
  const stage = (change: Partial<ItemIdentification>) => {
    setDraft(previous => ({ holder: previous?.holder ?? holder, expected: previous ? previous.expected : saved, value: { ...(previous?.value ?? value), ...change } }));
  };
  const save = async () => {
    if (!draft || conflict || disabled || pending.current || !value.name.trim()) return;
    pending.current = true; setBusy(true); setError(null);
    try {
      const problem = await sendIntent({ kind: 'inventory.identification', data: {
        holder: draft.holder, instanceId: entry.instanceId, identification: { ...value, name: value.name.trim() },
        expectedIdentification: draft.expected,
      } });
      setError(problem);
      if (!problem) setDraft(null);
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { pending.current = false; setBusy(false); }
  };
  return <section className="stack" aria-label="Identificação do item">
    <h3>Identificação</h3>
    <p className="hint">Aparência narrativa desta pilha para jogadores; as regras e os recursos permanecem os mesmos.</p>
    <form className="stack" onSubmit={event => { event.preventDefault(); void save(); }}>
      <fieldset disabled={busy || conflict || disabled} className="stack">
        <label className="check"><input type="checkbox" checked={value.identified} onChange={event => { stage({ identified: event.target.checked }); }} /> Item identificado</label>
        <label>Nome não identificado<input required maxLength={100} value={value.name} onChange={event => { stage({ name: event.target.value }); }} /></label>
        <label>Descrição não identificada<textarea maxLength={4000} rows={4} value={value.description} onChange={event => { stage({ description: event.target.value }); }} /></label>
        <div className="row"><button type="submit" disabled={!draft || !value.name.trim()}>Salvar identificação</button>
        <button type="button" disabled={!draft} onClick={() => { setDraft(null); }}>Descartar</button></div>
      </fieldset>
    </form>
    {conflict && <p role="alert">Identificação alterada por outra ação. <button type="button" onClick={() => { setDraft(null); }}>Carregar versão atual</button></p>}
    {error && <p role="alert" className="error">{error}</p>}
  </section>;
}

export function StockIdentification({ holder, entries, disabled = false }: { holder: InventoryIdentificationHolder; entries: readonly InventoryEntry[]; disabled?: boolean }) {
  const [selected, setSelected] = useState('');
  const label = useInventoryLabels(entries, true);
  const entry = entries.find(item => item.instanceId === selected);
  if (!entries.length) return null;
  return <details className="stack"><summary>Identificação dos itens</summary>
    <label>Item<select value={entry?.instanceId ?? ''} onChange={event => { setSelected(event.target.value); }} disabled={disabled}>
      <option value="">Selecionar…</option>{entries.map(item => <option key={item.instanceId} value={item.instanceId}>{label(item)} × {item.quantity}</option>)}
    </select></label>
    {entry && <IdentificationControls key={entry.instanceId} entry={entry} holder={holder} disabled={disabled}/>}
  </details>;
}
