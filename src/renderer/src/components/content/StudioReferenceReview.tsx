import { useEffect, useState } from 'react';
import {
  STUDIO_COLLECTIONS, STUDIO_LIBRARY_PAGE_SIZE, type StudioInstalledPackage, type StudioLibraryPage,
  type StudioPreview, type StudioReview,
} from '../../../../shared/compendium-studio';

export type ReviewedLink = StudioReview['links'][number] & { name: string };
interface Props {
  review: NonNullable<StudioPreview['review']>;
  links: ReviewedLink[];
  disabled: boolean;
  apply: (next: ReviewedLink[]) => void;
}

export function StudioReferenceReview({ review, links, disabled, apply }: Props) {
  const [packages, setPackages] = useState<StudioInstalledPackage[]>([]);
  const [alias, setAlias] = useState('');
  const [revision, setRevision] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [result, setResult] = useState<StudioLibraryPage | null>(null);
  const [error, setError] = useState('');
  const pending = review.missing.filter(item => !links.some(link => link.alias === item.alias));
  const target = pending.find(item => item.alias === alias) ?? pending[0];
  const collection = Object.entries(STUDIO_COLLECTIONS).find(([, [kind]]) => kind === target?.kind)?.[0];
  const providers = packages.filter(pkg => pkg.namespace !== review.namespace && pkg.ready &&
    pkg.collections.some(pack => pack.id === collection && pack.count));

  useEffect(() => {
    let live = true;
    void window.vtt.listStudioPackages().then(response => {
      if (!live) return;
      if (response.ok) setPackages(response.value);
      else setError(response.error.message);
    }).catch(() => { if (live) setError('Não foi possível abrir a biblioteca.'); });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    if (!revision || !collection) return;
    let live = true;
    const timer = setTimeout(() => {
      void window.vtt.browseStudioPackage({ revision, collection, query, page }).then(response => {
        if (!live) return;
        if (response.ok) setResult(response.value);
        else setError(response.error.message);
      }).catch(() => { if (live) setError('Não foi possível consultar a revisão.'); });
    }, 180);
    return () => { live = false; clearTimeout(timer); };
  }, [revision, collection, query, page]);

  function search(value: string, index = 0) {
    setQuery(value); setPage(index); setResult(null); setError('');
  }

  return <fieldset className="stack" disabled={disabled}>
    <legend>Revisar vínculos externos</legend>
    <p className="hint">Cada escolha vale para todas as ocorrências do identificador nesta revisão. O arquivo de origem permanece intacto.</p>
    {links.map(link => <div key={link.alias} className="stack">
      <span>{link.alias} → {link.name} · {link.revision.slice(0, 12)}</span>
      <button type="button" className="secondary" onClick={() => { apply(links.filter(other => other.alias !== link.alias)); }}>Desfazer vínculo com {link.name}</button>
    </div>)}
    {target && links.length < review.limit && <>
      <label>Referência ausente
        <select value={target.alias} onChange={event => { setAlias(event.target.value); setRevision(''); search(''); }}>
          {pending.map(item => <option key={item.alias} value={item.alias}>{item.alias} · {item.kind}</option>)}
        </select>
      </label>
      <span className="hint">{target.label} · {target.path}</span>
      <label>Revisão provedora
        <select value={revision} onChange={event => { setRevision(event.target.value); search(''); }}>
          <option value="">{providers.length ? 'Escolha uma revisão instalada' : 'Nenhuma revisão disponível'}</option>
          {providers.map(pkg => <option key={pkg.revision} value={pkg.revision}>{pkg.title} · {pkg.version} · {pkg.revision.slice(0, 12)}</option>)}
        </select>
      </label>
      {revision && <>
        <label>Buscar entrada compatível
          <input type="search" maxLength={120} value={query} onChange={event => { search(event.target.value); }} />
        </label>
        {result && <div className="stack">
          {!result.entries.some(entry => entry.status === 'ready') && <p className="hint">Nenhuma entrada compatível nesta página.</p>}
          <ul className="content-transfer-list">{result.entries.filter(entry => entry.status === 'ready').map(entry => <li key={entry.id}>
            <button type="button" className="secondary" onClick={() => { apply([...links, {
              alias: target.alias, kind: target.kind, revision, id: entry.id, name: entry.name,
            }]); }}>Vincular a {entry.name} · {entry.sourcePack} · {entry.id}</button>
          </li>)}</ul>
          {result.total > STUDIO_LIBRARY_PAGE_SIZE && <div className="row">
            <button type="button" disabled={!result.page} onClick={() => { search(query, result.page - 1); }}>Anterior</button>
            <span>{result.page + 1} / {Math.ceil(result.total / STUDIO_LIBRARY_PAGE_SIZE)}</span>
            <button type="button" disabled={(result.page + 1) * STUDIO_LIBRARY_PAGE_SIZE >= result.total}
              onClick={() => { search(query, result.page + 1); }}>Próxima</button>
          </div>}
        </div>}
      </>}
    </>}
    {error && <p role="alert" className="error">{error}</p>}
  </fieldset>;
}
