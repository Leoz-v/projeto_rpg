import { useEffect, useRef, useState } from 'react';
import { DescriptionControls } from './DescriptionControls';
import { GoldHeaderUnderline } from './GoldHeaderUnderline';
import { EnrichedNpcDescription, plainNpcDescription } from './NpcBiography';
import { useTabPanelActive } from './TidyPersistentTab';
import type { TidyTheme } from '../types';

interface Journal { text: string; revision: number }
export function readNpcJournalDraft(key: string): Journal | null {
  try {
    const value: unknown = JSON.parse(globalThis.localStorage?.getItem(key) ?? 'null');
    if (!value || typeof value !== 'object') return null;
    const draft = value as Partial<Journal>;
    return typeof draft.text === 'string' && draft.text.length <= 4000 && typeof draft.revision === 'number' && Number.isSafeInteger(draft.revision) && draft.revision >= 0 ? { text: draft.text, revision: draft.revision } : null;
  } catch { return null; }
}
export function NpcJournalEditor({ tokenId, journal, canEdit, legacyKey, storageKey, save, theme, unlocked, onUnlock, onFinish }: {
  tokenId: string; journal: Journal; canEdit: boolean; legacyKey: string; storageKey: string;
  save: (revision: number, text: string) => Promise<string | null>; theme: TidyTheme;
  unlocked: boolean; onUnlock: () => void; onFinish?: () => void;
}) {
  const [draft, setDraft] = useState<Journal | null>(() => canEdit ? readNpcJournalDraft(storageKey) : null);
  const [busy, setBusy] = useState(false);
  const [legacy] = useState(() => {
    if (!canEdit) return '';
    try { return globalThis.localStorage?.getItem(legacyKey) ?? ''; } catch { return ''; }
  });
  const active = useTabPanelActive();
  const editing = active && canEdit && unlocked;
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
    if (!editing || !draft || conflict || !dirty || lock.current) return;
    lock.current = true; setBusy(true); setError(null);
    try {
      const failure = await save(draft.revision, draft.text);
      setError(failure);
      if (failure === null) setDraft(null);
    } catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)); }
    finally { lock.current = false; setBusy(false); }
  }
  return <section className="npc-journal flexcol" data-token-id={tokenId}>
    <p className="color-text-lighter">Diário privado deste token, sincronizado com o Host. Apenas o mestre e seus donos podem acessar. {unlocked && 'Salve o diário separadamente da variante.'}</p>
    {canEdit && !unlocked && dirty && <p className="color-text-lighter">Há um rascunho privado não salvo. Abra a edição para continuar.</p>}
    {error && <p role="alert">{error}</p>}
    <section className="journal-entry-viewer flexcol">
      <div className="title-container"><h2 className="title flexrow"><span className="flex1"><i className="fas fa-lock" aria-hidden="true" /> Diário</span>
        {!unlocked && <DescriptionControls label="Diário" value={journal.text} plainText={plainNpcDescription(journal.text)}
          theme={theme} active={active} onError={setError} onEdit={canEdit && !busy ? onUnlock : undefined} />}
      </h2><GoldHeaderUnderline /></div>
      {editing ? <>
        <div className="flexible-editor-container singleton">
          {canEdit && !draft && !journal.text && legacy.length > 0 && legacy.length <= 4000 && <button type="button" disabled={busy}
            onClick={() => setDraft({ text: legacy, revision: journal.revision })}>Importar anotação local como rascunho</button>}
          {conflict && <div role="alert"><p>O diário mudou em outra ficha. Revise a versão atual antes de sobrescrever.</p>
            <details><summary>Texto atual</summary><EnrichedNpcDescription value={journal.text} /></details>
            <button type="button" disabled={busy} onClick={() => setDraft(d => d && ({ ...d, revision: journal.revision }))}>Manter rascunho sobre a versão atual</button></div>}
          <label className="font-label-medium">Texto<textarea aria-label="Diário do NPC" rows={14} maxLength={4000} disabled={busy}
            value={draft?.text ?? journal.text} onChange={event => { if (editing && !lock.current) setDraft({ revision: draft?.revision ?? journal.revision, text: event.target.value }); }} /></label>
          <span className="color-text-lighter">{(draft?.text ?? journal.text).length}/4000</span>
          {draft && <div className="flexrow">
            <button type="button" className="button button-primary" disabled={busy || conflict || !dirty} onClick={() => { void commit(); }}>Salvar diário</button>
            <button type="button" className="button button-secondary" disabled={busy} onClick={() => { setDraft(null); setError(null); }}>Descartar rascunho</button>
          </div>}
        </div>
      </> : journal.text ? <div className="editor" data-target="npcJournal.text"><EnrichedNpcDescription value={journal.text} /></div>
        : <div className="journal-empty empty-state-container">{canEdit && !unlocked ? <button type="button" className="button button-tertiary"
          onClick={onUnlock}><i className="fas fa-feather" aria-hidden="true" /> Editar diário</button> : <span className="color-text-lighter">Nenhuma anotação.</span>}</div>}
    </section>
    {unlocked && onFinish && <div className="sheet-footer flexrow biography-footer"><div className="footer-content-right flexrow">
      <button type="button" className="button button-icon-only button-primary" aria-label="Encerrar edição privada" title="Encerrar edição privada"
        disabled={busy} onClick={onFinish}><i className="fas fa-lock" aria-hidden="true" /></button>
    </div></div>}
  </section>;
}
