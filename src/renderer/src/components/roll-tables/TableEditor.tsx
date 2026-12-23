import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { convertRandomTable } from 'rules-engine/convert';
import { ENVIRONMENTS, MAX_RANDOM_TABLE_RESULTS, MAX_RANDOM_TABLE_ROWS, type RandomTable } from 'rules-engine/schemas';
import type { TableView } from '../../../../shared/ipc';
import type { RollTableRecord } from '../../../../shared/roll-tables';
import { confirmAction } from '../../store/confirm';
import { sendIntent } from '../../store/table';
import { useContentRefs } from '../content/ContentWorkspace';
import { Icon } from '../Icon';
import { checkDraft, type DraftRow, draftRow, type DraftTable, ENVIRONMENT_LABEL, sameDraft, toDraft, withCited } from './draft';
import { CREATURE_LIST, ITEM_LIST, nameKey, ResultFields, type TableLookups } from './ResultFields';

const EMPTY: DraftTable = { name: '', dice: '1d6', rows: [], environments: [], minLevel: '', maxLevel: '' };

/** A janela de edição de uma tabela aleatória (nota 0324). `initial` é o modelo de uma tabela nova. */
export function TableEditor({ view, record, initial, onClose }: { view: TableView; record: RollTableRecord | undefined; initial: RandomTable | undefined; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const title = useId();
  const [start] = useState<DraftTable>(() => (record ? toDraft(record.table) : initial ? toDraft(initial) : { ...EMPTY, rows: [draftRow('1', '1')] }));
  const [draft, setDraft] = useState(start);
  const [pasting, setPasting] = useState(!record && !initial);
  const [pasted, setPasted] = useState('');
  const [notes, setNotes] = useState<string[]>([]);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const refs = useContentRefs(view.state.content, true, (view.state.compendiumPackages ?? []).map((pkg) => pkg.revision).join(','));
  const saved = view.state.rollTables;
  const lookups = useMemo((): TableLookups => ({
    creatures: new Map(refs.creatures.map((each) => [nameKey(each.name), each])),
    items: new Map(refs.items.map((each) => [nameKey(each.name), each])),
    tables: Object.values(saved ?? {}).sort((a, b) => a.table.name.localeCompare(b.table.name, 'pt-BR')),
  }), [refs.creatures, refs.items, saved]);
  const check = useMemo(() => checkDraft(draft), [draft]);
  const errors = tried ? check.errors : new Map<number, string>();

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    return () => { element?.close(); };
  }, []);

  const change = (part: Partial<DraftTable>) => { setDraft((current) => ({ ...current, ...part })); };
  const changeRow = (key: number, part: Partial<DraftRow>) => { setDraft((current) => ({ ...current, rows: current.rows.map((row) => (row.key === key ? { ...row, ...part } : row)) })); };
  const addRow = () => {
    const last = Number(draft.rows.at(-1)?.max ?? 0);
    const next = Number.isFinite(last) ? String(last + 1) : '';
    change({ rows: [...draft.rows, draftRow(next, next)] });
  };
  const leave = () => {
    if (sameDraft(draft, start)) { onClose(); return; }
    void confirmAction({ title: 'Descartar as mudanças da tabela?', detail: 'O que não foi salvo se perde.', action: 'Descartar', danger: true }).then((ok) => { if (ok) onClose(); });
  };
  const convert = async () => {
    const { table, problems } = convertRandomTable(pasted, { creatures: refs.creatures, items: refs.items, tables: lookups.tables.map((each) => ({ id: each.id, name: each.table.name })) });
    if (!table) { setNotes(problems); return; }
    const filled = draft.rows.some((row) => row.results.some((result) => result.kind !== 'text' || result.text.trim()));
    if (filled && !await confirmAction({ title: 'Trocar as linhas pelas do texto colado?', action: 'Trocar', danger: true })) return;
    const next = toDraft(table);
    setDraft((current) => ({ ...current, dice: next.dice, rows: next.rows, name: current.name.trim() || next.name }));
    setNotes([`${table.rows.length === 1 ? '1 linha convertida' : `${table.rows.length} linhas convertidas`}. Confira antes de salvar.`, ...problems]);
    setPasting(false);
    setPasted('');
  };
  const run = async (work: () => Promise<string | null>, done?: () => void) => {
    setBusy(true);
    setError(null);
    const problem = await work().catch(() => 'Não foi possível falar com a mesa.');
    setBusy(false);
    if (problem === null) done?.(); else setError(problem);
  };
  const save = () => {
    setTried(true);
    const { table } = check;
    if (!table) {
      const first = [...check.errors.keys()].sort((a, b) => a - b)[0] ?? -1;
      requestAnimationFrame(() => { body.current?.querySelector<HTMLElement>(first < 0 ? '[data-head] input' : `[data-row="${first}"] input`)?.focus(); });
      return;
    }
    void run(() => sendIntent(record ? { kind: 'roll_table.update', data: { id: record.id, expectedRevision: record.revision, table } } : { kind: 'roll_table.create', data: { table } }), onClose);
  };
  const remove = async () => {
    if (!record || !await confirmAction({ title: `Excluir a tabela ${record.table.name}?`, action: 'Excluir', danger: true })) return;
    await run(() => sendIntent({ kind: 'roll_table.remove', data: { id: record.id, expectedRevision: record.revision } }), onClose);
  };
  const exportOne = () => run(async () => {
    const result = await window.vtt.exportRollTables(record ? withCited(record.id, saved ?? {}) : []);
    return result.ok ? null : result.error.message;
  });

  return <dialog ref={dialog} className="roll-table-editor" aria-labelledby={title} onCancel={(event) => { event.preventDefault(); leave(); }}>
    <header>
      <h2 id={title}><Icon name="list" /> {record ? 'Editar tabela' : 'Nova tabela'}</h2>
      <button type="button" className="secondary" onClick={leave}><Icon name="xmark" /> Fechar</button>
    </header>
    <div className="roll-table-body" ref={body}>
      <div className="row" data-head>
        <label>Nome da tabela <input type="text" value={draft.name} maxLength={100} onChange={(e) => { change({ name: e.target.value }); }} /></label>
        <label className="roll-table-dice">Dado <input type="text" value={draft.dice} maxLength={40} placeholder="1d100" onChange={(e) => { change({ dice: e.target.value }); }} /></label>
        <button type="button" className="secondary" aria-expanded={pasting} onClick={() => { setPasting(!pasting); }}>Colar tabela</button>
      </div>
      {errors.has(-1) && <p role="alert" className="error">{errors.get(-1)}</p>}
      <details className="roll-table-tags" open={start.environments.length > 0 || start.minLevel !== ''}>
        <summary>Ambiente e níveis (opcional)</summary>
        <p className="hint">Servem para filtrar a lista de tabelas.</p>
        <div className="roll-table-environments" role="group" aria-label="Ambientes">
          {ENVIRONMENTS.map((each) => <label key={each} className="check">
            <input type="checkbox" checked={draft.environments.includes(each)} onChange={(e) => { change({ environments: ENVIRONMENTS.filter((other) => (other === each ? e.target.checked : draft.environments.includes(other))) }); }} />
            {ENVIRONMENT_LABEL[each]}
          </label>)}
        </div>
        <div className="row roll-table-levels">
          <label>Do nível <input type="number" min={1} max={20} value={draft.minLevel} onChange={(e) => { change({ minLevel: e.target.value }); }} /></label>
          <label>até o nível <input type="number" min={1} max={20} value={draft.maxLevel} onChange={(e) => { change({ maxLevel: e.target.value }); }} /></label>
        </div>
      </details>
      {pasting && <div className="stack roll-table-paste">
        <label>Texto da tabela
          <textarea rows={6} value={pasted} maxLength={100_000} placeholder={'d100 Encontro\n01–10 2d4 wolves\n11–15 1 ogre e 3d6 PO'} onChange={(e) => { setPasted(e.target.value); }} />
        </label>
        <p className="hint">Uma linha por resultado. Quantidades, moedas e nomes do compêndio são reconhecidos; o resto fica como texto.</p>
        <button type="button" disabled={!pasted.trim()} onClick={() => { void convert(); }}>Converter</button>
      </div>}
      {notes.length > 0 && <ul role="status" className="hint roll-table-notes">{notes.map((note, i) => <li key={i}>{note}</li>)}</ul>}
      <datalist id={CREATURE_LIST}>{refs.creatures.map((each) => <option key={each.id} value={each.name} />)}</datalist>
      <datalist id={ITEM_LIST}>{refs.items.map((each) => <option key={each.id} value={each.name} />)}</datalist>
      <ol className="roll-table-rows" aria-label="Linhas da tabela">
        {draft.rows.map((row, index) => {
          const label = `Linha ${index + 1}`;
          const problem = errors.get(index);
          return <li key={row.key} data-row={index} className={problem ? 'invalid' : undefined}>
            <div className="roll-table-range">
              <input inputMode="numeric" value={row.min} maxLength={6} aria-label={`${label}: de`} aria-invalid={problem !== undefined} onChange={(e) => {
                // Uma faixa de um número só: o fim acompanha o começo.
                changeRow(row.key, { min: e.target.value, ...(row.max === row.min ? { max: e.target.value } : {}) });
              }} />
              <span aria-hidden="true">–</span>
              <input inputMode="numeric" value={row.max} maxLength={6} aria-label={`${label}: até`} aria-invalid={problem !== undefined} onChange={(e) => { changeRow(row.key, { max: e.target.value }); }} />
            </div>
            <div className="roll-table-results">
              {row.results.map((result, i) => <ResultFields key={i} value={result} label={`${label}, resultado ${i + 1}`} lookups={lookups}
                onChange={(next) => { changeRow(row.key, { results: row.results.map((each, j) => (j === i ? next : each)) }); }}
                onRemove={row.results.length > 1 ? () => { changeRow(row.key, { results: row.results.filter((_, j) => j !== i) }); } : undefined} />)}
              {problem && <p role="alert" className="error">{problem}</p>}
            </div>
            <div className="roll-table-row-actions">
              <button type="button" className="secondary small" disabled={row.results.length >= MAX_RANDOM_TABLE_RESULTS} aria-label={`${label}: somar resultado`} title="Somar um resultado a esta linha"
                onClick={() => { changeRow(row.key, { results: [...row.results, { kind: 'text', text: '' }] }); }}><Icon name="plus" /></button>
              <button type="button" className="secondary small" aria-label={`Excluir linha ${index + 1}`} title="Excluir linha"
                onClick={() => { change({ rows: draft.rows.filter((each) => each.key !== row.key) }); }}><Icon name="trash-can" /></button>
            </div>
          </li>;
        })}
      </ol>
      <button type="button" className="secondary" disabled={draft.rows.length >= MAX_RANDOM_TABLE_ROWS} onClick={addRow}><Icon name="plus" /> Linha</button>
    </div>
    <footer>
      <div className="roll-table-status">
        {check.warnings.map((warning) => <p key={warning} className="hint">{warning}</p>)}
        {error && <p role="alert" className="error">{error}</p>}
      </div>
      {record && <button type="button" className="secondary danger" disabled={busy} onClick={() => { void remove(); }}>Excluir</button>}
      {record && <button type="button" className="secondary" disabled={busy || !sameDraft(draft, start)} onClick={() => { void exportOne(); }}>Exportar</button>}
      <button type="button" disabled={busy || (record !== undefined && sameDraft(draft, start))} onClick={save}>{busy ? 'Salvando…' : 'Salvar'}</button>
    </footer>
  </dialog>;
}
