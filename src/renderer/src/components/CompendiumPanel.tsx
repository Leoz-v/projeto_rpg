import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { COMPENDIUM_QUERY_LIMIT, COMPENDIUM_PAGE_SIZE, isCampaignPack, type CompendiumPackId, type CompendiumPage, type CompendiumQuery } from '../../../shared/compendium-browser';
import type { TableView } from '../../../shared/ipc';
import type { ActiveStudioPackage } from '../../../shared/protocol/studio-packages';
import { publishedContent } from '../../../shared/protocol';
import { ContentWorkspace } from './content/ContentWorkspace';
import { EffectStudioButton } from './effects/EffectStudio';
import { HomebrewItemCatalog } from './HomebrewItemCatalog';
import { Icon } from './Icon';
import { startMapDrag, clearActiveMapDrag } from './map-drag';
import { CompendiumResultRow } from './CompendiumSheetDrop';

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
  ['homebrew', 'Homebrew publicado'],
  ['studio', 'Todos os livros ativos'],
] as const satisfies readonly (readonly [CompendiumQuery['source'], string])[];

const PACKS = {
  equipment: { title: 'Equipamentos', description: 'Armas, armaduras e provisões.', icon: 'shield-halved' },
  'magic-items': { title: 'Itens mágicos', description: 'Relíquias e consumíveis.', icon: 'crown' },
  spells: { title: 'Magias', description: 'Truques e magias.', icon: 'hat-wizard' },
  bestiary: { title: 'Bestiário', description: 'Criaturas e estatísticas.', icon: 'chess-pawn' },
  origins: { title: 'Origens', description: 'Espécies e antecedentes.', icon: 'users' },
  progression: { title: 'Classes e talentos', description: 'Progressão de personagem.', icon: 'address-book' },
  hazards: { title: 'Perigos e aflições', description: 'Armadilhas, maldições e contágios.', icon: 'compass' },
  'published-items': { title: 'Itens publicados', description: 'Conteúdo publicado e pacotes ativos.', icon: 'feather-pointed' },
  'campaign-spells': { title: 'Magias publicadas', description: 'Conteúdo publicado e pacotes ativos.', icon: 'hat-wizard' },
  'campaign-bestiary': { title: 'Criaturas publicadas', description: 'Conteúdo publicado e pacotes ativos.', icon: 'chess-pawn' },
  'campaign-origins': { title: 'Origens publicadas', description: 'Espécies e antecedentes da campanha.', icon: 'users' },
  'campaign-progression': { title: 'Classes e talentos publicados', description: 'Progressão homebrew da campanha.', icon: 'address-book' },
  'campaign-hazards': { title: 'Perigos publicados', description: 'Armadilhas, maldições e contágios da campanha.', icon: 'compass' },
} as const satisfies Record<CompendiumPackId, { title: string; description: string; icon: ComponentProps<typeof Icon>['name'] }>;

const PACK_GROUPS = [
  { id: 'campaign', label: 'Campanha', packs: ['published-items', 'campaign-spells', 'campaign-bestiary', 'campaign-origins', 'campaign-progression', 'campaign-hazards'] },
  { id: 'srd', label: 'SRD 5.2.1', packs: ['bestiary', 'spells', 'equipment', 'magic-items', 'origins', 'progression', 'hazards'] },
] as const satisfies readonly { id: string; label: string; packs: readonly CompendiumPackId[] }[];

function PackDirectory({ counts, onOpen }: { counts: CompendiumPage['packCounts']; onOpen: (pack: CompendiumPackId) => void }) {
  return <div className="compendium-shelf stack">
    {PACK_GROUPS.map(group => <section key={group.id} aria-label={group.label}>
      <h3>{group.label}</h3>
      <ul className="compendium-packs">
        {group.packs.filter(id => id === 'published-items' || !isCampaignPack(id) || (counts[id] ?? 0) > 0).map(id => {
          const pack = PACKS[id];
          const count = counts[id] ?? 0;
          return <li key={id}>
            <button type="button" className="secondary compendium-pack" data-source={group.id}
              aria-label={`Abrir pacote: ${pack.title}`} onClick={() => { onOpen(id); }}>
              <span className="compendium-pack-icon"><Icon name={pack.icon} /></span>
              <span className="compendium-pack-label"><strong>{pack.title}</strong><small>{pack.description}</small>
                <small>{count.toLocaleString('pt-BR')} {count === 1 ? 'entrada' : 'entradas'}</small></span>
              <Icon name="arrow-right" />
            </button>
          </li>;
        })}
      </ul>
    </section>)}
  </div>;
}

type Result = { key: string; data: CompendiumPage } | { key: string; error: string };

