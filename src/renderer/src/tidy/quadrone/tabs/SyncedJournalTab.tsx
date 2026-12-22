import { confirmAction, confirmThen } from '../../../store/confirm';
import { useTabPanelAttributes, useTabPanelActive } from '../components/TidyPersistentTab';
import { useEffect, useRef, useState } from 'react';
import { DescriptionControls } from '../components/DescriptionControls';
import { GoldHeaderUnderline } from '../components/GoldHeaderUnderline';
import { useTidyContextMenu } from '../context-menu/FloatingContextMenu';
import { useTidySetting } from '../settings/store';
import { buildJournalContextMenu } from '../context-menu/builders';
import { currentMenuRow, rowMenuKeyboard } from '../context-menu/secondary-row-menu';
import { journalSelection } from '../features/journal-selection';
import { SearchActionBar } from '../components/QuadronePrimitives';
import type { CharacterJournalEntry, JournalDraft } from '../host-api';
import type { TidyCharacterContext } from '../types';
import { scopedStorageKey } from '../persistence-scope';

const MAX_ENTRIES = 20;
const MAX_TITLE = 120;
const MAX_CONTENT = 4000;

interface EditDraft {
  id: string | null;
  revision: number | null;
  entry: JournalDraft;
}
interface LocalNote { id: string; title: string; content: string }

function isDraft(value: unknown): value is JournalDraft {
  if (typeof value !== 'object' || value === null) return false;
  const e = value as Record<string, unknown>;
  return typeof e.title === 'string' && typeof e.content === 'string' &&
    (e.visibility === 'private' || e.visibility === 'shared') &&
    e.title.length <= MAX_TITLE && e.content.length <= MAX_CONTENT;
}
function readDraft(key: string): EditDraft | null {
  try {
    const value: unknown = JSON.parse(globalThis.localStorage?.getItem(key) ?? 'null');
    if (typeof value !== 'object' || value === null) return null;
    const e = value as Partial<EditDraft>;
    if (!isDraft(e.entry)) return null;
    if (e.id === null && e.revision === null) return { id: null, revision: null, entry: e.entry };
    if (typeof e.id !== 'string' || typeof e.revision !== 'number' || !Number.isSafeInteger(e.revision) || e.revision < 1) return null;
    return { id: e.id, revision: e.revision, entry: e.entry };
  } catch { return null; }
}
function localNotes(key: string): LocalNote[] {
  try {
    const value: unknown = JSON.parse(globalThis.localStorage?.getItem(key) ?? '[]');
    if (!Array.isArray(value)) return [];
    return (value as unknown[]).flatMap((entry) => {
      if (typeof entry !== 'object' || entry === null) return [];
      const note = entry as Record<string, unknown>;
      return typeof note.id === 'string' && typeof note.title === 'string' && typeof note.content === 'string'
        ? [{ id: note.id, title: note.title, content: note.content }] : [];
    });
  } catch { return []; }
}
function fields(entry: CharacterJournalEntry): JournalDraft {
  return { title: entry.title, content: entry.content, visibility: entry.visibility };
}
function blank(): EditDraft {
  return { id: null, revision: null, entry: { title: '', content: '', visibility: 'private' } };
}

