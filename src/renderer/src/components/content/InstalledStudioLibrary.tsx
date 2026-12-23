import { useEffect, useState } from 'react';
import type { TableView } from '../../../../shared/ipc';
import { StudioReferenceActions } from './StudioReferenceActions';
import type { StudioActivation, StudioInstalledPackage, StudioLibraryPage, StudioLibraryDetail } from '../../../../shared/compendium-studio';
import { STUDIO_LIBRARY_PAGE_SIZE } from '../../../../shared/compendium-studio';
import { SidebarSection } from '../SidebarSection';
import type { ActiveStudioPackage } from '../../../../shared/protocol/studio-packages';
import { confirmAction } from '../../store/confirm';

const STATUS: Record<string, string> = { ready: 'Compatível', reference: 'Referência', blocked: 'Vínculos pendentes', invalid: 'Incompatível' };

export function InstalledStudioLibrary({ refresh, activePackages, view }: { refresh: number; activePackages: ActiveStudioPackage[]; view: TableView }) {
  const [packages, setPackages] = useState<StudioInstalledPackage[]>([]);
  const [revision, setRevision] = useState('');
  const [collection, setCollection] = useState('');
  const [folder,setFolder] = useState('');
  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [result, setResult] = useState<StudioLibraryPage | null>(null);
  const [detailId, setDetailId] = useState('');
  const [trail, setTrail] = useState<string[]>([]);
  const [detail, setDetail] = useState<StudioLibraryDetail | null>(null);
  const [selected, setSelected] = useState<Map<string, string>>(new Map());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [outcome, setOutcome] = useState('');
  const active = packages.find(pkg => pkg.revision === revision);
  const enabledSource = active && activePackages.find(pkg => pkg.namespace === active.namespace);
  const refreshArtwork = enabledSource?.revision === active?.revision && active !== undefined;
  const replacing = enabledSource !== undefined && !refreshArtwork;
  const missingDependencies = (active?.externalDependencies ?? []).filter(lock => !activePackages.some(
    pkg => pkg.namespace === lock.namespace && pkg.revision === lock.revision));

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
    void window.vtt.browseStudioPackage({ revision, query, page, ...(collection ? { collection } : {}), ...(folder ? {folder} : {}) }).then(response => {
      if (!live) return;
      if (response.ok) setResult(response.value);
      else setError(response.error.message);
    }).catch(() => { if (live) setError('Não foi possível pesquisar o pacote.'); });
    return () => { live = false; };
  }, [revision, query, page, collection, folder]);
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
  function openDetail(id: string, linked = false) {
    if (id === detailId) return;
    setTrail(previous => linked ? [...previous.slice(-15), detailId] : []);
    setDetailId(id); setDetail(null);
  }
  function previousDetail() {
    const id = trail.at(-1);
    if (!id) return;
    setTrail(trail.slice(0, -1)); setDetailId(id); setDetail(null);
  }
  function changePackage(value: string) {
    setDetailId(''); setDetail(null);
    setRevision(value); setFolder(''); setCollection(''); setQuery(''); setInput(''); setPage(0); setSelected(new Map()); setResult(null); setOutcome(''); setError('');
  }
  function openFolder(id:string) {
    setFolder(id);setPage(0);setCollection('');setQuery('');setInput('');setResult(null);setDetailId('');setDetail(null);
  }
  function toggle(id: string, name: string) {
    setSelected(previous => {
      const next = new Map(previous);
      if (next.has(id)) next.delete(id);
      else if (next.size < 1000) next.set(id, name);
      return next;
    });
  }
  async function activate() {
    if (!active || busy) return;
    setBusy(true); setError(''); setOutcome('');
    try {
      const request: StudioActivation = { revision: active.revision, ...(replacing ? { expectedRevision: enabledSource.revision } : {}) };
      if (replacing) {
        const preview = await window.vtt.previewStudioRevision(request);
        if (!preview.ok) { setError(preview.error.message); return; }
        const { added, removed, changed, unchanged, problem, migration } = preview.value;
        if (problem) { setError(problem); return; }
        const detail = enabledSource.version + ' (' + enabledSource.revision.slice(0, 8) + ') → ' + active.version + ' (' + active.revision.slice(0, 8) + '). '
          + String(added) + ' novas, ' + String(changed) + ' alteradas, ' + String(removed) + ' removidas e ' + String(unchanged) + ' preservadas. '
          + 'Regras incompatíveis em uso impedem a troca; ambas as revisões ficam instaladas.'
          + (migration?.items.length ? ' Itens em uso: ' + migration.items.map(item => item.name + ' (' + String(item.copies) + ' linhas): '
            + (item.changes.join('; ') || 'regras atualizadas sem alterar as cópias')).join('. ') + '.' : '')
          + (migration?.creatures.length ? ' Criaturas em uso: ' + migration.creatures.map(creature => creature.name + ' (' +
            String(creature.tokens) + ' tokens, ' + String(creature.encounters) + ' linhas de encontro): ' + creature.changes.join('; ')).join('. ') + '.' : '')
          + (migration?.characters.length ? ' Personagens em uso: ' + migration.characters.map(character => character.name + ' (' +
            String(character.rules) + ' regras): ' + character.changes.join('; ')).join('. ') + '.' : '');
        if (!await confirmAction({ title: 'Trocar revisão ativa?', detail, action: 'Trocar revisão' })) return;
        if (migration) request.migrationDigest = migration.digest;
      } else if (!await confirmAction({ title: refreshArtwork ? 'Atualizar arte do pacote?' : 'Ativar pacote nesta campanha?', detail: 'Todas as regras nativas compatíveis dessa revisão ficarão disponíveis aos jogadores sem criar rascunhos; edições existentes são preservadas.', action: refreshArtwork ? 'Atualizar' : 'Ativar' })) return;
      const response = await window.vtt.enableStudioPackage(request);
      if (!response.ok) setError(response.error.message);
      else setOutcome(replacing ? 'Revisão ativa substituída.' : refreshArtwork ? 'Apresentação do pacote atualizada.' : 'Pacote ativado nesta campanha.');
    } catch { setError('Não foi possível ativar o pacote.'); }
    finally { setBusy(false); }
  }
  async function deactivate(pkg: ActiveStudioPackage) {
    if (busy) return;
    setBusy(true); setError(''); setOutcome('');
    try {
      if (!await confirmAction({ title: 'Desativar pacote?', detail: 'A operação será recusada se alguma entrada ainda estiver em uso. A revisão instalada permanece na biblioteca.', action: 'Desativar' })) return;
      const response = await window.vtt.sendIntent({ kind: 'content.disable_package', data: { revision: pkg.revision } });
      if (!response.ok) setError(response.error.message);
      else if (response.value.status === 'rejected') setError(response.value.message);
      else if (response.value.status === 'applied') setOutcome('Pacote desativado.');
      else setError('Desativação não concluída.');
    } catch { setError('Não foi possível desativar o pacote.'); }
    finally { setBusy(false); }
  }
  async function removeRevision() {
    if (busy || !active) return;
    setBusy(true); setError(''); setOutcome('');
    try {
      if (!await confirmAction({
        title: 'Remover revisão da biblioteca?',
        detail: active.title + ' · ' + active.version + ' (' + active.revision.slice(0, 12) +
          '). Para consultar as entradas novamente, reinstale o pacote. As imagens em cache e os rascunhos serão preservados.',
        action: 'Remover revisão',
      })) return;
      const response = await window.vtt.removeStudioRevision(active.revision);
      if (!response.ok) { setError(response.error.message); return; }
      setPackages(response.value);
      changePackage(response.value[0]?.revision ?? '');
      setOutcome('Revisão removida da biblioteca local.');
    } catch { setError('Não foi possível remover a revisão.'); }
    finally { setBusy(false); }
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
      <p className="hint">Ative as regras do pacote ou copie seleções como rascunhos. A biblioteca não ocupa espaço no catálogo homebrew da campanha.</p>
      {activePackages.length > 0 && <div className="stack">
        <strong>Pacotes ativos na campanha</strong>
        <ul className="content-transfer-list content-transfer-rows">{activePackages.map(pkg => <li className="stack content-transfer-row" key={pkg.revision}>
          <span>{pkg.title} · {pkg.version} · {pkg.records} regras</span>
          <button type="button" className="secondary small" disabled={busy} onClick={() => { void deactivate(pkg); }}>Desativar {pkg.title}</button>
        </li>)}</ul>
      </div>}
      {packages.length === 0 && <p className="hint">Nenhum pacote instalado. Abra um manifesto do Compendium Studio e instale a revisão.</p>}
      {active && <>
        <label className="stack">Pacote e revisão
          <select value={revision} disabled={busy} onChange={event => { changePackage(event.target.value); }}>
            {packages.map(pkg => <option value={pkg.revision} key={pkg.revision}>{pkg.title} · {pkg.version} ({pkg.revision.slice(0, 8)})</option>)}
          </select>
        </label>
        <details>
          <summary>Identidade da revisão</summary>
          <p className="hint" style={{ overflowWrap: 'anywhere' }}>Origem: {active.namespace}</p>
          <code style={{ overflowWrap: 'anywhere' }}>{active.revision}</code>
          <button type="button" className="secondary small" onClick={() => {
            void navigator.clipboard.writeText(active.revision).then(() => { setOutcome('Identidade da revisão copiada.'); })
              .catch(() => { setError('Não foi possível copiar a identidade.'); });
          }}>Copiar revisão</button>
          {refreshArtwork ? <p className="hint">Desative esta revisão antes de removê-la.</p> :
            <button type="button" className="secondary small" disabled={busy} onClick={() => { void removeRevision(); }}>
              Remover revisão da biblioteca…
            </button>}
        </details>
        <p className="hint">{active.records} entradas · {active.ready} compatíveis · {active.installedAssets} imagens · {active.unsupportedAssets} formatos não suportados</p>
        {active.externalDependencies?.length ? <details>
          <summary>{active.externalDependencies.length} dependências externas</summary>
          <ul className="content-transfer-list">{active.externalDependencies.map(lock => <li key={lock.kind + ':' + lock.id}>
            {lock.namespace} · {lock.revision.slice(0, 8)} · {missingDependencies.includes(lock) ? 'Revisão não ativa' : 'Revisão ativa'}
          </li>)}</ul>
        </details> : null}
        <button type="button" disabled={busy || active.ready === 0 || missingDependencies.length > 0} onClick={() => { void activate(); }}>
          {replacing ? 'Trocar revisão ativa' : refreshArtwork ? 'Atualizar arte da revisão ativa' : 'Ativar pacote na campanha'}
        </button>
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
        {folder && <nav aria-label="Pasta do pacote" className="row">
          <button type="button" className="secondary small" onClick={()=>{openFolder('');}}>Todas as pastas</button>
          {result?.folderTrail?.map(part=><button type="button" className="secondary small" key={part.id} disabled={part.id===folder} onClick={()=>{openFolder(part.id);}}>{part.name}</button>)}
        </nav>}
        {result && <>
          <p role="status" className="hint">{result.total} resultados</p>
          <ul className="content-transfer-list content-transfer-rows">
            {result.entries.map(entry => <li className="stack content-transfer-row" key={entry.id}>
              <label className="row content-transfer-check">
                <input type="checkbox" disabled={entry.status !== 'ready' || entry.requiresExternalPackage === true || busy} checked={selected.has(entry.id)} onChange={() => { toggle(entry.id, entry.name); }} />
                <span>{entry.name}</span>
              </label>
              {entry.collection==='folders' && <button type="button" className="secondary small" onClick={()=>{openFolder(entry.id);}}>Abrir pasta {entry.name}</button>}
              <button type="button" className="secondary small" onClick={() => { openDetail(entry.id); }}>Ver {entry.name}</button>
              <span className="hint">{entry.collection} · {STATUS[entry.status]}{entry.requiresExternalPackage ? ' · requer pacote externo' : ''}{entry.dependencyCount > 0 ? ' · ' + String(entry.dependencyCount) + ' vínculos' : ''}</span>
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
          <div className="row content-transfer-actions">
            {trail.length > 0 && <button type="button" className="secondary small" onClick={previousDetail}>Voltar à referência</button>}
            <strong>{detail.name}</strong>
            <button type="button" className="secondary small" onClick={() => { setDetailId(''); setDetail(null); }}>Fechar</button>
          </div>
          <p className="hint">Origem: {detail.sourcePack} · {detail.sourceId}</p>
          {detail.artwork && <img src={'vtt-asset://' + detail.artwork} alt={detail.name} draggable={false} style={{ maxWidth: '100%', maxHeight: 220, objectFit: 'contain' }} />}
          {detail.token && detail.token !== detail.artwork && <img src={'vtt-asset://' + detail.token} alt="Token de origem" draggable={false} style={{ maxWidth: 100, maxHeight: 100, objectFit: 'contain' }} />}
          {detail.spellRules && <div className="stack">
            <strong>{detail.spellRules.mode === 'compiled' ? 'Programa compilado para as regras nativas' :
              detail.spellRules.mode === 'native' ? 'Resolução nativa' : 'Resolução manual'}</strong>
            {detail.spellRules.reason && <p className="hint">{detail.spellRules.reason}</p>}
            {!!detail.mechanics?.length && <ul>{detail.mechanics.map((line, index) => <li key={index}>{line}</li>)}</ul>}
          </div>}
          {detail.hasAutomation && !detail.spellRules && <p className="hint">Programa indisponível para esta entrada.</p>}
          {detail.referenceNote && <p className="hint">{detail.referenceNote}</p>}
          {detail.sections.map((section, index) => <div key={index} className="stack">
            <strong>{section.title}</strong>
            {section.image && <img src={'vtt-asset://' + section.image} alt={section.title} loading="lazy"
              draggable={false} style={{ maxWidth: '100%', maxHeight: 320, objectFit: 'contain' }} />}
            {section.missingImage && <p className="hint">Imagem indisponível nesta revisão.</p>}
            {section.text && <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{section.text}</p>}
          </div>)}
          {detail.truncated && <p className="hint">Prévia parcial. O documento ultrapassa o limite de exibição.</p>}
          {detail.missingLinks && <p className="hint">Vínculos ausentes nesta revisão: {detail.missingLinks}</p>}
          <StudioReferenceActions key={revision+":"+detail.id} detail={detail} revision={revision} view={view} />
          {detail.links.map(link => <button key={link.id} type="button" className="secondary small" onClick={() => { openDetail(link.id, true); }}>{link.name}</button>)}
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
