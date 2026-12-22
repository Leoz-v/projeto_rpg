import { confirmAction } from '../../store/confirm';
import { useMemo, useState } from 'react';
import type { TableView } from '../../../../shared/ipc';
import type { HomebrewImport } from '../../../../shared/homebrew-file';
import { CONTENT_KIND_LABEL, CONTENT_KINDS, type ContentKind, type ContentRecord, type Intent } from '../../../../shared/protocol';
import { SidebarSection } from '../SidebarSection';
import { CONTENT_EDITORS } from './content-kinds';
import { defaultChoice, type ImportChoice, importIntent, type ImportRow, importRows } from './homebrew-transfer';

/**
 * Exportar e importar o homebrew da campanha em arquivo (nota 0247). O arquivo
 * é lido e validado pelo processo main; cada entrada entra pelas intenções de
 * conteúdo de sempre, como rascunho, e o Host confere tudo de novo.
 */

const PLURAL: Record<ContentKind, string> = {
  ...Object.fromEntries(CONTENT_EDITORS.map(editor => [editor.kind, editor.plural])) as Record<ContentKind, string>,
  item: 'Itens',
};

const CHOICE_LABEL: Record<ImportChoice, string> = {
  create: 'Importar como rascunho',
  replace: 'Substituir a da campanha',
  skip: 'Pular',
};

async function send(intent: Intent): Promise<string | null> {
  try {
    const result = await window.vtt.sendIntent(intent);
    if (!result.ok) return result.error.message;
    if (result.value.status === 'rejected') return result.value.message;
    return result.value.status === 'applied' ? null : 'Aguardando confirmação do Host.';
  } catch (error) {
    return error instanceof Error ? error.message : 'Falha ao enviar a alteração.';
  }
}

export function HomebrewTransfer({ view }: { view: TableView }) {
  return <SidebarSection id="homebrew-transfer" title="Exportar e importar" className="panel content-kind">
    <p className="hint">Leve o homebrew desta campanha para outra mesa num arquivo. O que entra vira rascunho, para revisar antes de publicar.</p>
    <ExportForm records={Object.values(view.state.content ?? {})} />
    <ImportForm view={view} />
  </SidebarSection>;
}

function ExportForm({ records }: { records: ContentRecord[] }) {
  // `null`: tudo marcado, inclusive o que for criado depois de abrir a seção.
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  const groups = useMemo(() => CONTENT_KINDS
    .map(kind => ({ kind, records: records.filter(record => record.kind === kind).sort((a, b) => a.definition.name.localeCompare(b.definition.name, 'pt-BR')) }))
    .filter(group => group.records.length > 0), [records]);
  const isPicked = (id: string) => picked === null || picked.has(id);
  const chosen = records.filter(record => isPicked(record.id));

  function toggle(ids: string[], on: boolean) {
    const next = new Set(picked ?? records.map(record => record.id));
    for (const id of ids) { if (on) next.add(id); else next.delete(id); }
    setPicked(next);
  }

  async function exportFile() {
    if (busy || chosen.length === 0) return;
    setBusy(true); setMessage(null);
    try {
      const result = await window.vtt.exportHomebrew(chosen.map(record => record.id));
      if (!result.ok) setMessage({ error: true, text: result.error.message });
      else if (result.value !== null) setMessage({ error: false, text: result.value === 1 ? '1 entrada exportada.' : `${result.value} entradas exportadas.` });
    } finally { setBusy(false); }
  }

  if (records.length === 0) return <div className="stack">
    <h3 className="content-heading">Exportar</h3>
    <p className="hint">Nada para exportar ainda.</p>
  </div>;
  return <form className="stack" aria-labelledby="homebrew-export-title" onSubmit={e => { e.preventDefault(); void exportFile(); }}>
    <h3 id="homebrew-export-title" className="content-heading">Exportar</h3>
    <div className="row content-transfer-actions">
      <button type="button" className="secondary small" onClick={() => { setPicked(null); }}>Marcar tudo</button>
      <button type="button" className="secondary small" onClick={() => { setPicked(new Set()); }}>Desmarcar tudo</button>
    </div>
    <div className="content-transfer-list">
      {groups.map(group => {
        const ids = group.records.map(record => record.id);
        const all = ids.every(isPicked);
        return <fieldset key={group.kind} className="content-transfer-group">
          <legend>
            <label className="row content-transfer-check">
              <input type="checkbox" checked={all} onChange={e => { toggle(ids, e.target.checked); }} />
              {PLURAL[group.kind]} ({group.records.length})
            </label>
          </legend>
          {group.records.map(record => <label key={record.id} className="row content-transfer-check">
            <input type="checkbox" checked={isPicked(record.id)} onChange={e => { toggle([record.id], e.target.checked); }} />
            <span className="content-name">{record.definition.name}</span>
            {record.status === 'draft' && <span className="hint">rascunho</span>}
          </label>)}
        </fieldset>;
      })}
    </div>
    {message && <p role={message.error ? 'alert' : 'status'} className={message.error ? 'error' : 'hint'}>{message.text}</p>}
    <button type="submit" disabled={busy || chosen.length === 0}>
      {busy ? 'Exportando…' : chosen.length === 1 ? 'Exportar 1 entrada' : `Exportar ${chosen.length} entradas`}
    </button>
  </form>;
}

interface ImportOutcome { done: number; failures: { label: string; problem: string }[] }

