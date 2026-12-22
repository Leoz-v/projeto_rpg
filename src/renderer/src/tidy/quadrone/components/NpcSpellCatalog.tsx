import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { DocumentSheetDialog } from '../applications/Dialogs';
import { matchesItem } from './TidyItemTable';
import type { MonsterSpellEntry } from '../host-api';
import type { TidyTheme } from '../types';

export interface NpcSpellCatalogEntry {
  id: string; name: string; level: number; castingTime: string; range: string; description: string; presentation?: MonsterSpellEntry['presentation'];
}
export type LoadNpcSpellCatalog = (level: number) => Promise<NpcSpellCatalogEntry[]>;

export function NpcSpellCatalog({ load, initialLevel, theme, onChoose, onClose }: {
  load: LoadNpcSpellCatalog; initialLevel: number; theme: TidyTheme; onChoose?: (entry: NpcSpellCatalogEntry) => string | undefined; onClose: () => void;
}) {
  const [level, setLevel] = useState(initialLevel);
  const [query, setQuery] = useState('');
  const [entries, setEntries] = useState<NpcSpellCatalogEntry[]>();
  const [selected, setSelected] = useState('');
  const [error, setError] = useState<string>();
  useEffect(() => {
    let alive = true;
    void load(level).then(rows => { if (alive) setEntries(rows); }, (cause: unknown) => {
      if (alive) setError(cause instanceof Error ? cause.message : String(cause));
    });
    return () => { alive = false; };
  }, [level, load]);
  const visible = entries?.filter(entry => matchesItem(query, entry.name)) ?? [];
  const entry = visible.find(row => row.id === selected && row.level === level);
  return createPortal(<DocumentSheetDialog title="Compêndio de magias" iconClass="fas fa-book" initialTheme={theme} hideFooter onClose={onClose}>
    <div className="spell-catalog-panel stack">
      <label>Círculo<select value={level} onChange={event => {
        setEntries(undefined); setSelected(''); setError(undefined); setLevel(Number(event.target.value));
      }}>{Array.from({ length: 10 }, (_, n) => <option key={n} value={n}>{n === 0 ? 'Truques' : String(n) + 'º círculo'}</option>)}</select></label>
      <label>Buscar magia<input type="search" value={query} onChange={event => { setQuery(event.target.value); setSelected(''); }} /></label>
      {error && <p role="alert">{error}</p>}
      {!entries && !error && <p role="status">Carregando compêndio…</p>}
      {entries && !visible.length && <p role="status">Nenhuma magia encontrada neste círculo.</p>}
      <ul className="spell-catalog-results unlist" aria-label="Magias do compêndio">
        {visible.map(row => <li key={row.id}><button type="button" className="button button-borderless" aria-pressed={row.id === entry?.id} onClick={() => { setSelected(row.id); setError(undefined); }}>{row.name}</button></li>)}
      </ul>
      {entry && <div className="spell-catalog-description">
        <strong>{entry.name}</strong><p>{entry.castingTime} • {entry.range}</p><p className="spell-text">{entry.description}</p>
      </div>}
      {onChoose && <button type="button" className="button button-primary" disabled={!entry} onClick={() => {
        if (!entry) return;
        const problem = onChoose(entry);
        if (problem) setError(problem); else onClose();
      }}>Adicionar ao bloco</button>}
    </div>
  </DocumentSheetDialog>, document.body);
}