import { useState } from 'react';
import type { StudioPreview } from '../../../../shared/compendium-studio';
import { SidebarSection } from '../SidebarSection';
import { StudioReferenceReview, type ReviewedLink } from './StudioReferenceReview';

export function StudioPackagePreview({ onInstalled }: { onInstalled: () => void }) {
  const [preview, setPreview] = useState<StudioPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [importing, setImporting] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [outcome, setOutcome] = useState('');
  const [links, setLinks] = useState<ReviewedLink[]>([]);

  async function inspect(mode?: 'directory' | ReviewedLink[]) {
    if (busy || importing || installing) return;
    setBusy(true);
    setError('');
    setOutcome('');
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
    } finally { setBusy(false); }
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
    } finally { setImporting(false); }
  }

  async function install() {
    if (busy || importing || installing || !preview?.installId) return;
    setInstalling(true); setError(''); setOutcome('');
    try {
      const response = await window.vtt.installStudioPackage(preview.installId);
      if (!response.ok) { setError(response.error.message); return; }
      if (response.value) {
        setOutcome('Revisão instalada: ' + response.value.title + ' · ' + response.value.version);
        onInstalled();
      }
    } catch { setError('Não foi possível instalar o pacote.'); }
    finally { setInstalling(false); }
  }

  return <SidebarSection id="studio-package-preview" title="Compendium Studio" className="panel content-kind">
    <div className="stack">
      <p className="hint">Abra o manifest.json ou escolha a pasta projeto_rpg ou a pasta de exportação que a contém. A prévia não altera a campanha.</p>
      <div className="row content-transfer-actions">
        <button type="button" className="secondary" disabled={busy || importing || installing} onClick={() => { void inspect(); }}>
          {busy ? 'Analisando pacote…' : 'Escolher pacote…'}
        </button>
        {!busy && <button type="button" className="secondary" disabled={importing || installing}
          onClick={() => { void inspect('directory'); }}>Escolher pasta…</button>}
        {busy && <button type="button" className="secondary" onClick={() => { void window.vtt.cancelStudioPreview(); }}>Cancelar</button>}
      </div>
      {busy && <p role="status" className="hint">Conferindo arquivos e compatibilidade com o motor de regras.</p>}
      {error && <p role="alert" className="error">{error}</p>}
      {outcome && <p role="status">{outcome}</p>}
      {preview && <div className="stack" role="region" aria-label="Prévia do pacote">
        <strong>{preview.title} · {preview.version}</strong>
        {!preview.source && <p className="hint">Sem módulo de origem: a identidade depende do identificador exportado.</p>}
        <p className="hint">{preview.records} entradas · {preview.assets} imagens · {preview.dependencies} dependências · {preview.automation} programas de automação</p>
        <ul className="content-transfer-list content-transfer-rows">
          {preview.packs.map(pack => <li key={pack.id} className="stack content-transfer-row">
            <strong>{pack.title} ({pack.total})</strong>
            <span className="hint">{pack.schemaCompatible} compatíveis com o schema · {pack.referenceOnly} referências · {pack.invalid} incompatíveis</span>
            <span className="hint">{pack.referenceReady} com vínculos resolvidos · {pack.unresolvedRecords} com vínculos pendentes</span>
          </li>)}
        </ul>
        {preview.spellRules && <div className="stack">
          <strong>Resolução de magias</strong>
          <span>{preview.spellRules.compiled} compiladas · {preview.spellRules.native} nativas · {preview.spellRules.manual} manuais</span>
          {!!preview.spellRules.unsupported && <span className="hint">{preview.spellRules.unsupported} programas ignorados. Confira os avisos abaixo.</span>}
          <span className="hint">Só as entradas com vínculos resolvidos ficam disponíveis. O Host aplica uma única resolução por magia.</span>
        </div>}
        <p className="hint">A integridade das imagens é verificada na instalação.</p>
        {preview.spellCapabilities && <details>
          <summary>Cobertura da automação de magias</summary>
          <p className="hint">Programas compilados por conjunto de capacidades. A lista prioriza os programas ignorados.</p>
          <ul className="content-transfer-list">
            {preview.spellCapabilities.map(row => <li key={row.names.join(',')} style={{ overflowWrap: 'anywhere' }}>
              <strong>{row.compiled} de {row.total}</strong> · {row.names.join(' + ') || 'Capacidades ausentes ou inválidas'}
            </li>)}
          </ul>
          {preview.spellCapabilities.reduce((sum, row) => sum + row.total, 0) < preview.automation &&
            <p className="hint">Alguns conjuntos foram omitidos pelo limite da prévia.</p>}
        </details>}
        {preview.review && <StudioReferenceReview key={preview.installId} review={preview.review} links={links}
          disabled={busy || importing || installing} apply={next => { void inspect(next); }} />}
        {preview.externalDependencies?.length ? <details>
          <summary>{preview.externalDependencies.length} dependências externas declaradas</summary>
          <p className="hint">Ative as revisões provedoras antes desta. Entradas dependentes não podem virar rascunhos.</p>
          <ul className="content-transfer-list">{preview.externalDependencies.map(lock => <li key={lock.kind + ':' + lock.id}>
            {lock.namespace} · {lock.revision.slice(0, 8)} · {lock.kind}
          </li>)}</ul>
        </details> : null}
        <p role="status" className="hint">Relatório de origem: {preview.report.review} revisões · {preview.report.fallback} conversões de referência · {preview.report.skipped} ignoradas · {preview.report.missingDependencies} dependências ausentes · {preview.report.unresolvedLinks} vínculos pendentes · {preview.report.missingImages} imagens ausentes.</p>
        {preview.importLimitExceeded && <p className="hint">O pacote excede o limite de importação homebrew. Instale a revisão na biblioteca e copie seleções menores.</p>}
        {preview.installId && <button type="button" className="secondary" disabled={busy || importing || installing} onClick={() => { void install(); }}>
          {installing ? 'Instalando…' : 'Instalar na biblioteca local'}
        </button>}
        {preview.importId && <div className="stack">
          <p className="hint">Só as {preview.importable} entradas com vínculos resolvidos serão importadas. Entradas idênticas são preservadas; conflitos impedem a importação inteira.</p>
          <button type="button" disabled={importing || busy || installing} onClick={() => { void importDrafts(); }}>
            {importing ? 'Importando…' : 'Importar ' + String(preview.importable) + ' como rascunhos'}
          </button>
        </div>}
        {preview.warningCount > 0 && <div className="content-error-summary">
          <strong>{preview.warningCount} avisos de compatibilidade</strong>
          <ul className="content-transfer-problems">{preview.warnings.map((warning, index) => <li key={index}><strong>{warning.label}</strong>: {warning.message}</li>)}</ul>
          {preview.warningCount > preview.warnings.length && <p className="hint">Exibindo os primeiros {preview.warnings.length} avisos.</p>}
        </div>}
      </div>}
    </div>
  </SidebarSection>;
}