function Library({ active, revision, canPlaceCreatures, books }: {
  active: boolean; revision: string; canPlaceCreatures: boolean; books: ActiveStudioPackage[];
}) {
  const [query, setQuery] = useState('');
  const [directory, setDirectory] = useState(true);
  const [pack, setPack] = useState<CompendiumPackId>();
  const searchInput = useRef<HTMLInputElement>(null);
  const shelfHeading = useRef<HTMLButtonElement>(null);
  const pendingFocus = useRef<'search' | 'shelf' | null>(null);
  const [category, setCategory] = useState<CompendiumQuery['category']>('all');
  const [source, setSource] = useState<CompendiumQuery['source']>('all');
  const [book, setBook] = useState('');
  const titles = new Map(books.map(pkg => [pkg.revision, pkg.title + ' · ' + pkg.version]));
  const [page, setPage] = useState(0);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<Result>();
  const key = JSON.stringify([query, category, source, book, page, pack, revision, retry]);

  useEffect(() => {
    if (!active) return;
    let live = true;
    const timer = setTimeout(() => {
      void window.vtt.browseCompendium({ query, category, source, page, ...(pack ? { pack } : {}),
        ...(book ? { studioRevision: book } : {}) }).then(response => {
        if (!live) return;
        setResult(response.ok ? { key, data: response.value } : { key, error: response.error.message });
      }).catch((cause: unknown) => {
        if (live) setResult({ key, error: cause instanceof Error ? cause.message : 'Não foi possível abrir o compêndio.' });
      });
    }, query ? 120 : 0);
    return () => { live = false; clearTimeout(timer); };
  }, [active, category, key, pack, page, query, source, book]);

  useEffect(() => {
    if (!active || !pendingFocus.current) return;
    const target = pendingFocus.current === 'search' ? searchInput.current : shelfHeading.current;
    pendingFocus.current = null;
    target?.focus();
  }, [active, directory, pack]);

  function browse(next?: CompendiumPackId, selectedBook = '') {
    pendingFocus.current = 'search';
    setPack(next); setQuery(''); setCategory('all'); setSource(selectedBook ? 'studio' : 'all');
    setBook(selectedBook); setPage(0); setDirectory(false);
  }

  function back() {
    pendingFocus.current = 'shelf';
    setPack(undefined); setQuery(''); setCategory('all'); setSource('all'); setBook(''); setPage(0); setDirectory(true);
  }

  const current = result?.key === key ? result : undefined;
  const data = current && 'data' in current ? current.data : undefined;
  const error = current && 'error' in current ? current.error : undefined;
  const totalPages = Math.ceil((data?.total ?? 0) / COMPENDIUM_PAGE_SIZE);

  return (
    <section className="compendium-library stack" aria-label="Biblioteca do compêndio">
      {directory ? <p className="hint">Abra um pacote ou pesquise em toda a biblioteca.</p> :
        <div className="compendium-location stack">
          <button type="button" className="secondary" onClick={back}><Icon name="angles-left" /> Pacotes</button>
          <div><h3>{pack ? PACKS[pack].title : titles.get(book) ?? 'Toda a biblioteca'}</h3>
            {pack && <p className="hint">{isCampaignPack(pack) ? 'Campanha' : 'SRD 5.2.1'} · {PACKS[pack].description}</p>}
          </div>
        </div>}
      <div className="compendium-filters">
        <label className="compendium-search">Buscar no compêndio
          <input ref={searchInput} type="search" maxLength={COMPENDIUM_QUERY_LIMIT} placeholder={pack ? 'Buscar neste pacote…' : 'Nome ou tipo…'} value={query}
            onChange={event => {
              setQuery(event.target.value);
              setPage(0);
              if (directory && event.target.value.trim()) setDirectory(false);
            }} />
        </label>
        {!directory && !pack && <>
          <label>Categoria
            <select value={category} onChange={event => {
              setCategory(CATEGORY_OPTIONS.find(([value]) => value === event.target.value)?.[0] ?? 'all');
              setPage(0);
            }}>{CATEGORY_OPTIONS.map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select>
          </label>
          <label>Fonte
            <select value={book || source} onChange={event => {
              const selected = event.target.value;
              setBook(titles.has(selected) ? selected : '');
              setSource(titles.has(selected) ? 'studio' : SOURCE_OPTIONS.find(([value]) => value === selected)?.[0] ?? 'all');
              setPage(0);
            }}>
              {SOURCE_OPTIONS.map(([value, label]) => <option value={value} key={value}>{label}</option>)}
              {book && !titles.has(book) && <option value={book} disabled>Revisão inativa</option>}
              {books.length > 0 && <optgroup label="Livros ativos">
                {books.map(pkg => <option key={pkg.revision} value={pkg.revision}>
                  {titles.get(pkg.revision)} · {pkg.revision.slice(0, 8)}
                </option>)}
              </optgroup>}
            </select>
          </label>
        </>}
      </div>
      {directory && <button ref={shelfHeading} type="button" className="secondary" onClick={() => { browse(); }}>
        <Icon name="list" /> Ver todas as entradas
      </button>}
      {directory && books.length > 0 && <section aria-label="Livros ativos">
        <h3>Livros ativos</h3>
        <ul className="compendium-packs">{books.map(pkg => <li key={pkg.revision}>
          <button type="button" className="secondary compendium-pack" data-source="campaign"
            onClick={() => { browse(undefined, pkg.revision); }}>
            <span className="compendium-pack-icon"><Icon name="address-book" /></span>
            <span className="compendium-pack-label"><strong>{pkg.title}</strong>
              <small>Versão {pkg.version} · {pkg.revision.slice(0, 8)}</small></span>
            <Icon name="arrow-right" />
          </button>
        </li>)}</ul>
      </section>}
      {!directory && book && !titles.has(book) && <p role="status" className="hint">
        Esta revisão deixou de estar ativa. Escolha outra fonte para continuar.
      </p>}
      {directory && data && <PackDirectory counts={data.packCounts} onOpen={browse} />}
      <p className="hint" role="status">
        {!current ? 'Carregando compêndio…' : directory ? '' :
          data?.total === 0 ? pack !== undefined && isCampaignPack(pack) && !query.trim() ? pack === 'published-items' ? 'Nenhum item foi publicado nesta campanha.' : 'Nada foi publicado neste pacote da campanha.' : 'Nenhuma entrada encontrada.' :
            data ? `${data.total.toLocaleString('pt-BR')} ${data.total === 1 ? 'entrada' : 'entradas'}` : ''}
      </p>
      {error && <div className="row">
        <p className="error" role="alert">{error}</p>
        <button type="button" className="secondary" onClick={() => { setRetry(value => value + 1); }}>Tentar novamente</button>
      </div>}
      {!directory && data && data.entries.some(entry => entry.category === 'items' || entry.category === 'spells') && <p className="hint">Arraste o cartão para uma ficha aberta e confirme a inclusão. Magias concedidas: somente mestre, em fichas de personagem.</p>}
      {!directory && data && data.entries.length > 0 && <ul className="compendium-results unlist" aria-label="Entradas do compêndio">
        {data.entries.map(entry => (
          <CompendiumResultRow entry={entry} key={`${entry.source}:${entry.category}:${entry.kind}:${entry.id}`} summary={<>
            {entry.image && <img className="compendium-entry-art" src={entry.image} alt="" draggable={false} />}<span className="compendium-entry-label"><strong>{entry.name}</strong><small>{entry.kind}</small></span>
            <span className="tag">{entry.source === 'srd' ? 'SRD' : entry.studioRevision ? 'Livro' : 'Homebrew'}</span>
          </>}>
              <div className="compendium-entry-body">
                {entry.studioRevision && <p className="hint">{titles.get(entry.studioRevision)} · {entry.studioRevision.slice(0, 8)}</p>}
                {entry.image && <img className="compendium-detail-art" src={entry.image} alt={entry.name} />}
                {canPlaceCreatures && entry.creatureSize && <button type="button" draggable className="secondary" onDragStart={event => {
                  if (entry.creatureSize) startMapDrag(event.dataTransfer, { kind: 'monster', monsterId: entry.id, name: entry.name, size: entry.creatureSize });
                }} onDragEnd={clearActiveMapDrag}><Icon name="chess-pawn" /> Arrastar para o mapa</button>}
                {entry.facts.length > 0 && <ul className="compendium-facts unlist" aria-label="Resumo">
                  {entry.facts.map((fact, i) => <li className="tag" key={`${i}:${fact}`}>{fact}</li>)}
                </ul>}
                {entry.description && <p>{entry.description}</p>}
                {entry.notes?.map((note, i) => <div className="compendium-note" key={`${i}:${note.title}`}><strong>{note.title}</strong><p>{note.text}</p></div>)}
                {!entry.description && !entry.notes?.length && <p className="hint">Sem descrição adicional no catálogo.</p>}
              </div>
          </CompendiumResultRow>
        ))}
      </ul>}
      {!directory && data && totalPages > 1 && <div className="compendium-pages row" role="group" aria-label="Páginas do compêndio">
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
  const revision = publishedContent(view.state.content).map(entry => `${entry.id}:${entry.revision}`).sort().join(',') + ':' + JSON.stringify(view.state.compendiumPackages ?? []);
  return <div className="compendium-panel stack">
    {gm && <div className="compendium-switch row" role="group" aria-label="Seções do compêndio">
      <button type="button" className="secondary" aria-pressed={showLibrary} onClick={() => { setSection('library'); }}>
        Biblioteca
      </button>
      <button type="button" className="secondary" aria-pressed={!showLibrary} onClick={() => { setSection('homebrew'); }}>
        Homebrew
      </button>
    </div>}
    <div hidden={!showLibrary}>
      <Library active={active && showLibrary} revision={revision} canPlaceCreatures={gm} books={view.state.compendiumPackages ?? []} />
    </div>
    {gm && <div hidden={showLibrary}>
      <EffectStudioButton view={view} />
      <ContentWorkspace view={view} />
      <HomebrewItemCatalog view={view} />
    </div>}
  </div>;
}
