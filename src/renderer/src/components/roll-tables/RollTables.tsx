import { useState } from 'react';
import { createPortal } from 'react-dom';
import { type Environment, ENVIRONMENTS, type RandomTable } from 'rules-engine/schemas';
import type { TableView } from '../../../../shared/ipc';
import type { RollTableFile } from '../../../../shared/roll-tables';
import { sendIntent } from '../../store/table';
import { Icon } from '../Icon';
import { STARTER_TABLES } from '../../../../shared/roll-table-starters';
import { ENVIRONMENT_LABEL, tableMatches } from './draft';
import { TableEditor } from './TableEditor';

type Open = { id: string } | { initial?: RandomTable };

/** Tabelas aleatórias no painel do mestre (nota 0324): rolar, criar, editar e trocar por arquivo. */
export function RollTables({ view }: { view: TableView }) {
  const [open, setOpen] = useState<Open | null>(null);
  const [secret, setSecret] = useState(true);
  const [query, setQuery] = useState('');
  const [environment, setEnvironment] = useState<Environment | ''>('');
  const [level, setLevel] = useState('');
  const [file, setFile] = useState<RollTableFile | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  const tables = Object.values(view.state.rollTables ?? {}).sort((a, b) => a.table.name.localeCompare(b.table.name, 'pt-BR'));
  const used = ENVIRONMENTS.filter((each) => tables.some(({ table }) => table.environments?.includes(each)));
  const leveled = tables.some(({ table }) => table.levels);
  // Um filtro que sumiu da tela não pode continuar escondendo tabelas.
  const shown = tables.filter(({ table }) => tableMatches(table, tables.length > 8 ? query : '', environment !== '' && used.includes(environment) ? environment : '', leveled && /^\d+$/.test(level) ? Number(level) : undefined));
  const editing = open && 'id' in open ? view.state.rollTables?.[open.id] : undefined;

  /** `work` devolve a mensagem de sucesso, ou `null` para não dizer nada; uma falha é lançada. */
  const run = async (work: () => Promise<string | null>) => {
    setBusy(true);
    setMessage(null);
    try {
      const text = await work();
      if (text !== null) setMessage({ error: false, text });
    } catch (error) {
      setMessage({ error: true, text: error instanceof Error ? error.message : 'Não foi possível falar com a mesa.' });
    } finally { setBusy(false); }
  };
  const send = async (...args: Parameters<typeof sendIntent>) => {
    const problem = await sendIntent(...args);
    if (problem !== null) throw new Error(problem);
  };
  const plural = (n: number, done: string) => (n === 1 ? `1 tabela ${done}.` : `${n} tabelas ${done}s.`);
  const exportAll = () => run(async () => {
    const result = await window.vtt.exportRollTables(tables.map((each) => each.id));
    if (!result.ok) throw new Error(result.error.message);
    return result.value === null ? null : plural(result.value, 'exportada');
  });
  const pick = () => run(async () => {
    const result = await window.vtt.importRollTables();
    if (!result.ok) throw new Error(result.error.message);
    if (result.value) setFile(result.value);
    return null;
  });
  const importFile = (chosen: RollTableFile) => run(async () => {
    await send({ kind: 'roll_table.import', data: { tables: chosen.tables } });
    setFile(null);
    return plural(chosen.tables.length, 'importada');
  });

  return <div className="stack">
    {tables.length === 0 && <p className="hint">Role encontros, tesouros e o que mais quiser sortear. Comece de uma tabela pronta, cole a de um livro seu ou crie do zero.</p>}
    {tables.length > 8 && <label>Buscar tabela <input type="search" value={query} onChange={(e) => { setQuery(e.target.value); }} /></label>}
    {(used.length > 0 || leveled) && <div className="row">
      {used.length > 0 && <label>Ambiente
        <select value={environment} onChange={(e) => { setEnvironment(e.target.value as Environment | ''); }}>
          <option value="">Todos</option>
          {used.map((each) => <option key={each} value={each}>{ENVIRONMENT_LABEL[each]}</option>)}
        </select>
      </label>}
      {leveled && <label>Nível <input type="number" min={1} max={20} value={level} placeholder="Todos" onChange={(e) => { setLevel(e.target.value); }} /></label>}
    </div>}
    {tables.length > 0 && <>
      <label className="check"><input type="checkbox" checked={secret} onChange={(e) => { setSecret(e.target.checked); }} /> Rolar em segredo</label>
      <ul className="items" aria-label="Tabelas da campanha">
        {shown.map(({ id, table }) => <li key={id}>
          <span className="roll-table-title">{table.name} <span className="hint">{[table.dice, table.levels && (table.levels.min === table.levels.max ? `nível ${table.levels.min}` : `níveis ${table.levels.min}–${table.levels.max}`)].filter(Boolean).join(' · ')}</span></span>
          <span className="item-actions">
            <button type="button" className="small" disabled={busy} aria-label={`Rolar ${table.name}`} onClick={() => { void run(async () => { await send({ kind: 'roll_table.roll', data: { id, visibility: secret ? 'gm' : 'public' } }); return null; }); }}>
              <Icon name="dice-d20" /> Rolar
            </button>
            <button type="button" className="secondary small" aria-label={`Editar ${table.name}`} onClick={() => { setOpen({ id }); }}>Editar</button>
          </span>
        </li>)}
      </ul>
      {shown.length === 0 && <p className="hint">Nenhuma tabela com esse filtro.</p>}
    </>}
    <button type="button" onClick={() => { setOpen({}); }}><Icon name="plus" /> Nova tabela</button>
    <label>Começar de uma tabela pronta
      <select value="" onChange={(e) => { const initial = STARTER_TABLES.find((each) => each.name === e.target.value); if (initial) setOpen({ initial }); }}>
        <option value="">Escolha…</option>
        {STARTER_TABLES.map((each) => <option key={each.name} value={each.name}>{each.name}</option>)}
      </select>
    </label>
    {file ? <div className="stack" role="group" aria-label="Importar tabelas">
      <p><strong>{file.fileName}</strong>: {file.tables.map((each) => each.table.name).join(', ')}</p>
      {file.problems.length > 0 && <ul className="content-transfer-problems">{file.problems.map((problem, i) => <li key={i}>{problem}</li>)}</ul>}
      <div className="row content-transfer-actions">
        <button type="button" disabled={busy} onClick={() => { void importFile(file); }}>{file.tables.length === 1 ? 'Importar 1 tabela' : `Importar ${file.tables.length} tabelas`}</button>
        <button type="button" className="secondary" disabled={busy} onClick={() => { setFile(null); }}>Cancelar</button>
      </div>
    </div> : <div className="row content-transfer-actions">
      <button type="button" className="secondary small" disabled={busy} onClick={() => { void pick(); }}>Importar arquivo…</button>
      {tables.length > 0 && <button type="button" className="secondary small" disabled={busy} onClick={() => { void exportAll(); }}>Exportar todas</button>}
    </div>}
    {message && <p role={message.error ? 'alert' : 'status'} className={message.error ? 'error' : 'hint'}>{message.text}</p>}
    {/* Fora do painel, cujos estilos são para uma coluna estreita. */}
    {open && (!('id' in open) || editing) && createPortal(
      <TableEditor key={editing?.id ?? 'new'} view={view} record={editing} initial={'initial' in open ? open.initial : undefined} onClose={() => { setOpen(null); }} />, document.body)}
  </div>;
}
