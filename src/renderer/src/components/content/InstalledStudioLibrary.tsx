import { type ComponentProps, useEffect, useState } from 'react';
import type { TableView } from '../../../../shared/ipc';
import type { StudioActivation, StudioInstalledPackage, StudioLibraryDetail, StudioLibraryEntry, StudioLibraryPage } from '../../../../shared/compendium-studio';
import { STUDIO_LIBRARY_PAGE_SIZE } from '../../../../shared/compendium-studio';
import type { ActiveStudioPackage } from '../../../../shared/protocol/studio-packages';
import { confirmAction } from '../../store/confirm';
import { EntryContextMenu, type ContextMenuState } from '../EntryContextMenu';
import { Icon } from '../Icon';
import { StudioReferenceActions } from './StudioReferenceActions';

type IconName = ComponentProps<typeof Icon>['name'];

const STATUS: Record<string, { label: string; tone: 'published' | 'neutral' | 'draft' | 'warning' }> = {
  ready: { label: 'Compatível', tone: 'published' },
  reference: { label: 'Referência', tone: 'neutral' },
  blocked: { label: 'Vínculos pendentes', tone: 'draft' },
  invalid: { label: 'Incompatível', tone: 'warning' },
};

const COLLECTION_LABEL: Record<string, string> = {
  classes: 'Classes',
  subclasses: 'Subclasses',
  backgrounds: 'Antecedentes',
  species: 'Espécies',
  feats: 'Talentos',
  features: 'Características',
  spells: 'Magias',
  equipment: 'Itens',
  creatures: 'Criaturas',
  journals: 'Diários',
  tables: 'Tabelas',
  actors: 'Atores',
  folders: 'Pastas',
  references: 'Referências',
};

function collectionIcon(collection: string): IconName {
  switch (collection) {
    case 'creatures':
    case 'actors': return 'chess-pawn';
    case 'spells': return 'hat-wizard';
    case 'equipment': return 'shield-halved';
    case 'classes':
    case 'subclasses': return 'address-book';
    case 'species':
    case 'backgrounds': return 'users';
    case 'feats':
    case 'features': return 'crown';
    case 'journals': return 'book-open';
    case 'tables': return 'dice-d20';
    case 'folders': return 'folder';
    default: return 'feather-pointed';
  }
}

