import { useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { TableView } from '../../../shared/ipc';
import type { CampaignSheet, IntentData, SessionCharacter, Token } from '../../../shared/protocol';
import { canUseSheet } from '../../../shared/sheet-access';
import { sendIntent } from '../store/table';
import { confirmAction } from '../store/confirm';
import { TidyItemSheet, TidySettingsScope } from '../tidy';
import { projectPayload } from './content/CompendiumEntrySheet';
import { useContentRefs } from './content/ContentWorkspace';

export type DirectoryEntry =
  | { type: 'character'; sheet: SessionCharacter }
  | { type: 'npc'; sheet: Token; stored: boolean }
  | { type: 'document'; sheet: CampaignSheet };

export function entryOwner(entry: DirectoryEntry, view: TableView) {
  return entry.type === 'npc'
    ? entry.sheet.ownerIds[0] ?? Object.keys(view.state.players).find(id => view.state.players[id]?.role === 'gm') ?? view.info.playerId
    : entry.sheet.ownerId;
}

function useSheetForm() {
  const ref = useRef<HTMLFormElement>(null);
  useLayoutEffect(() => {
    const form = ref.current;
    if (!form) return;
    const field = form.querySelector<HTMLElement>('input, textarea');
    field?.focus({ preventScroll: true });
    form.scrollIntoView({ block: 'nearest' });
  }, []);
  return ref;
}

export function SheetSettings({ view, entry, folders, close }: {
  view: TableView; entry: DirectoryEntry; folders: string[]; close: () => void;
}) {
  const form = useSheetForm();
  const listId = useId();
  const { sheet, type } = entry;
  const [name, setName] = useState(sheet.name);
  const [folder, setFolder] = useState(sheet.folder ?? '');
  const [owner, setOwner] = useState(entryOwner(entry, view));
  const editors = type === 'npc' ? sheet.ownerIds.slice(1) : sheet.editorIds ?? [];
  const players = Object.entries(view.state.players).sort(([, a], [, b]) => a.displayName.localeCompare(b.displayName, 'pt-BR'));
  const [roles, setRoles] = useState(() => Object.fromEntries(players.map(([id]) =>
    [id, editors.includes(id) ? 'edit' : sheet.readerIds?.includes(id) ? 'read' : 'none'])));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const members = players.filter(([id, p]) => id !== owner && p.role !== 'gm');
  async function save() {
    const ids = (role: string) => members.filter(([id]) => roles[id] === role).map(([id]) => id);
    const data: IntentData<'sheet.access'> = {
      type, id: sheet.id, ownerId: owner, editorIds: ids('edit'), readerIds: ids('read'),
      folder: folder.trim() || null, ...(type === 'npc' ? { npcName: name.trim() } : {}),
    };
    setBusy(true);
    const message = await sendIntent({ kind: 'sheet.access', data });
    setBusy(false);
    if (message) setError(message); else close();
  }
  const unusedPortrait = type === 'npc' && !sheet.form && !sheet.shift && sheet.image === null
    ? sheet.npcPortrait : null;
  async function applyPortrait() {
    if (!unusedPortrait) return;
    setBusy(true);
    const message = await sendIntent({ kind: 'token.update', data: {
      tokenId: sheet.id, npcPortrait: unusedPortrait, expectedNpcPortrait: unusedPortrait,
      image: unusedPortrait, expectedImage: null,
    } });
    setBusy(false);
    setError(message);
  }
  async function remove() {
    if (!await confirmAction({ title: 'Excluir a ficha de ' + sheet.name + ' da campanha?', action: 'Excluir ficha', danger: true })) return;
    const message = await sendIntent({ kind: 'sheet.remove', data: { id: sheet.id } });
    if (message) setError(message); else close();
  }
  return <form ref={form} className="stack sheet-settings" onSubmit={event => { event.preventDefault(); void save(); }}>
    {type === 'npc' && <label>Nome do NPC<input value={name} maxLength={100} onChange={e => { setName(e.target.value); }} /></label>}
    {unusedPortrait && <button type="button" className="secondary" disabled={busy} onClick={() => void applyPortrait()}>
      Usar retrato no token
    </button>}
    <label>Pasta<input list={listId} maxLength={60} placeholder="Digite para criar uma pasta" value={folder} onChange={e => { setFolder(e.target.value); }} /></label>
    <datalist id={listId}>{folders.map(f => <option key={f} value={f} />)}</datalist>
    <label>Dono da ficha<select value={owner} onChange={e => { setOwner(e.target.value); }}>
      {players.map(([id, p]) => <option key={id} value={id}>{p.displayName}{p.role === 'gm' && p.displayName.toLocaleLowerCase('pt-BR') !== 'mestre' ? ' (mestre)' : ''}</option>)}
    </select></label>
    {members.length > 0 && <fieldset><legend>Compartilhar com</legend>
      {members.map(([id, p]) => <label className="sheet-role" key={id}><span>{p.displayName}</span>
        <select value={roles[id] ?? 'none'} onChange={e => { setRoles({ ...roles, [id]: e.target.value }); }}>
          <option value="none">Sem acesso</option><option value="read">Só leitura</option><option value="edit">Usar e editar</option>
        </select>
      </label>)}
    </fieldset>}
    {error && <p role="alert" className="error">{error}</p>}
    <div className="row sheet-actions">
      <button type="submit" disabled={busy || !name.trim()}>Salvar</button>
      <button className="secondary" type="button" onClick={close}>Cancelar</button>
      {(type === 'document' || (type === 'npc' && entry.stored)) &&
        <button type="button" className="secondary danger" disabled={busy} onClick={() => void remove()}>Excluir</button>}
    </div>
  </form>;
}

export function DocumentDetails({ sheet, view, close }: { sheet: CampaignSheet; view: TableView; close: () => void }) {
  const [name, setName] = useState(sheet.name);
  const form = useSheetForm();
  const [notes, setNotes] = useState(sheet.notes);
  const [revision] = useState(sheet.revision);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const editable = view.info.role === 'gm' || canUseSheet(sheet, view.info.playerId);
  async function save() {
    setBusy(true);
    const message = await sendIntent({ kind: 'sheet.update', data: { id: sheet.id, revision, name: name.trim(), notes } });
    setBusy(false);
    if (message) setError(message); else close();
  }
  return <form ref={form} className="stack sheet-settings" onSubmit={e => { e.preventDefault(); void save(); }}>
    {editable && <label>Nome na campanha<input value={name} onChange={e => { setName(e.target.value); }} maxLength={100} /></label>}
    <label>Anotações da campanha<textarea rows={5} readOnly={!editable} value={editable ? notes : sheet.notes}
      maxLength={10000} onChange={e => { setNotes(e.target.value); }} /></label>
    {error && <p className="error" role="alert">{error}</p>}
    <div className="row">
      {editable && <button type="submit" disabled={busy || !name.trim()}>Salvar</button>}
      <button type="button" className="secondary" onClick={close}>Fechar</button>
    </div>
  </form>;
}

export function CampaignPreview({ view, entry, close }: { view: TableView; entry: Extract<DirectoryEntry, { type: 'document' }>; close: () => void }) {
  const refs = useContentRefs(view.state.content, view.info.role === 'gm');
  const scope = { campaignId: view.state.campaign.id, playerId: view.info.playerId };
  const sheet = entry.sheet;
  const data = projectPayload(sheet.source, sheet.image ? 'vtt-asset://' + sheet.image : undefined, refs);
  return createPortal(<TidySettingsScope scope={scope}>
    {data && <TidyItemSheet item={{
      ...data, id: sheet.id, name: sheet.name,
      description: [data.description, sheet.notes && 'Anotações da campanha\n' + sheet.notes].filter(Boolean).join('\n\n'),
    }} canEdit={false} onClose={close} />}
  </TidySettingsScope>, document.body);
}