function ImportForm({ view }: { view: TableView }) {
  const [file, setFile] = useState<HomebrewImport | null>(null);
  const [choices, setChoices] = useState<Record<string, ImportChoice>>({});
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [outcome, setOutcome] = useState<ImportOutcome | null>(null);
  const rows = useMemo(() => file ? importRows(file.entries, view.state.content) : [], [file, view.state.content]);
  const choiceOf = (row: ImportRow): ImportChoice => {
    const choice = choices[row.key];
    return choice !== undefined && row.choices.includes(choice) ? choice : defaultChoice(row);
  };
  const planned = rows.filter(row => choiceOf(row) !== 'skip');

  async function pick() {
    if (busy) return;
    setBusy(true); setError(''); setOutcome(null);
    try {
      const result = await window.vtt.importHomebrew();
      if (!result.ok) { setError(result.error.message); return; }
      if (result.value === null) return;
      setFile(result.value); setChoices({});
    } finally { setBusy(false); }
  }

  async function run() {
    if (busy || planned.length === 0) return;
    const replaced = planned.filter(row => choiceOf(row) === 'replace' && row.existing?.status === 'published');
    if (replaced.length > 0 && !(await confirmAction({ title: `Substituir ${replaced.length === 1 ? '1 entrada publicada' : `${replaced.length} entradas publicadas`}?`, detail: 'Todos na mesa recebem a versão do arquivo, e as fichas que usam essas entradas são recalculadas.', action: 'Substituir', danger: true }))) return;
    setBusy(true); setError('');
    const failures: ImportOutcome['failures'] = [];
    let done = 0;
    try {
      for (const [index, row] of planned.entries()) {
        setProgress(`Importando ${index + 1} de ${planned.length}…`);
        const intent = importIntent(row, choiceOf(row));
        if (!intent) continue;
        const problem = await send(intent);
        if (problem) failures.push({ label: rowLabel(row), problem }); else done += 1;
      }
    } finally {
      setBusy(false); setProgress('');
      setOutcome({ done, failures });
      setFile(null); setChoices({});
    }
  }

  return <div className="stack">
    <h3 className="content-heading">Importar</h3>
    {error && <p role="alert" className="error">{error}</p>}
    {outcome && <div role="status" className="stack">
      <p>{outcome.done === 1 ? '1 entrada importada.' : `${outcome.done} entradas importadas.`}{outcome.failures.length > 0 ? ` ${outcome.failures.length} não entraram:` : ''}</p>
      {outcome.failures.length > 0 && <ul className="content-transfer-problems">
        {outcome.failures.map((failure, i) => <li key={i}><strong>{failure.label}</strong>: {failure.problem}</li>)}
      </ul>}
    </div>}
    {!file && <button type="button" className="secondary" disabled={busy} onClick={() => { void pick(); }}>{busy ? 'Abrindo…' : 'Escolher arquivo…'}</button>}
    {file && <form className="stack" aria-labelledby="homebrew-import-title" onSubmit={e => { e.preventDefault(); void run(); }}>
      <p id="homebrew-import-title"><strong>{file.fileName}</strong> · {file.entries.length === 1 ? '1 entrada válida' : `${file.entries.length} entradas válidas`}</p>
      {rows.length > 0 && <ul className="content-transfer-list content-transfer-rows">
        {rows.map(row => {
          const id = `homebrew-import-${row.key}`;
          return <li key={row.key} className="stack content-transfer-row">
            <label htmlFor={id} className="row">
              <span className="content-name">{rowLabel(row)}</span>
              <span className="hint">{rowState(row)}</span>
            </label>
            <select id={id} value={choiceOf(row)} disabled={busy || row.choices.length < 2}
              onChange={e => { setChoices(current => ({ ...current, [row.key]: e.target.value as ImportChoice })); }}>
              {row.choices.map(choice => <option key={choice} value={choice}>{CHOICE_LABEL[choice]}</option>)}
            </select>
          </li>;
        })}
      </ul>}
      {file.invalid.length > 0 && <div className="content-error-summary" role="status">
        <p><strong>{file.invalid.length === 1 ? '1 entrada do arquivo é inválida e fica de fora' : `${file.invalid.length} entradas do arquivo são inválidas e ficam de fora`}</strong></p>
        <ul className="content-transfer-problems">{file.invalid.map(entry => <li key={entry.index}><strong>{entry.label}</strong>: {entry.problem}</li>)}</ul>
      </div>}
      {progress && <p role="status" className="hint">{progress}</p>}
      <div className="row content-transfer-actions">
        <button type="submit" disabled={busy || planned.length === 0}>
          {planned.length === 1 ? 'Importar 1 entrada' : `Importar ${planned.length} entradas`}
        </button>
        <button type="button" className="secondary" disabled={busy} onClick={() => { setFile(null); setChoices({}); }}>Cancelar</button>
      </div>
    </form>}
  </div>;
}

const rowLabel = (row: ImportRow): string => `${CONTENT_KIND_LABEL[row.payload.kind]}: ${row.payload.definition.name}`;

function rowState(row: ImportRow): string {
  if (!row.existing) return 'Nova';
  const where = row.existing.status === 'published' ? 'publicada' : 'rascunho';
  if (row.same) return `Igual à da campanha (${where})`;
  return `Já existe na campanha (${where})`;
}
