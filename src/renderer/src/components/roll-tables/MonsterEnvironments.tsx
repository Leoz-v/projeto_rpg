import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { type Environment, ENVIRONMENTS } from 'rules-engine/schemas';
import type { SessionState } from '../../../../shared/protocol';
import type { MonsterEnvironmentRow } from '../../../../shared/roll-tables';
import { sendIntent } from '../../store/table';
import { Icon } from '../Icon';
import { crLabel } from '../sheet-labels';
import { ENVIRONMENT_LABEL } from './draft';

const PAGE = 40;

/** Onde cada criatura aparece no sorteio (nota 0327): a sugestão do app e o que o mestre mudou na campanha. */
export function MonsterEnvironmentsButton({ state }: { state: SessionState }) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="secondary small" onClick={() => { setOpen(true); }}>Ambientes das criaturas…</button>
    {open && createPortal(<MonsterEnvironmentsDialog state={state} onClose={() => { setOpen(false); }} />, document.body)}
  </>;
}

function MonsterEnvironmentsDialog({ state, onClose }: { state: SessionState; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [rows, setRows] = useState<MonsterEnvironmentRow[] | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Environment | 'none' | 'changed' | ''>('');
  const [shownCount, setShownCount] = useState(PAGE);
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    return () => { element?.close(); };
  }, []);
  useEffect(() => {
    let live = true;
    void window.vtt.monsterEnvironments().then((result) => {
      if (!live) return;
      if (result.ok) setRows(result.value); else setError(result.error.message);
    });
    return () => { live = false; };
  }, []);

  const changed = state.monsterEnvironments ?? {};
  const of = (row: MonsterEnvironmentRow): readonly Environment[] => changed[row.id] ?? row.suggested;
  const wanted = query.trim().toLowerCase();
  const matches = (rows ?? []).filter((row) => row.name.toLowerCase().includes(wanted)
    // A que está aberta fica na lista mesmo se a mudança a tirou do filtro.
    && (row.id === editing || filter === '' || (filter === 'none' ? of(row).length === 0 : filter === 'changed' ? row.id in changed : of(row).includes(filter))));
  const set = async (monsterId: string, environments: Environment[] | null) => {
    setBusy(true);
    setError(await sendIntent({ kind: 'monster_environments.set', data: { monsterId, environments } }).catch(() => 'Não foi possível falar com a mesa.'));
    setBusy(false);
  };

  return <dialog ref={dialog} className="roll-table-editor" aria-labelledby={title} onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <header>
      <h2 id={title}><Icon name="list" /> Ambientes das criaturas</h2>
      <button type="button" className="secondary" onClick={onClose}><Icon name="xmark" /> Fechar</button>
    </header>
    <div className="roll-table-body">
      <p className="hint">Usados no sorteio de encontros. O SRD não diz onde cada criatura vive: estes ambientes são uma sugestão do app, e o que você mudar vale nesta campanha.</p>
      <div className="row">
        <label>Buscar criatura <input type="search" value={query} onChange={(e) => { setQuery(e.target.value); setShownCount(PAGE); setEditing(null); }} /></label>
        <label>Mostrar
          <select value={filter} onChange={(e) => { setFilter(e.target.value as typeof filter); setShownCount(PAGE); setEditing(null); }}>
            <option value="">Todas</option>
            <option value="changed">Mudadas nesta campanha</option>
            <option value="none">Sem ambiente</option>
            {ENVIRONMENTS.map((key) => <option key={key} value={key}>{ENVIRONMENT_LABEL[key]}</option>)}
          </select>
        </label>
      </div>
      {error && <p role="alert" className="error">{error}</p>}
      <p className="hint" role="status">{rows ? `${matches.length} criatura${matches.length === 1 ? '' : 's'}` : error ? '' : 'Carregando…'}</p>
      <ul className="roll-table-rows" aria-label="Criaturas">
        {matches.slice(0, shownCount).map((row) => {
          const list = of(row);
          const open = editing === row.id;
          return <li key={row.id} className="monster-environment">
            <div className="monster-environment-head">
              <span><strong>{row.name}</strong> <span className="hint">ND {crLabel(row.cr)}</span>{row.id in changed && <span className="tag">mudada</span>}</span>
              <span className="hint">{list.map((key) => ENVIRONMENT_LABEL[key]).join(', ') || 'Sem ambiente'}</span>
              <button type="button" className="secondary small" aria-expanded={open} aria-label={`Mudar ambientes de ${row.name}`} onClick={() => { setEditing(open ? null : row.id); }}>{open ? 'Pronto' : 'Mudar'}</button>
            </div>
            {open && <div className="roll-table-environments" role="group" aria-label={`Ambientes de ${row.name}`}>
              {ENVIRONMENTS.map((key) => <label key={key} className="check">
                <input type="checkbox" disabled={busy} checked={list.includes(key)} onChange={(e) => { void set(row.id, ENVIRONMENTS.filter((other) => (other === key ? e.target.checked : list.includes(other)))); }} />
                {ENVIRONMENT_LABEL[key]}
              </label>)}
              {row.id in changed && <button type="button" className="secondary small" disabled={busy} onClick={() => { void set(row.id, null); }}>Voltar à sugestão</button>}
            </div>}
          </li>;
        })}
      </ul>
      {matches.length > shownCount && <button type="button" className="secondary" onClick={() => { setShownCount(shownCount + PAGE); }}>Mostrar mais</button>}
    </div>
  </dialog>;
}