export function InstalledStudioLibrary({
  refresh,
  focusRevision,
  activePackages,
  view,
  onPackagesCount,
  onGoToImportStudio,
  onOpenSheet,
}: {
  refresh: number;
  focusRevision?: string | null;
  activePackages: ActiveStudioPackage[];
  view: TableView;
  onPackagesCount?: (count: number) => void;
  onGoToImportStudio?: () => void;
  onOpenSheet?: (detail: StudioLibraryDetail) => void;
}) {
  const [packages, setPackages] = useState<StudioInstalledPackage[]>([]);
  const [revision, setRevision] = useState('');
  const [collection, setCollection] = useState('');
  const [folder, setFolder] = useState('');
  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [result, setResult] = useState<StudioLibraryPage | null>(null);
  const [detailId, setDetailId] = useState('');
  const [trail, setTrail] = useState<string[]>([]);
  const [detail, setDetail] = useState<StudioLibraryDetail | null>(null);
  const [selected, setSelected] = useState<Map<string, string>>(new Map());
  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [outcome, setOutcome] = useState('');

  const active = packages.find(pkg => pkg.revision === revision);
  const enabledSource = active && activePackages.find(pkg => pkg.namespace === active.namespace);
  const refreshArtwork = enabledSource?.revision === active?.revision && active !== undefined;
  const replacing = enabledSource !== undefined && !refreshArtwork;
  const missingDependencies = (active?.externalDependencies ?? []).filter(lock => !activePackages.some(
    pkg => pkg.namespace === lock.namespace && pkg.revision === lock.revision,
  ));

  useEffect(() => {
    let live = true;
    void window.vtt.listStudioPackages().then(response => {
      if (!live) return;
      if (!response.ok) { setError(response.error.message); return; }
      setPackages(response.value);
      onPackagesCount?.(response.value.length);
      setRevision(previous => {
        if (focusRevision && response.value.some(pkg => pkg.revision === focusRevision)) return focusRevision;
        return response.value.some(pkg => pkg.revision === previous) ? previous : response.value[0]?.revision ?? '';
      });
    }).catch(() => { if (live) setError('Não foi possível abrir a biblioteca local.'); });
    return () => { live = false; };
  }, [refresh, focusRevision, onPackagesCount]);

  useEffect(() => {
    if (!revision) return;
    let live = true;
    void window.vtt.browseStudioPackage({
      revision,
      query,
      page,
      ...(collection ? { collection } : {}),
      ...(folder ? { folder } : {}),
    }).then(response => {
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
    setDetailId(id);
    setDetail(null);
  }

  async function openEntrySheet(entry: StudioLibraryEntry) {
    if (entry.collection === 'folders') {
      openFolder(entry.id);
      return;
    }
    if (detail?.id === entry.id) {
      onOpenSheet?.(detail);
      return;
    }
    if (!revision) return;
    openDetail(entry.id);
    try {
      const response = await window.vtt.detailStudioEntry({ revision, id: entry.id });
      if (response.ok) {
        setDetail(response.value);
        onOpenSheet?.(response.value);
      } else {
        setError(response.error.message);
      }
    } catch {
      setError('Não foi possível abrir a ficha desta entrada.');
    }
  }

  function previousDetail() {
    const id = trail.at(-1);
    if (!id) return;
    setTrail(trail.slice(0, -1));
    setDetailId(id);
    setDetail(null);
  }

  function changePackage(value: string) {
    setDetailId('');
    setDetail(null);
    setRevision(value);
    setFolder('');
    setCollection('');
    setQuery('');
    setInput('');
    setPage(0);
    setSelected(new Map());
    setResult(null);
    setOutcome('');
    setError('');
  }

  function openFolder(id: string) {
    setFolder(id);
    setPage(0);
    setCollection('');
    setQuery('');
    setInput('');
    setResult(null);
    setDetailId('');
    setDetail(null);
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
    setBusy(true);
    setError('');
    setOutcome('');
    try {
      const request: StudioActivation = { revision: active.revision, ...(replacing ? { expectedRevision: enabledSource.revision } : {}) };
      if (replacing) {
        const preview = await window.vtt.previewStudioRevision(request);
        if (!preview.ok) { setError(preview.error.message); return; }
        const { added, removed, changed, unchanged, problem, migration } = preview.value;
        if (problem) { setError(problem); return; }
        const migrationDetail = enabledSource.version + ' (' + enabledSource.revision.slice(0, 8) + ') → ' + active.version + ' (' + active.revision.slice(0, 8) + '). '
          + String(added) + ' novas, ' + String(changed) + ' alteradas, ' + String(removed) + ' removidas e ' + String(unchanged) + ' preservadas. '
          + 'Regras incompatíveis em uso impedem a troca; ambas as revisões ficam instaladas.'
          + (migration?.items.length ? ' Itens em uso: ' + migration.items.map(item => item.name + ' (' + String(item.copies) + ' linhas): '
            + (item.changes.join('; ') || 'regras atualizadas sem alterar as cópias')).join('. ') + '.' : '')
          + (migration?.creatures.length ? ' Criaturas em uso: ' + migration.creatures.map(creature => creature.name + ' ('
            + String(creature.tokens) + ' tokens, ' + String(creature.encounters) + ' linhas de encontro): ' + creature.changes.join('; ')).join('. ') + '.' : '')
          + (migration?.characters.length ? ' Personagens em uso: ' + migration.characters.map(character => character.name + ' ('
            + String(character.rules) + ' regras): ' + character.changes.join('; ')).join('. ') + '.' : '');
        if (!await confirmAction({ title: 'Trocar revisão ativa?', detail: migrationDetail, action: 'Trocar revisão' })) return;
        if (migration) request.migrationDigest = migration.digest;
      } else if (!await confirmAction({
        title: refreshArtwork ? 'Atualizar arte do pacote?' : 'Ativar pacote nesta campanha?',
        detail: 'Todas as regras nativas compatíveis dessa revisão ficarão disponíveis aos jogadores sem criar rascunhos; edições existentes são preservadas.',
        action: refreshArtwork ? 'Atualizar' : 'Ativar',
      })) return;
      const response = await window.vtt.enableStudioPackage(request);
      if (!response.ok) setError(response.error.message);
      else setOutcome(replacing ? 'Revisão ativa substituída.' : refreshArtwork ? 'Apresentação do pacote atualizada.' : 'Pacote ativado nesta campanha.');
    } catch {
      setError('Não foi possível ativar o pacote.');
    } finally {
      setBusy(false);
    }
  }

  async function deactivate(pkg: ActiveStudioPackage) {
    if (busy) return;
    setBusy(true);
    setError('');
    setOutcome('');
    try {
      if (!await confirmAction({
        title: 'Desativar pacote?',
        detail: 'A operação será recusada se alguma entrada ainda estiver em uso. A revisão instalada permanece na biblioteca.',
        action: 'Desativar',
      })) return;
      const response = await window.vtt.sendIntent({ kind: 'content.disable_package', data: { revision: pkg.revision } });
      if (!response.ok) setError(response.error.message);
      else if (response.value.status === 'rejected') setError(response.value.message);
      else if (response.value.status === 'applied') setOutcome('Pacote desativado.');
      else setError('Desativação não concluída.');
    } catch {
      setError('Não foi possível desativar o pacote.');
    } finally {
      setBusy(false);
    }
  }

  async function removeRevision() {
    if (busy || !active) return;
    setBusy(true);
    setError('');
    setOutcome('');
    try {
      if (!await confirmAction({
        title: 'Remover revisão da biblioteca?',
        detail: active.title + ' · ' + active.version + ' (' + active.revision.slice(0, 12)
          + '). Para consultar as entradas novamente, reinstale o pacote. As imagens em cache e os rascunhos serão preservados.',
        action: 'Remover revisão',
      })) return;
      const response = await window.vtt.removeStudioRevision(active.revision);
      if (!response.ok) { setError(response.error.message); return; }
      setPackages(response.value);
      onPackagesCount?.(response.value.length);
      changePackage(response.value[0]?.revision ?? '');
      setOutcome('Revisão removida da biblioteca local.');
    } catch {
      setError('Não foi possível remover a revisão.');
    } finally {
      setBusy(false);
    }
  }

  async function importSelection() {
    if (!revision || !selected.size || busy) return;
    setBusy(true);
    setError('');
    setOutcome('');
    try {
      const response = await window.vtt.importStudioSelection({ revision, ids: [...selected.keys()] });
      if (!response.ok) { setError(response.error.message); return; }
      const { created, unchanged } = response.value;
      setOutcome(String(created) + ' rascunhos criados · ' + String(unchanged) + ' entradas preservadas (incluindo dependências).');
      setSelected(new Map());
    } catch {
      setError('Não foi possível importar a seleção.');
    } finally {
      setBusy(false);
    }
  }

  const detailStatus = detail ? (STATUS[detail.status] ?? { label: detail.status, tone: 'neutral' as const }) : null;

  return (
    <section className="stack" style={{ gap: '1rem' }} aria-label="Biblioteca de pacotes instalados">
      {activePackages.length > 0 && (
        <div className="compendium-card">
          <div className="compendium-card-header">
            <h4><Icon name="book-open" /> Livros ativos nesta campanha</h4>
            <span className="compendium-count-pill">{activePackages.length}</span>
          </div>
          <ul className="import-active-strip">
            {activePackages.map(pkg => (
              <li className="import-book-row" key={pkg.revision}>
                <div className="import-book-info">
                  <strong>
                    <span className="import-active-dot" aria-hidden="true" />
                    {pkg.title}
                  </strong>
                  <small>v{pkg.version} · {pkg.records} regras</small>
                </div>
                <button type="button" className="secondary small" disabled={busy} onClick={() => { void deactivate(pkg); }}>
                  Desativar {pkg.title}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {error && <p role="alert" className="error" style={{ margin: 0 }}>{error}</p>}
      {outcome && <div className="homebrew-created-banner" role="status"><span>{outcome}</span></div>}

      {packages.length === 0 ? (
        <div className="compendium-empty-card">
          <strong>Nenhum pacote instalado</strong>
          <p>Abra um manifesto do Compendium Studio em &ldquo;Importar pacote&rdquo; e instale a revisão para ativar na mesa ou explorar aqui.</p>
          {onGoToImportStudio && (
            <button type="button" onClick={onGoToImportStudio}>
              <Icon name="download" /> Importar pacote do Studio →
            </button>
          )}
        </div>
      ) : active && (
        <>
          <div className="compendium-card">
            <div className="studio-package-toolbar">
              <label>
                Pacote e revisão
                <select value={revision} disabled={busy} onChange={event => { changePackage(event.target.value); }}>
                  {packages.map(pkg => (
                    <option value={pkg.revision} key={pkg.revision}>
                      {pkg.title} · {pkg.version} ({pkg.revision.slice(0, 8)})
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                disabled={busy || active.ready === 0 || missingDependencies.length > 0}
                onClick={() => { void activate(); }}
              >
                {replacing ? 'Trocar revisão ativa' : refreshArtwork ? 'Atualizar arte da revisão ativa' : 'Ativar pacote na campanha'}
              </button>
            </div>

            <div className="import-summary-chips">
              <span className="status-pill neutral">{active.records} entradas</span>
              <span className="status-pill published">{active.ready} compatíveis</span>
              <span className="status-pill neutral">{active.installedAssets} imagens</span>
              {active.unsupportedAssets > 0 && (
                <span className="status-pill warning">{active.unsupportedAssets} formatos não suportados</span>
              )}
            </div>

            {active.externalDependencies?.length ? (
              <details>
                <summary>{active.externalDependencies.length} dependências externas</summary>
                <ul className="content-transfer-list">
                  {active.externalDependencies.map(lock => (
                    <li key={lock.kind + ':' + lock.id}>
                      {lock.namespace} · {lock.revision.slice(0, 8)} · {missingDependencies.includes(lock) ? 'Revisão não ativa' : 'Revisão ativa'}
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}

            <details>
              <summary>Identidade da revisão</summary>
              <div className="stack" style={{ marginTop: 8 }}>
                <p className="hint" style={{ overflowWrap: 'anywhere', margin: 0 }}>Origem: {active.namespace}</p>
                <code className="import-code-hash">{active.revision}</code>
                <div className="row content-transfer-actions">
                  <button
                    type="button"
                    className="secondary small"
                    onClick={() => {
                      void navigator.clipboard.writeText(active.revision)
                        .then(() => { setOutcome('Identidade da revisão copiada.'); })
                        .catch(() => { setError('Não foi possível copiar a identidade.'); });
                    }}
                  >
                    <Icon name="copy" /> Copiar revisão
                  </button>
                  {refreshArtwork ? (
                    <span className="hint">Desative esta revisão antes de removê-la.</span>
                  ) : (
                    <button type="button" className="secondary small danger" disabled={busy} onClick={() => { void removeRevision(); }}>
                      <Icon name="trash-can" /> Remover revisão da biblioteca…
                    </button>
                  )}
                </div>
              </div>
            </details>
          </div>

          <div className="studio-master-detail">
            <div className="studio-master-pane">
              <form
                className="stack"
                onSubmit={event => {
                  event.preventDefault();
                  if (query !== input.trim() || page !== 0) {
                    setQuery(input.trim());
                    setPage(0);
                    setResult(null);
                  }
                }}
              >
                <label className="compendium-search-field">
                  Pesquisar no pacote
                  <div className="compendium-search-box">
                    <Icon name="search" className="compendium-search-icon" />
                    <input value={input} maxLength={120} placeholder="Nome da entrada…" onChange={event => { setInput(event.target.value); }} />
                    {input && (
                      <button
                        type="button"
                        className="compendium-search-clear"
                        aria-label="Limpar busca do pacote"
                        onClick={() => {
                          setInput('');
                          setQuery('');
                          setPage(0);
                          setResult(null);
                        }}
                      >
                        <Icon name="xmark" />
                      </button>
                    )}
                  </div>
                </label>

                <div className="row content-transfer-actions">
                  <label className="stack" style={{ flex: '1 1 110px' }}>
                    Coleção
                    <select value={collection} onChange={event => { setCollection(event.target.value); setPage(0); setResult(null); }}>
                      <option value="">Todas</option>
                      {active.collections.map(group => <option key={group.id} value={group.id}>{group.title} ({group.count})</option>)}
                    </select>
                  </label>
                  <button type="submit" className="secondary small" style={{ alignSelf: 'end', minHeight: 36 }}>
                    Pesquisar
                  </button>
                </div>
              </form>

              {folder && (
                <nav aria-label="Pasta do pacote" className="import-breadcrumbs">
                  <button type="button" className="secondary small" onClick={() => { openFolder(''); }}>Todas as pastas</button>
                  {result?.folderTrail?.map(part => (
                    <button type="button" className="secondary small" key={part.id} disabled={part.id === folder} onClick={() => { openFolder(part.id); }}>
                      {part.name}
                    </button>
                  ))}
                </nav>
              )}

              {result && (
                <>
                  <p role="status" className="hint" style={{ margin: 0 }}>{result.total} resultados · clique para inspecionar, duplo clique para abrir a ficha</p>
                  <ul className="studio-entry-list" aria-label="Entradas do pacote">
                    {result.entries.map(entry => {
                      const status = STATUS[entry.status] ?? { label: entry.status, tone: 'neutral' as const };
                      const collectionName = COLLECTION_LABEL[entry.collection] ?? entry.collection;
                      const thumbHash = entry.token ?? entry.image;
                      const isFolder = entry.collection === 'folders';
                      const canSelect = entry.status === 'ready' && entry.requiresExternalPackage !== true && !busy;
                      const isCurrent = detailId === entry.id;

                      return (
                        <li key={entry.id}>
                          <div
                            role="button"
                            tabIndex={0}
                            aria-current={isCurrent ? 'true' : undefined}
                            className={`studio-entry-card${isCurrent ? ' selected' : ''}`}
                            onClick={() => {
                              if (isFolder) openFolder(entry.id);
                              else openDetail(entry.id);
                            }}
                            onDoubleClick={() => { void openEntrySheet(entry); }}
                            onKeyDown={event => {
                              if (event.key === 'Enter' || event.key === ' ') {
                                event.preventDefault();
                                if (isFolder) openFolder(entry.id);
                                else openDetail(entry.id);
                              }
                            }}
                            onContextMenu={event => {
                              event.preventDefault();
                              setMenu({
                                x: event.clientX,
                                y: event.clientY,
                                label: `Ações: ${entry.name}`,
                                items: isFolder
                                  ? [{ id: 'open-folder', label: 'Abrir pasta', icon: 'folder', onSelect: () => { openFolder(entry.id); } }]
                                  : [
                                      { id: 'detail', label: 'Detalhes (abrir ficha)', icon: 'book-open', onSelect: () => { void openEntrySheet(entry); } },
                                      ...(canSelect
                                        ? [{
                                            id: 'toggle',
                                            label: selected.has(entry.id) ? 'Remover da seleção' : 'Selecionar para copiar',
                                            icon: 'copy' as const,
                                            onSelect: () => { toggle(entry.id, entry.name); },
                                          }]
                                        : []),
                                    ],
                              });
                            }}
                          >
                            <input
                              type="checkbox"
                              className="studio-entry-check"
                              aria-label={entry.name}
                              disabled={!canSelect}
                              checked={selected.has(entry.id)}
                              onClick={event => { event.stopPropagation(); }}
                              onKeyDown={event => { event.stopPropagation(); }}
                              onChange={() => { toggle(entry.id, entry.name); }}
                            />
                            <span className={`compendium-card-token${entry.collection === 'creatures' || entry.collection === 'actors' ? ' round' : ''}`} aria-hidden="true">
                              {thumbHash ? (
                                <img src={'vtt-asset://' + thumbHash} alt="" draggable={false} />
                              ) : (
                                <Icon name={collectionIcon(entry.collection)} />
                              )}
                            </span>
                            <span className="studio-entry-info">
                              <strong>{entry.name}</strong>
                              <small>
                                {collectionName}
                                {entry.requiresExternalPackage ? ' · requer pacote externo' : ''}
                                {entry.dependencyCount > 0 ? ' · ' + String(entry.dependencyCount) + ' vínculos' : ''}
                              </small>
                            </span>
                            <span className={`status-pill ${status.tone}`}>{status.label}</span>
                            {isFolder && <Icon name="arrow-right" className="studio-folder-arrow" />}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                  {result.total > STUDIO_LIBRARY_PAGE_SIZE && (
                    <div className="compendium-pages">
                      <button type="button" className="secondary small" disabled={result.page === 0} onClick={() => { setPage(result.page - 1); setResult(null); }}>
                        Anterior
                      </button>
                      <span className="hint">{result.page + 1} / {Math.max(1, Math.ceil(result.total / STUDIO_LIBRARY_PAGE_SIZE))}</span>
                      <button
                        type="button"
                        className="secondary small"
                        disabled={(result.page + 1) * STUDIO_LIBRARY_PAGE_SIZE >= result.total}
                        onClick={() => { setPage(result.page + 1); setResult(null); }}
                      >
                        Próxima
                      </button>
                    </div>
                  )}
                </>
              )}

              {selected.size > 0 && (
                <div className="import-selection-bar">
                  <button type="button" className="small" disabled={busy} onClick={() => { void importSelection(); }}>
                    Copiar selecionados ({selected.size})
                  </button>
                  <button type="button" className="secondary small" disabled={busy} onClick={() => { setSelected(new Map()); }}>
                    Limpar seleção
                  </button>
                </div>
              )}
            </div>

            <div className="studio-detail-pane">
              {detail ? (
                <section className="import-detail-card" aria-label="Detalhes da entrada">
                  <div className="compendium-card-header">
                    <h4>{detail.name}</h4>
                    <div className="row content-transfer-actions">
                      {onOpenSheet && (
                        <button type="button" className="secondary small" onClick={() => { onOpenSheet(detail); }}>
                          <Icon name="book-open" /> Abrir ficha
                        </button>
                      )}
                      <button type="button" className="compendium-card-close" aria-label="Fechar detalhes" onClick={() => { setDetailId(''); setDetail(null); }}>
                        <Icon name="xmark" />
                      </button>
                    </div>
                  </div>
                  {trail.length > 0 && (
                    <div>
                      <button type="button" className="secondary small" onClick={previousDetail}>
                        <Icon name="angles-left" /> Voltar à referência
                      </button>
                    </div>
                  )}

                  <div className="import-summary-chips">
                    <span className="status-pill neutral">{COLLECTION_LABEL[detail.collection] ?? detail.collection}</span>
                    {detailStatus && <span className={`status-pill ${detailStatus.tone}`}>{detailStatus.label}</span>}
                    {detail.facts.map((fact, index) => (
                      <span className="status-pill neutral" key={`${index}:${fact}`}>{fact}</span>
                    ))}
                  </div>

                  <p className="hint" style={{ margin: 0 }}>Origem: {detail.sourcePack} · {detail.sourceId}</p>

                  {(detail.artwork || detail.token) && (
                    <div className="import-media-row">
                      {detail.artwork && (
                        <img className="import-detail-media" src={'vtt-asset://' + detail.artwork} alt={detail.name} draggable={false} />
                      )}
                      {detail.token && detail.token !== detail.artwork && (
                        <figure className="import-token-figure">
                          <img className="import-detail-token" src={'vtt-asset://' + detail.token} alt="Token de origem" draggable={false} />
                          <figcaption className="hint">Token</figcaption>
                        </figure>
                      )}
                    </div>
                  )}

                  {detail.spellRules && (
                    <div className="stack">
                      <strong>
                        {detail.spellRules.mode === 'compiled'
                          ? 'Programa compilado para as regras nativas'
                          : detail.spellRules.mode === 'native'
                            ? 'Resolução nativa'
                            : 'Resolução manual'}
                      </strong>
                      {detail.spellRules.reason && <p className="hint" style={{ margin: 0 }}>{detail.spellRules.reason}</p>}
                      {!!detail.mechanics?.length && <ul>{detail.mechanics.map((line, index) => <li key={index}>{line}</li>)}</ul>}
                    </div>
                  )}
                  {detail.hasAutomation && !detail.spellRules && <p className="hint" style={{ margin: 0 }}>Programa indisponível para esta entrada.</p>}
                  {detail.referenceNote && <p className="hint" style={{ margin: 0 }}>{detail.referenceNote}</p>}
                  {detail.sections.map((section, index) => (
                    <div key={index} className="stack">
                      <strong>{section.title}</strong>
                      {section.image && (
                        <img
                          className="import-detail-section-img"
                          src={'vtt-asset://' + section.image}
                          alt={section.title}
                          loading="lazy"
                          draggable={false}
                        />
                      )}
                      {section.missingImage && <p className="hint" style={{ margin: 0 }}>Imagem indisponível nesta revisão.</p>}
                      {section.text && <p className="import-detail-prose">{section.text}</p>}
                    </div>
                  ))}
                  {detail.sections.length === 0 && detail.facts.length === 0 && !detail.spellRules && !detail.nativeAction && (
                    <p className="hint" style={{ margin: 0 }}>Sem texto descritivo adicional no pacote de origem.</p>
                  )}
                  {detail.truncated && <p className="hint" style={{ margin: 0 }}>Prévia parcial. O documento ultrapassa o limite de exibição.</p>}
                  {detail.missingLinks && <p className="hint" style={{ margin: 0 }}>Vínculos ausentes nesta revisão: {detail.missingLinks}</p>}
                  <StudioReferenceActions key={revision + ':' + detail.id} detail={detail} revision={revision} view={view} />
                  {detail.links.length > 0 && (
                    <div className="import-detail-links">
                      {detail.links.map(link => (
                        <button key={link.id} type="button" className="secondary small" onClick={() => { openDetail(link.id, true); }}>
                          {link.name}
                        </button>
                      ))}
                    </div>
                  )}
                </section>
              ) : (
                <div className="compendium-empty-card">
                  <strong>Inspeção da entrada</strong>
                  <p>Clique em qualquer cartão à esquerda para ver estatísticas, descrição, arte, tabelas e ações. Dê duplo clique (ou clique com o botão direito → Detalhes) para abrir a ficha completa.</p>
                </div>
              )}
            </div>
          </div>
        </>
      )}

      <EntryContextMenu state={menu} onClose={() => { setMenu(null); }} />
    </section>
  );
}
