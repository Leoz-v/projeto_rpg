import { useState } from 'react';
import type { StudioPreview } from '../../../../shared/compendium-studio';
import { Icon } from '../Icon';
import { StudioReferenceReview, type ReviewedLink } from './StudioReferenceReview';

export function StudioPackagePreview({
  onInstalled,
  onOpenLibrary,
}: {
  onInstalled: (revision?: string) => void;
  onOpenLibrary?: (revision?: string) => void;
}) {
  const [preview, setPreview] = useState<StudioPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [importing, setImporting] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [outcome, setOutcome] = useState('');
  const [installedRevision, setInstalledRevision] = useState<string | null>(null);
  const [links, setLinks] = useState<ReviewedLink[]>([]);

  async function inspect(mode?: 'directory' | ReviewedLink[]) {
    if (busy || importing || installing) return;
    setBusy(true);
    setError('');
    setOutcome('');
    setInstalledRevision(null);
    const review = Array.isArray(mode);
    if (!review) setPreview(null);
    try {
      const previewId = preview?.installId;
      if (review && !previewId) return;
      const result = await window.vtt.previewStudioPackage(review && previewId ? {
        previewId,
        links: mode.map(({ alias, kind, revision, id }) => ({ alias, kind, revision, id })),
      } : mode === 'directory' ? mode : undefined);
      if (!result.ok) setError(result.error.message);
      else {
        setPreview(result.value);
        setLinks(review && result.value ? mode : []);
      }
    } catch {
      setError('Não foi possível abrir a prévia do pacote.');
    } finally {
      setBusy(false);
    }
  }

  async function importDrafts() {
    if (busy || importing || installing || !preview?.importId) return;
    setImporting(true);
    setError('');
    try {
      const result = await window.vtt.importStudioPackage(preview.importId);
      if (!result.ok) { setError(result.error.message); return; }
      setOutcome(String(result.value.created) + ' rascunhos criados · ' + String(result.value.unchanged) + ' entradas idênticas preservadas.');
      setPreview(null);
    } catch {
      setError('Não foi possível importar os rascunhos.');
    } finally {
      setImporting(false);
    }
  }

  async function install() {
    if (busy || importing || installing || !preview?.installId) return;
    setInstalling(true);
    setError('');
    setOutcome('');
    try {
      const response = await window.vtt.installStudioPackage(preview.installId);
      if (!response.ok) { setError(response.error.message); return; }
      if (response.value) {
        setOutcome('Revisão instalada: ' + response.value.title + ' · ' + response.value.version);
        setInstalledRevision(response.value.revision);
        onInstalled(response.value.revision);
      }
    } catch {
      setError('Não foi possível instalar o pacote.');
    } finally {
      setInstalling(false);
    }
  }

  return (
    <section className="stack" style={{ gap: '1rem' }} aria-label="Compendium Studio">
      <div className="import-drop-grid">
        <div className="import-drop-card">
          <h4><Icon name="download" /> Abrir manifesto do pacote</h4>
          <p>Escolha diretamente o arquivo <code>manifest.json</code> de um pacote v2 do Compendium Studio para conferir compatibilidade antes de alterar a campanha.</p>
          <div className="row content-transfer-actions">
            <button type="button" disabled={busy || importing || installing} onClick={() => { void inspect(); }}>
              <Icon name="download" /> {busy ? 'Analisando pacote…' : 'Escolher pacote…'}
            </button>
            {busy && (
              <button type="button" className="secondary" onClick={() => { void window.vtt.cancelStudioPreview(); }}>
                Cancelar
              </button>
            )}
          </div>
        </div>

        <div className="import-drop-card">
          <h4><Icon name="folder" /> Abrir pasta exportada</h4>
          <p>Selecione a pasta <code>projeto_rpg</code> ou a pasta principal de exportação que a contém. O manifesto é localizado automaticamente.</p>
          <button type="button" className="secondary" disabled={busy || importing || installing} onClick={() => { void inspect('directory'); }}>
            <Icon name="folder" /> Escolher pasta…
          </button>
        </div>
      </div>

      {busy && <p role="status" className="hint" style={{ margin: 0 }}>Conferindo arquivos, referências e compatibilidade com o motor de regras…</p>}
      {error && <p role="alert" className="error" style={{ margin: 0 }}>{error}</p>}
      {outcome && (
        <div className="homebrew-created-banner" role="status">
          <span>{outcome}</span>
          {installedRevision && onOpenLibrary && (
            <button type="button" className="small" onClick={() => { onOpenLibrary(installedRevision); }}>
              Abrir em Pacotes →
            </button>
          )}
        </div>
      )}

      {preview && (
        <div className="compendium-card accent" role="region" aria-label="Prévia do pacote">
          <div className="compendium-card-header">
            <h4><Icon name="cubes" /> {preview.title} · {preview.version}</h4>
            <button type="button" className="compendium-card-close" aria-label="Fechar prévia" onClick={() => { setPreview(null); setLinks([]); }}>
              <Icon name="xmark" />
            </button>
          </div>
          {!preview.source && (
            <p className="hint" style={{ margin: 0 }}>Sem módulo de origem: a identidade depende do identificador exportado.</p>
          )}

          <div className="import-metrics" aria-label="Resumo do pacote">
            <div className="import-metric">
              <strong>{preview.records}</strong>
              <span>entradas</span>
            </div>
            <div className="import-metric">
              <strong>{preview.assets}</strong>
              <span>imagens</span>
            </div>
            <div className="import-metric">
              <strong>{preview.dependencies}</strong>
              <span>dependências</span>
            </div>
            <div className="import-metric">
              <strong>{preview.automation}</strong>
              <span>automações</span>
            </div>
          </div>

          <div className="import-preview-split">
            <div className="stack">
              <ul className="content-transfer-list content-transfer-rows">
                {preview.packs.map(pack => (
                  <li key={pack.id} className="import-entry-card">
                    <strong>{pack.title} ({pack.total})</strong>
                    <div className="import-summary-chips">
                      <span className="status-pill published">{pack.schemaCompatible} compatíveis</span>
                      {pack.referenceOnly > 0 && <span className="status-pill neutral">{pack.referenceOnly} referências</span>}
                      {pack.invalid > 0 && <span className="status-pill warning">{pack.invalid} incompatíveis</span>}
                    </div>
                    <span className="hint">{pack.referenceReady} com vínculos resolvidos · {pack.unresolvedRecords} pendentes</span>
                  </li>
                ))}
              </ul>

              {preview.spellRules && (
                <div className="import-entry-card">
                  <strong>Resolução de magias</strong>
                  <span>{preview.spellRules.compiled} compiladas · {preview.spellRules.native} nativas · {preview.spellRules.manual} manuais</span>
                  {!!preview.spellRules.unsupported && (
                    <span className="hint">{preview.spellRules.unsupported} programas ignorados. Confira os avisos abaixo.</span>
                  )}
                  <span className="hint">Só as entradas com vínculos resolvidos ficam disponíveis. O Host aplica uma única resolução por magia.</span>
                </div>
              )}

              {preview.spellCapabilities && (
                <details>
                  <summary>Cobertura da automação de magias</summary>
                  <p className="hint">Programas compilados por conjunto de capacidades. A lista prioriza os programas ignorados.</p>
                  <ul className="content-transfer-list">
                    {preview.spellCapabilities.map(row => (
                      <li key={row.names.join(',')} style={{ overflowWrap: 'anywhere' }}>
                        <strong>{row.compiled} de {row.total}</strong> · {row.names.join(' + ') || 'Capacidades ausentes ou inválidas'}
                      </li>
                    ))}
                  </ul>
                  {preview.spellCapabilities.reduce((sum, row) => sum + row.total, 0) < preview.automation && (
                    <p className="hint">Alguns conjuntos foram omitidos pelo limite da prévia.</p>
                  )}
                </details>
              )}

              {preview.externalDependencies?.length ? (
                <details>
                  <summary>{preview.externalDependencies.length} dependências externas declaradas</summary>
                  <p className="hint">Ative as revisões provedoras antes desta. Entradas dependentes não podem virar rascunhos.</p>
                  <ul className="content-transfer-list">
                    {preview.externalDependencies.map(lock => (
                      <li key={lock.kind + ':' + lock.id}>
                        {lock.namespace} · {lock.revision.slice(0, 8)} · {lock.kind}
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}

              <details>
                <summary>Relatório de conversão de origem</summary>
                <p role="status" className="hint">
                  Relatório de origem: {preview.report.review} revisões · {preview.report.fallback} conversões de referência · {preview.report.skipped} ignoradas · {preview.report.missingDependencies} dependências ausentes · {preview.report.unresolvedLinks} vínculos pendentes · {preview.report.missingImages} imagens ausentes.
                </p>
              </details>

              {preview.warningCount > 0 && (
                <div className="content-error-summary">
                  <strong>{preview.warningCount} avisos de compatibilidade</strong>
                  <ul className="content-transfer-problems">
                    {preview.warnings.map((warning, index) => (
                      <li key={index}><strong>{warning.label}</strong>: {warning.message}</li>
                    ))}
                  </ul>
                  {preview.warningCount > preview.warnings.length && (
                    <p className="hint">Exibindo os primeiros {preview.warnings.length} avisos.</p>
                  )}
                </div>
              )}
            </div>

            <div className="import-action-box">
              {preview.installId && (
                <div className="import-action-option">
                  <strong>Instalar na biblioteca local</strong>
                  <p>Guarda esta revisão na máquina para ativar como livro na mesa ou copiar entradas escolhidas sem lotar o homebrew. A integridade das imagens é verificada na instalação.</p>
                  <button type="button" disabled={busy || importing || installing} onClick={() => { void install(); }}>
                    <Icon name="download" /> {installing ? 'Instalando…' : 'Instalar na biblioteca local'}
                  </button>
                </div>
              )}

              {preview.importId && (
                <div className="import-action-option">
                  <strong>Importar diretamente como rascunhos</strong>
                  <p>Cria rascunhos privados das {preview.importable} entradas com vínculos resolvidos no catálogo homebrew desta campanha. Entradas idênticas são preservadas.</p>
                  <button type="button" className="secondary" disabled={importing || busy || installing} onClick={() => { void importDrafts(); }}>
                    {importing ? 'Importando…' : 'Importar ' + String(preview.importable) + ' como rascunhos'}
                  </button>
                </div>
              )}

              {preview.importLimitExceeded && (
                <p className="hint" style={{ margin: 0 }}>
                  O pacote excede o limite de importação direta como homebrew. Instale na biblioteca local e copie seleções menores.
                </p>
              )}

              {preview.review && (
                <StudioReferenceReview
                  key={preview.installId}
                  review={preview.review}
                  links={links}
                  disabled={busy || importing || installing}
                  apply={next => { void inspect(next); }}
                />
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
