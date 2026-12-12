import { useEffect, useState } from 'react';
import { COMPENDIUM_QUERY_LIMIT, COMPENDIUM_PAGE_SIZE, type CompendiumPage, type CompendiumQuery } from '../../../shared/compendium-browser';
import type { TableView } from '../../../shared/ipc';
import { HomebrewItemCatalog } from './HomebrewItemCatalog';
import { Icon } from './Icon';

const CATEGORY_OPTIONS = [
  ['all', 'Todas as categorias'],
  ['items', 'Itens e equipamentos'],
  ['spells', 'Magias'],
  ['creatures', 'Criaturas'],
  ['character', 'Opções de personagem'],
  ['rules', 'Armadilhas, perigos e aflições'],
] as const satisfies readonly (readonly [CompendiumQuery['category'], string])[];

const SOURCE_OPTIONS = [
  ['all', 'Todas as fontes'],
  ['srd', 'SRD 5.2.1'],
  ['campaign', 'Campanha'],
] as const satisfies readonly (readonly [CompendiumQuery['source'], string])[];

type Result = { key: string; data: CompendiumPage } | { key: string; error: string };

function Library({ active, revision }: { active: boolean; revision: string }) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<CompendiumQuery['category']>('all');
  const [source, setSource] = useState<CompendiumQuery['source']>('all');
  const [page, setPage] = useState(0);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<Result>();
  const key = JSON.stringify([query, category, source, page, revision, retry]);

  useEffect(() => {
    if (!active) return;
    let live = true;
    const timer = setTimeout(() => {
      void window.vtt.browseCompendium({ query, category, source, page }).then(response => {
        if (!live) return;
        setResult(response.ok ? { key, data: response.value } : { key, error: response.error.message });
      }).catch((cause: unknown) => {
        if (live) setResult({ key, error: cause instanceof Error ? cause.message : 'Não foi possível abrir o compêndio.' });
      });
    }, query ? 120 : 0);
    return () => { live = false; clearTimeout(timer); };
  }, [active, category, key, page, query, source]);

  const current = result?.key === key ? result : undefined;
  const data = current && 'data' in current ? current.data : undefined;
  const error = current && 'error' in current ? current.error : undefined;
  const totalPages = Math.ceil((data?.total ?? 0) / COMPENDIUM_PAGE_SIZE);

  return (
    <section className="compendium-library stack" aria-label="Biblioteca do compêndio">
      <p className="hint">Consulte as regras do SRD e os itens publicados nesta campanha.</p>
      <div className="compendium-filters">
        <label className="compendium-search">Buscar no compêndio
          <input type="search" maxLength={COMPENDIUM_QUERY_LIMIT} placeholder="Nome ou tipo…" value={query}
            onChange={event => { setQuery(event.target.value); setPage(0); }} />
        </label>
        <label>Categoria
          <select value={category} onChange={event => {
            setCategory(CATEGORY_OPTIONS.find(([value]) => value === event.target.value)?.[0] ?? 'all');
            setPage(0);
          }}>{CATEGORY_OPTIONS.map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select>
        </label>
        <label>Fonte
          <select value={source} onChange={event => {
            setSource(SOURCE_OPTIONS.find(([value]) => value === event.target.value)?.[0] ?? 'all');
            setPage(0);
          }}>{SOURCE_OPTIONS.map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select>
        </label>
      </div>
      <p className="hint" role="status">
        {!current ? 'Carregando compêndio…' : data?.total === 0 ? 'Nenhuma entrada encontrada.' :
          data ? `${data.total.toLocaleString('pt-BR')} ${data.total === 1 ? 'entrada' : 'entradas'}` : ''}
      </p>
      {error && <div className="row">
        <p className="error" role="alert">{error}</p>
        <button type="button" className="secondary" onClick={() => { setRetry(value => value + 1); }}>Tentar novamente</button>
      </div>}
      {data && data.entries.length > 0 && <ul className="compendium-results unlist" aria-label="Entradas do compêndio">
        {data.entries.map(entry => (
          <li key={`${entry.source}:${entry.category}:${entry.kind}:${entry.id}`}>
            <details className="compendium-entry">
              <summary>
                <span className="compendium-entry-label"><strong>{entry.name}</strong><small>{entry.kind}</small></span>
                <span className="tag">{entry.source === 'srd' ? 'SRD' : 'Campanha'}</span>
              </summary>
              <div className="compendium-entry-body">
                {entry.facts.length > 0 && <ul className="compendium-facts unlist" aria-label="Resumo">
                  {entry.facts.map((fact, i) => <li className="tag" key={`${i}:${fact}`}>{fact}</li>)}
                </ul>}
                {entry.description && <p>{entry.description}</p>}
                {entry.notes?.map((note, i) => <div className="compendium-note" key={`${i}:${note.title}`}><strong>{note.title}</strong><p>{note.text}</p></div>)}
                {!entry.description && !entry.notes?.length && <p className="hint">Sem descrição adicional no catálogo.</p>}
              </div>
            </details>
          </li>
        ))}
      </ul>}
      {data && totalPages > 1 && <div className="compendium-pages row" role="group" aria-label="Páginas do compêndio">
        <button type="button" aria-label="Página anterior" className="secondary" disabled={data.page === 0}
          onClick={() => { setPage(data.page - 1); }}>Anterior</button>
        <span className="hint">Página {data.page + 1} de {totalPages}</span>
        <button type="button" aria-label="Próxima página" className="secondary" disabled={data.page + 1 >= totalPages}
          onClick={() => { setPage(data.page + 1); }}>Próxima</button>
      </div>}
    </section>
  );
}

export function CompendiumPanel({ view, active }: { view: TableView; active: boolean }) {
  const [section, setSection] = useState<'library' | 'homebrew'>('library');
  const gm = view.info.role === 'gm';
  const showLibrary = !gm || section === 'library';
  const revision = Object.values(view.state.publishedItemDefinitions ?? {}).map(entry => `${entry.id}:${entry.revision}`).sort().join(',');
  return <div className="compendium-panel stack">
    {gm && <div className="compendium-switch row" role="group" aria-label="Seções do compêndio">
      <button type="button" className="secondary" aria-pressed={showLibrary} onClick={() => { setSection('library'); }}>
        <Icon name="book-open" /> Biblioteca
      </button>
      <button type="button" className="secondary" aria-pressed={!showLibrary} onClick={() => { setSection('homebrew'); }}>
        <Icon name="gear" /> Homebrew
      </button>
    </div>}
    <div hidden={!showLibrary}>
      <Library active={active && showLibrary} revision={revision} />
    </div>
    {gm && <div hidden={showLibrary}>
      <HomebrewItemCatalog view={view} />
    </div>}
  </div>;
}
