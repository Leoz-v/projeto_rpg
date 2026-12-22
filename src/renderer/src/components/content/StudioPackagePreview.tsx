import { useState } from 'react';
import type { StudioPreview } from '../../../../shared/compendium-studio';
import { SidebarSection } from '../SidebarSection';

export function StudioPackagePreview() {
  const [preview, setPreview] = useState<StudioPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function inspect() {
    if (busy) return;
    setBusy(true);
    setError('');
    setPreview(null);
    try {
      const result = await window.vtt.previewStudioPackage();
      if (!result.ok) setError(result.error.message);
      else setPreview(result.value);
    } catch {
      setError('Não foi possível abrir a prévia do pacote.');
    } finally { setBusy(false); }
  }

  return <SidebarSection id="studio-package-preview" title="Compendium Studio" className="panel content-kind">
    <div className="stack">
      <p className="hint">Abra o manifest.json da pasta projeto_rpg exportada pelo Compendium Studio. Esta prévia não importa nem publica entradas.</p>
      <div className="row content-transfer-actions">
        <button type="button" className="secondary" disabled={busy} onClick={() => { void inspect(); }}>
          {busy ? 'Analisando pacote…' : 'Escolher pacote…'}
        </button>
        {busy && <button type="button" className="secondary" onClick={() => { void window.vtt.cancelStudioPreview(); }}>Cancelar</button>}
      </div>
      {busy && <p role="status" className="hint">Conferindo arquivos e compatibilidade com o motor de regras.</p>}
      {error && <p role="alert" className="error">{error}</p>}
      {preview && <div className="stack" role="region" aria-label="Prévia do pacote">
        <strong>{preview.title} · {preview.version}</strong>
        <p className="hint">{preview.records} entradas · {preview.assets} imagens · {preview.dependencies} dependências · {preview.automation} programas de automação</p>
        <ul className="content-transfer-list content-transfer-rows">
          {preview.packs.map(pack => <li key={pack.id} className="stack content-transfer-row">
            <strong>{pack.title} ({pack.total})</strong>
            <span className="hint">{pack.schemaCompatible} compatíveis com o schema · {pack.referenceOnly} referências · {pack.invalid} incompatíveis</span>
          </li>)}
        </ul>
        <p className="hint">A compatibilidade de schema não confirma vínculos, execução de regras ou integridade das imagens. As automações ainda não são executadas.</p>
        <p role="status" className="hint">Relatório de origem: {preview.report.review} revisões · {preview.report.fallback} conversões de referência · {preview.report.skipped} ignoradas · {preview.report.missingDependencies} dependências ausentes · {preview.report.unresolvedLinks} vínculos pendentes · {preview.report.missingImages} imagens ausentes.</p>
        {preview.warningCount > 0 && <div className="content-error-summary">
          <strong>{preview.warningCount} avisos de compatibilidade</strong>
          <ul className="content-transfer-problems">{preview.warnings.map((warning, index) => <li key={index}><strong>{warning.label}</strong>: {warning.message}</li>)}</ul>
          {preview.warningCount > preview.warnings.length && <p className="hint">Exibindo os primeiros {preview.warnings.length} avisos.</p>}
        </div>}
      </div>}
    </div>
  </SidebarSection>;
}
