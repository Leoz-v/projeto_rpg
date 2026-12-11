import { useEffect, useRef, useState } from 'react';

interface Journal { text: string; revision: number }
function readDraft(key: string): Journal | null {
  try {
    const value: unknown = JSON.parse(globalThis.localStorage?.getItem(key) ?? 'null');
    if (!value || typeof value !== 'object') return null;
    const draft = value as Partial<Journal>;
    return typeof draft.text === 'string' && draft.text.length <= 4000 && typeof draft.revision === 'number' && Number.isSafeInteger(draft.revision) && draft.revision >= 0 ? { text: draft.text, revision: draft.revision } : null;
  } catch { return null; }
}
export function NpcJournalEditor({ tokenId, journal, canEdit, legacy, storageKey, save }: { tokenId: string; journal: Journal; canEdit: boolean; legacy: string; storageKey: string; save: (revision: number, text: string) => Promise<string | null> }) {
  const [draft, setDraft] = useState<Journal | null>(() => canEdit ? readDraft(storageKey) : null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lock = useRef(false);
  const conflict = draft !== null && draft.revision !== journal.revision && draft.text !== journal.text;
  const dirty = draft !== null && draft.text !== journal.text;
  useEffect(() => {
    if (!canEdit) return;
    try {
      if (draft) globalThis.localStorage?.setItem(storageKey, JSON.stringify(draft));
      else globalThis.localStorage?.removeItem(storageKey);
    } catch { /* optional storage */ }
  }, [canEdit, draft, storageKey]);
  async function commit() {
    if (!canEdit || !draft || conflict || !dirty || lock.current) return;
    lock.current = true; setBusy(true); setError(null);
    try {
      const failure = await save(draft.revision, draft.text);
      setError(failure);
      if (failure === null) setDraft(null);
    } catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)); }
    finally { lock.current = false; setBusy(false); }
  }
  return <section className="flexcol" style={{ gap: '0.4rem' }} data-token-id={tokenId}>
    <p className="color-text-lighter">Diário deste token, privado ao mestre e seus donos.</p>
    {canEdit && !draft && !journal.text && legacy.length > 0 && legacy.length <= 4000 && <button type="button" disabled={busy} onClick={() => setDraft({ text: legacy, revision: journal.revision })}>Importar anotação local como rascunho</button>}
    {conflict && canEdit && <div role="alert"><p>O diário mudou em outra ficha. Revise a versão atual antes de sobrescrever.</p><details><summary>Texto atual</summary><p style={{ whiteSpace: 'pre-wrap' }}>{journal.text}</p></details>
      <button type="button" disabled={busy} onClick={() => setDraft((d) => d && ({ ...d, revision: journal.revision }))}>Manter rascunho sobre a versão atual</button></div>}
    {error && <p role="alert">{error}</p>}
    <textarea aria-label="Diário do NPC" rows={14} maxLength={4000} disabled={!canEdit || busy} value={canEdit ? draft?.text ?? journal.text : journal.text} onChange={(e) => setDraft({ revision: draft?.revision ?? journal.revision, text: e.target.value })} style={{ width: '100%', resize: 'vertical' }} />
    {canEdit && draft && <div className="flexrow"><button type="button" disabled={busy || conflict || !dirty} onClick={() => { void commit(); }}>Salvar diário</button><button type="button" disabled={busy} onClick={() => { setDraft(null); setError(null); }}>Descartar rascunho</button></div>}
  </section>;
}
