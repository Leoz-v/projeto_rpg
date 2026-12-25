import { useId, useRef, useState } from 'react';
import type { InventoryEntry, ItemAppearance, ItemIdentification } from 'rules-engine';
import type { InventoryIdentificationHolder } from '../../../shared/protocol';
import { sendIntent } from '../store/table';
import { SheetProseEditor } from '../tidy/quadrone/components/SheetProseEditor';
import { SheetProse } from '../tidy/quadrone/components/SheetProse';
import { useInventoryLabels } from './inventory-labels';

/** Estado narrativo editável exclusivamente pelo mestre, com conflito explícito. */
function IdentificationForm({ entry, holder, disabled = false }: { entry: InventoryEntry; holder: InventoryIdentificationHolder; disabled?: boolean }) {
  const descriptionId = useId();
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
        <div className="stack"><label htmlFor={descriptionId}>Descrição não identificada</label><SheetProseEditor id={descriptionId}
          maxLength={4000} rows={4} value={value.description} disabled={busy || conflict || disabled} onValueChange={description => { stage({ description }); }}/></div>
        <div className="row"><button type="submit" className="button button-primary" disabled={!draft || !value.name.trim()}>Salvar identificação</button>
        <button type="button" className="button button-secondary" disabled={!draft} onClick={() => { setDraft(null); }}>Descartar</button></div>
      </fieldset>
    </form>
    {conflict && <p role="alert">Identificação alterada por outra ação. <button type="button" onClick={() => { setDraft(null); }}>Carregar versão atual</button></p>}
    {error && <p role="alert" className="error">{error}</p>}
  </section>;
}

/** Same revision-safe editor in all native inventory holders. */
export function IdentificationControls(props: { entry: InventoryEntry; holder: InventoryIdentificationHolder; disabled?: boolean }) {
  return <><IdentificationForm {...props}/><CopyAppearanceControls {...props}/></>;
}

// O chamador mostra este editor apenas ao mestre ou ao dono do personagem;
// a autorização efetiva permanece no Host. Nunca monta rascunho ou imagem
// de uma cópia não identificada, inclusive após a identificação mudar.
export function CopyAppearanceControls(props: { entry: InventoryEntry; holder: InventoryIdentificationHolder; disabled?: boolean }) {
  if (props.entry.identification?.identified === false) return null;
  return <CopyAppearanceForm key={JSON.stringify([props.holder.kind, props.holder.id, props.entry.instanceId])} {...props}/>;
}

function CopyAppearanceForm({ entry, holder, disabled = false }: { entry: InventoryEntry; holder: InventoryIdentificationHolder; disabled?: boolean }) {
  const descriptionId = useId();
  const saved = entry.appearance ?? null;
  const [draft, setDraft] = useState<{ expected: ItemAppearance | null; value: ItemAppearance; holder: InventoryIdentificationHolder } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);
  const value = draft?.value ?? saved ?? {};
  const conflict = draft !== null && (JSON.stringify(draft.expected) !== JSON.stringify(saved) || JSON.stringify(draft.holder) !== JSON.stringify(holder));
  const stage = (change: Partial<ItemAppearance>) => {
    setDraft(previous => ({ expected: previous ? previous.expected : saved, holder: previous?.holder ?? holder, value: { ...(previous?.value ?? value), ...change } }));
  };
  async function chooseArt() {
    if (pending.current || disabled || conflict) return;
    pending.current = true; setBusy(true); setError(null);
    try {
      const result = await window.vtt.importAsset();
      if (!result.ok) setError(result.error.message);
      else if (result.value && result.value.mime.startsWith('image/')) stage({ artwork: result.value.sha256 });
      else if (result.value) setError('Escolha um arquivo de imagem.');
    } catch (cause) { setError(String(cause)); }
    finally { pending.current = false; setBusy(false); }
  }
  async function save() {
    if (!draft || conflict || disabled || pending.current) return;
    const appearance = { ...(value.name?.trim() ? { name: value.name.trim() } : {}), ...(value.description ? { description: value.description } : {}), ...(value.artwork ? { artwork: value.artwork } : {}) };
    pending.current = true; setBusy(true); setError(null);
    try {
      const problem = await sendIntent({ kind: 'inventory.appearance', data: { holder: draft.holder, instanceId: entry.instanceId, expectedAppearance: draft.expected, appearance: Object.keys(appearance).length ? appearance : null } });
      setError(problem); if (!problem) setDraft(null);
    } catch (cause) { setError(String(cause)); }
    finally { pending.current = false; setBusy(false); }
  }
  return <details className="stack tidy-copy-appearance"><summary>Aparência da cópia</summary>
    <p className="hint">Personalize esta cópia identificada, sem alterar o catálogo. Campos vazios herdam a definição.</p>
    <form className="stack" onSubmit={event => { event.preventDefault(); void save(); }}>
      <fieldset className="stack" disabled={busy || conflict || disabled}>
        <div className="row">
          {value.artwork && <img alt="Arte da cópia" src={`vtt-asset://${value.artwork}`} style={{ width: 72, height: 72, objectFit: 'contain' }}/>}
          <button type="button" className="button button-secondary" onClick={() => { void chooseArt(); }}>Escolher arte da cópia</button>
          {value.artwork && <button type="button" className="button button-secondary" onClick={() => { stage({ artwork: undefined }); }}>Herdar arte</button>}
        </div>
        <label>Nome da cópia<input value={value.name ?? ''} maxLength={100} onChange={event => { stage({ name: event.target.value }); }} placeholder="Nome do compêndio"/></label>
        <div className="stack"><label htmlFor={descriptionId}>Descrição da cópia</label><SheetProseEditor id={descriptionId} value={value.description ?? ''} showPreviewToggle={false} disabled={busy || conflict || disabled} maxLength={4000} rows={5} onValueChange={description => { stage({ description }); }} placeholder="Descrição do compêndio"/></div>
        <span className="hint">Use **negrito**, *itálico*, # títulos e linhas com - para listas.</span>
        {value.description && <details><summary>Prévia da descrição</summary><SheetProse value={value.description}/></details>}
        <div className="row"><button type="submit" className="button button-primary" disabled={!draft}>Salvar aparência</button><button type="button" className="button button-secondary" disabled={!draft} onClick={() => { setDraft(null); }}>Descartar</button>
          {saved && <button type="button" className="button button-secondary" onClick={() => { setDraft({ expected: saved, holder, value: {} }); }}>Restaurar definição</button>}</div>
      </fieldset>
    </form>
    {conflict && <p role="alert">A aparência mudou. <button type="button" onClick={() => { setDraft(null); }}>Carregar versão atual</button></p>}
    {error && <p role="alert" className="error">{error}</p>}
  </details>;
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