export function SyncedJournalTab({ ctx }: { ctx: TidyCharacterContext }) {
  const panel = useTabPanelAttributes('journal');
  const { character, adapter, canEdit } = ctx;
  const panelActive = useTabPanelActive();
  const { openMenu } = useTidyContextMenu();
  const [menusEnabled] = useTidySetting('useContextMenu');
  const scope = { campaignId: ctx.view.state.campaign.id, playerId: ctx.view.info.playerId };
  const key = scopedStorageKey('vtt:tidy5e:journal-draft', scope, character.id);
  const legacyKey = scopedStorageKey('vtt:tidy5e:journal', scope, character.id);
  const entries = character.journal ?? [];
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState<EditDraft | null>(() => canEdit ? readDraft(key) : null);
  const [legacy, setLegacy] = useState<LocalNote[]>(() => canEdit ? localNotes(legacyKey) : []);
  const [legacyId, setLegacyId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const filtered = entries.filter((entry) => (entry.title + '\n' + entry.content).toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
  const { active, previous, next } = journalSelection(filtered, selectedId);
  const canNavigate = panelActive && !busy && (!canEdit || draft === null);
  const latestMenu=useRef({key,ctx,entries,filtered,canNavigate,menusEnabled});
  latestMenu.current={key,ctx,entries,filtered,canNavigate,menusEnabled};
  const currentMenuEntry=(entry:CharacterJournalEntry)=>{
    const now=latestMenu.current;
    return now.key===key && now.canNavigate && !pending.current && now.menusEnabled && currentMenuRow(now.filtered,entry)?now:undefined;
  };
  const journalMenu=(entry:CharacterJournalEntry,event:Parameters<typeof openMenu>[0])=>{
    if(!currentMenuEntry(entry))return;
    const mutable=()=>{const now=currentMenuEntry(entry);return now?.ctx.canEdit?now:undefined;};
    openMenu(event,buildJournalContextMenu({canEdit,onOpen:()=>{if(currentMenuEntry(entry))select(entry.id);},
      onEdit:()=>{if(mutable())edit(entry);},
      onDuplicate:entries.length<MAX_ENTRIES?()=>{const now=mutable();if(!now||now.entries.length>=MAX_ENTRIES)return;
        setDraft({...blank(),entry:{...fields(entry),title:(entry.title+' (cópia)').slice(0,MAX_TITLE),visibility:'private'}});setError(null);}:undefined,
      onDelete:()=>{if(mutable())remove(entry);},
    }),ctx.theme);
  };
  const create = () => { if (canEdit && canNavigate && entries.length < MAX_ENTRIES) { setDraft(blank()); setError(null); } };
  const select = (id: string) => { if (canNavigate && filtered.some(entry => entry.id === id)) { setSelectedId(id); setError(null); } };
  const edit = (entry: CharacterJournalEntry) => { if (canEdit && canNavigate) { setDraft({ id: entry.id, revision: entry.revision, entry: fields(entry) }); setError(null); } };
  const remove = (entry: CharacterJournalEntry) => { if (canEdit && canNavigate) confirmThen({ title: 'Excluir esta anotação?', action: 'Excluir', danger: true }, () => void run(() => adapter.removeJournalEntry(character.id, entry.id, entry.revision), () => setSelectedId(null))); };
  const current = draft?.id ? entries.find((entry) => entry.id === draft.id) : undefined;
  const conflict = draft !== null && draft.id !== null && current?.revision !== draft.revision;

  useEffect(() => {
    if (!canEdit) return;
    try {
      if (draft) globalThis.localStorage?.setItem(key, JSON.stringify(draft));
      else globalThis.localStorage?.removeItem(key);
    } catch { /* optional storage */ }
  }, [canEdit, draft, key]);

  async function run(operation: () => Promise<string | null>, applied: () => void) {
    if (!canEdit || !panelActive || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      const failure = await operation();
      if (failure === null) applied();
      else setError(failure);
    } catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)); }
    finally { pending.current = false; setBusy(false); }
  }

  function update(entry: Partial<JournalDraft>) {
    if (!canEdit || !panelActive || pending.current) return;
    setDraft((prev) => prev ? { ...prev, entry: { ...prev.entry, ...entry } } : prev);
  }

  async function save() {
    if (!canEdit || !panelActive || !draft || conflict || pending.current) return;
    const entry = { ...draft.entry, title: draft.entry.title.trim() };
    if (!entry.title || !isDraft(entry)) { setError('Informe um título válido e respeite os limites de texto.'); return; }
    if (draft.id === null && entries.length >= MAX_ENTRIES) { setError('Limite de anotações atingido.'); return; }
    if (entry.visibility === 'shared' && current?.visibility !== 'shared' &&
      !(await confirmAction({ title: 'Compartilhar esta anotação com todos os participantes da campanha?', action: 'Compartilhar' }))) return;
    const id = draft.id;
    const revision = draft.revision;
    void run(() => id !== null && revision !== null
      ? adapter.updateJournalEntry(character.id, id, revision, entry)
      : adapter.createJournalEntry(character.id, entry), () => { setDraft(null); setSelectedId(id); });
  }

  function importLocal() {
    if (!canEdit || !ctx.unlocked || !panelActive || draft || pending.current || entries.length >= MAX_ENTRIES) return;
    const note = legacy.find((entry) => entry.id === legacyId);
    if (!note) return;
    if (note.title.length > MAX_TITLE || note.content.length > MAX_CONTENT) {
      setError('Anotação local excede os limites. O original permanece intacto; reduza o texto antes de importar.');
      return;
    }
    setDraft({ ...blank(), entry: { title: note.title, content: note.content, visibility: 'private' } });
    setError(null);
    setLegacyId('');
  }

  return <div {...panel}><div className="flexcol flex1" style={{ minWidth: 0, minHeight: 0 }}>
    <SearchActionBar value={search} placeholder="Buscar no diário…" onChange={setSearch} trailing={canEdit ?
      <button type="button" className="button button-primary button-small" disabled={busy || draft !== null || entries.length >= MAX_ENTRIES}
        onClick={create}>Nova anotação</button> : null} />
    <div className="flexcol" style={{ gap: '0.6rem', minHeight: 0 }}>
      <p className="color-text-lighter">Privada: dono e mestre. Compartilhada: leitura por todos na mesa. {canEdit && `${entries.length}/${MAX_ENTRIES} entradas.`}</p>
      {canEdit && ctx.unlocked && legacy.length > 0 && <div className="flexrow" style={{ gap: '0.35rem' }}>
        <select aria-label="Anotação local" value={legacyId} disabled={busy || draft !== null} onChange={(e) => setLegacyId(e.target.value)}>
          <option value="">Importar anotação local…</option>
          {legacy.map((note, index) => <option key={note.id + index} value={note.id}>{note.title || 'Sem título'}</option>)}
        </select>
        <button type="button" disabled={!legacyId || busy || draft !== null || entries.length >= MAX_ENTRIES} onClick={importLocal}>Importar como rascunho</button>
        <button type="button" disabled={busy || draft !== null} onClick={() => setLegacy(localNotes(legacyKey))}>Atualizar lista local</button>
      </div>}
      {error && <p role="alert" className="color-text-warning">{error}</p>}
      <div className="tab-content" style={{ minHeight: 0 }}>
        {entries.length === 0 && !draft && canEdit ? <div className="journal-empty empty-state-container">
          <button type="button" className="button button-tertiary" disabled={!canNavigate} onClick={create}><i className="fas fa-plus" aria-hidden="true" /> Nova anotação</button>
        </div> : <>
        <div className="journal-entry-selector">
          <nav className="tidy-vertical-tab-strip" aria-label="Entradas do diário">
            <ol className="tidy-vertical-tabs flexcol include-numbers">
              {filtered.map(entry => <li key={entry.id} className={'vertical-tab' + (active?.id === entry.id && !draft ? ' selected' : '')} data-tidy-journal-id={entry.id}
                onContextMenu={menusEnabled && canNavigate ? event => journalMenu(entry,event) : undefined}
                onKeyDown={event=>rowMenuKeyboard(event,anchor=>journalMenu(entry,anchor))}>
                <button type="button" className="unbutton" disabled={!canNavigate} aria-current={active?.id === entry.id && !draft ? 'page' : undefined} onClick={() => select(entry.id)}>
                  <i className={entry.visibility === 'shared' ? 'fas fa-users' : 'fas fa-lock'} aria-hidden="true" /> {entry.title}
                </button>
              </li>)}
            </ol>
          </nav>
          {!filtered.length && <p className="color-text-lighter">Nenhuma anotação corresponde à busca.</p>}
          <div className="action-buttons">
            <button type="button" className="button button-icon-only" aria-label="Página anterior" disabled={!canNavigate || !previous} onClick={() => { if (previous) select(previous.id); }}><i className="fas fa-chevron-left" aria-hidden="true" /></button>
            {canEdit && <button type="button" className="button add" disabled={!canNavigate || entries.length >= MAX_ENTRIES} onClick={create}><i className="fas fa-file-circle-plus" aria-hidden="true" /> Nova</button>}
            <button type="button" className="button button-icon-only" aria-label="Próxima página" disabled={!canNavigate || !next} onClick={() => { if (next) select(next.id); }}><i className="fas fa-chevron-right" aria-hidden="true" /></button>
          </div>
        </div>
        <section className="journal-entry-viewer" aria-label="Leitor do diário" data-prop={active ? 'journal.' + active.id + '.content' : undefined}>
          {draft && canEdit ? <>
            {conflict && <div role="alert" className="flexcol">
              <p>A anotação foi alterada ou removida em outra ficha. Revise a versão atual ou salve o rascunho como uma nova anotação privada.</p>
              {current && <details><summary>Versão atual: {current.title}</summary><p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{current.content}</p></details>}
              {current && <button type="button" disabled={busy} onClick={() => { setDraft({ id: current.id, revision: current.revision, entry: fields(current) }); setError(null); }}>Carregar versão atual</button>}
              <button type="button" disabled={busy || entries.length >= MAX_ENTRIES} onClick={() => { setDraft({ id: null, revision: null, entry: { ...draft.entry, visibility: 'private' } }); setError(null); }}>Salvar como nova anotação</button>
            </div>}
            <form className="flexcol" style={{ gap: '0.4rem' }} onSubmit={(event) => { event.preventDefault(); void save(); }}>
              <label>Título<input required maxLength={MAX_TITLE} disabled={busy} value={draft.entry.title} onChange={(e) => update({ title: e.target.value })} /></label>
              <label>Visibilidade<select disabled={busy} value={draft.entry.visibility} onChange={(e) => update({ visibility: e.target.value === 'shared' ? 'shared' : 'private' })}>
                <option value="private">Privada (dono e mestre)</option><option value="shared">Compartilhada (mesa)</option>
              </select></label>
              <label>Texto<textarea rows={14} maxLength={MAX_CONTENT} disabled={busy} value={draft.entry.content} onChange={(e) => update({ content: e.target.value })} style={{ width: '100%', resize: 'vertical' }} /></label>
              <span className="color-text-lighter">{draft.entry.content.length}/{MAX_CONTENT}</span>
              <div className="flexrow">
                <button type="submit" disabled={busy || conflict} className="button button-primary">{busy ? 'Salvando…' : 'Salvar'}</button>
                <button type="button" disabled={busy} onClick={() => { confirmThen({ title: 'Descartar o rascunho?', action: 'Descartar', danger: true }, () => { setDraft(null); setError(null); }); }}>Descartar</button>
              </div>
            </form>
          </> : active ? <>
            <div className="title-container"><h2 className="title flexrow"><span className="flex1">{active.title}</span>
              <DescriptionControls label={active.title} value={active.content} theme={ctx.theme} active={panelActive} onError={setError}
                onEdit={canEdit && canNavigate ? () => edit(active) : undefined} />
            </h2><GoldHeaderUnderline /></div>
            <span className="color-text-lighter">{active.visibility === 'shared' ? 'Compartilhada' : 'Privada'} · {new Date(active.updatedAt).toLocaleString('pt-BR')}</span>
            <div className="editor"><div className="user-select-text" data-target={'journal.' + active.id + '.content'} style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{active.content || '—'}</div></div>
            {canEdit && <button type="button" className="button button-secondary" disabled={!canNavigate} onClick={() => remove(active)}>Excluir</button>}
          </> : <p>Selecione ou crie uma anotação.</p>}
        </section></>}
      </div>
    </div>
  </div></div>;
}
