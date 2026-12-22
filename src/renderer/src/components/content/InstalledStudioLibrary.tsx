import { useEffect, useState } from 'react';
import type { StudioInstalledPackage, StudioLibraryPage, StudioLibraryDetail } from '../../../../shared/compendium-studio';
import { STUDIO_LIBRARY_PAGE_SIZE } from '../../../../shared/compendium-studio';
import { SidebarSection } from '../SidebarSection';

const STATUS: Record<string, string> = { ready: 'Compatível', reference: 'Referência', blocked: 'Vínculos pendentes', invalid: 'Incompatível' };

export function InstalledStudioLibrary({ refresh }: { refresh: number }) {
  const [packages, setPackages] = useState<StudioInstalledPackage[]>([]);
  const [revision, setRevision] = useState('');
  const [collection, setCollection] = useState('');
  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [result, setResult] = useState<StudioLibraryPage | null>(null);
  const [detailId, setDetailId] = useState('');
  const [detail, setDetail] = useState<StudioLibraryDetail | null>(null);
  const [selected, setSelected] = useState<Map<string, string>>(new Map());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [outcome, setOutcome] = useState('');
  const active = packages.find(pkg => pkg.revision === revision);

  useEffect(() => {
    let live = true;
    void window.vtt.listStudioPackages().then(response => {
      if (!live) return;
      if (!response.ok) { setError(response.error.message); return; }
      setPackages(response.value);
      setRevision(previous => response.value.some(pkg => pkg.revision === previous) ? previous : response.value[0]?.revision ?? '');
    }).catch(() => { if (live) setError('Não foi possível abrir a biblioteca local.'); });
    return () => { live = false; };
  }, [refresh]);
  useEffect(() => {
    if (!revision) return;
    let live = true;
    void window.vtt.browseStudioPackage({ revision, query, page, ...(collection ? { collection } : {}) }).then(response => {
      if (!live) return;
      if (response.ok) setResult(response.value);
      else setError(response.error.message);
    }).catch(() => { if (live) setError('Não foi possível pesquisar o pacote.'); });
    return () => { live = false; };
  }, [revision, query, page, collection]);
  useEffect(() => {
    if (!revision || !detailId) return;
    let live = true;
    void window.vtt.detailStudioEntry({ revision, id: detailId }).then(response => {
      if (!live) return;
      if (response.ok) setDetail(response.value);
      else setError(response.error.message);
    }).catch(() => { if (live) setError('Não foi possível ler a referência.'); });
    return () => { live = false; };
  }, [revision, detailId]);
  function openDetail(id: string) {
    if (id === detailId) return;
    setDetailId(id); setDetail(null);
  }
  function changePackage(value: string) {
    setDetailId(''); setDetail(null);
    setRevision(value); setCollection(''); setQuery(''); setInput(''); setPage(0); setSelected(new Map()); setResult(null); setOutcome(''); setError('');
  }
  function toggle(id: string, name: string) {
    setSelected(previous => {
      const next = new Map(previous);
      if (next.has(id)) next.delete(id);
      else if (next.size < 1000) next.set(id, name);
      return next;
    });
  }
  async function importSelection() {
    if (!revision || !selected.size || busy) return;
    setBusy(true); setError(''); setOutcome('');
    try {
      const response = await window.vtt.importStudioSelection({ revision, ids: [...selected.keys()] });
      if (!response.ok) { setError(response.error.message); return; }
      const { created, unchanged } = response.value;
      setOutcome(String(created) + ' rascunhos criados · ' + String(unchanged) + ' entradas preservadas (incluindo dependências).');
      setSelected(new Map());
    } catch { setError('Não foi possível importar a seleção.'); }
    finally { setBusy(false); }
  }

  return <SidebarSection id="studio-installed-library" title="Biblioteca de pacotes instalados" className="panel content-kind">
    <div className="stack">
      <p className="hint">A biblioteca local não ocupa espaço no catálogo da campanha. Selecione entradas para copiar como rascunhos, incluindo as dependências internas.</p>
      {packages.length === 0 && <p className="hint">Nenhum pacote instalado. Abra um manifesto do Compendium Studio e instale a revisão.</p>}
      {active && <>
        <label className="stack">Pacote e revisão
          <select value={revision} disabled={busy} onChange={event => { changePackage(event.target.value); }}>
            {packages.map(pkg => <option value={pkg.revision} key={pkg.revision}>{pkg.title} · {pkg.version} ({pkg.revision.slice(0, 8)})</option>)}
          </select>
        </label>
        <p className="hint">{active.records} entradas · {active.ready} compatíveis · {active.installedAssets} imagens · {active.unsupportedAssets} formatos não suportados</p>
        <form className="stack" onSubmit={event => { event.preventDefault(); if (query !== input.trim() || page !== 0) { setQuery(input.trim()); setPage(0); setResult(null); } }}>
          <label className="stack">Pesquisar no pacote
            <input value={input} maxLength={120} onChange={event => { setInput(event.target.value); }} />
          </label>
          <label className="stack">Coleção
            <select value={collection} onChange={event => { setCollection(event.target.value); setPage(0); setResult(null); }}>
              <option value="">Todas</option>
              {active.collections.map(group => <option key={group.id} value={group.id}>{group.title} ({group.count})</option>)}
            </select>
          </label>
          <button type="submit" className="secondary small">Pesquisar</button>
        </form>
        {result && <>
          <p role="status" className="hint">{result.total} resultados</p>
          <ul className="content-transfer-list content-transfer-rows">
            {result.entries.map(entry => <li className="stack content-transfer-row" key={entry.id}>
              <label className="row content-transfer-check">
                <input type="checkbox" disabled={entry.status !== 'ready' || busy} checked={selected.has(entry.id)} onChange={() => { toggle(entry.id, entry.name); }} />
                <span>{entry.name}</span>
              </label>
              <button type="button" className="secondary small" onClick={() => { openDetail(entry.id); }}>Ver {entry.name}</button>
              <span className="hint">{entry.collection} · {STATUS[entry.status]}{entry.dependencyCount > 0 ? ' · ' + String(entry.dependencyCount) + ' vínculos' : ''}</span>
            </li>)}
          </ul>
          <div className="row content-transfer-actions">
            <button type="button" className="secondary small" disabled={result.page === 0} onClick={() => { setPage(result.page - 1); setResult(null); }}>Anterior</button>
            <span>{result.page + 1} / {Math.max(1, Math.ceil(result.total / STUDIO_LIBRARY_PAGE_SIZE))}</span>
            <button type="button" className="secondary small" disabled={(result.page + 1) * STUDIO_LIBRARY_PAGE_SIZE >= result.total}
              onClick={() => { setPage(result.page + 1); setResult(null); }}>Próxima</button>
          </div>
        </>}
        {detail && <section className="stack content-transfer-row" aria-label="Detalhes da entrada">
          <div className="row content-transfer-actions"><strong>{detail.name}</strong><button type="button" className="secondary small" onClick={() => { setDetailId(''); setDetail(null); }}>Fechar</button></div>
          <p className="hint">Origem: {detail.sourcePack} · {detail.sourceId}</p>
          {detail.artwork && <img src={'vtt-asset://' + detail.artwork} alt={detail.name} draggable={false} style={{ maxWidth: '100%', maxHeight: 220, objectFit: 'contain' }} />}
          {detail.token && detail.token !== detail.artwork && <img src={'vtt-asset://' + detail.token} alt="Token de origem" draggable={false} style={{ maxWidth: 100, maxHeight: 100, objectFit: 'contain' }} />}
          {detail.hasAutomation && <p className="hint">Programa de automação preservado, não executado.</p>}
          {detail.sections.map((section, index) => <div key={index} className="stack"><strong>{section.title}</strong><p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{section.text}</p></div>)}
          {detail.links.map(link => <button key={link.id} type="button" className="secondary small" onClick={() => { openDetail(link.id); }}>{link.name}</button>)}
        </section>}

        <div className="row content-transfer-actions">
          <button type="button" disabled={!selected.size || busy} onClick={() => { void importSelection(); }}>Copiar selecionados ({selected.size})</button>
          <button type="button" className="secondary small" disabled={!selected.size || busy} onClick={() => { setSelected(new Map()); }}>Limpar seleção</button>
        </div>
      </>}
      {error && <p role="alert" className="error">{error}</p>}
      {outcome && <p role="status">{outcome}</p>}
    </div>
  </SidebarSection>;
}
