import { useState } from 'react';
import { CONTENT_KIND_LABEL, type ContentRecord } from '../../../../shared/protocol';
import { confirmAction } from '../../store/confirm';
import { Icon } from '../Icon';

export function BatchContentPublish({ records }: { records: ContentRecord[] }) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [outcome, setOutcome] = useState('');
  const drafts = records.filter(record => record.status === 'draft');
  const picked = drafts.filter(record => selected.has(record.id));

  function toggle(id: string) {
    setSelected(previous => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  async function publish() {
    if (busy || !picked.length) return;
    setBusy(true);
    setError('');
    setOutcome('');
    try {
      if (!await confirmAction({
        title: 'Publicar rascunhos selecionados?',
        detail: 'As entradas ficarão disponíveis para todos os jogadores de uma só vez.',
        action: 'Publicar',
      })) return;
      const result = await window.vtt.sendIntent({
        kind: 'content.publish_batch',
        data: {
          entries: picked.map(record => ({ id: record.id, expectedRevision: record.revision })),
        },
      });
      if (!result.ok) setError(result.error.message);
      else if (result.value.status === 'rejected') setError(result.value.message);
      else if (result.value.status === 'applied') {
        setOutcome(picked.length === 1 ? '1 entrada publicada.' : `${picked.length} entradas publicadas.`);
        setSelected(new Set());
      } else setError('Publicação não concluída.');
    } catch {
      setError('Não foi possível publicar as entradas.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="compendium-card" aria-label="Publicar rascunhos em conjunto">
      <p className="hint" style={{ margin: 0 }}>
        Selecione rascunhos interdependentes, como classes, subclasses e magias. Se algum vínculo estiver inválido, nenhuma entrada será publicada.
      </p>
      {drafts.length > 0 ? (
        <>
          <div className="row content-transfer-actions">
            <button type="button" className="secondary small" disabled={busy} onClick={() => { setSelected(new Set(drafts.map(record => record.id))); }}>
              Marcar tudo
            </button>
            <button type="button" className="secondary small" disabled={busy} onClick={() => { setSelected(new Set()); }}>
              Limpar
            </button>
          </div>
          <ul className="json-import-grid">
            {drafts.map(record => (
              <li key={record.id} className="import-entry-card">
                <label className="row content-transfer-check">
                  <input type="checkbox" checked={selected.has(record.id)} disabled={busy} onChange={() => { toggle(record.id); }} />
                  <span className="content-name">{CONTENT_KIND_LABEL[record.kind]}: {record.definition.name}</span>
                </label>
              </li>
            ))}
          </ul>
          <div>
            <button type="button" disabled={!picked.length || busy} onClick={() => { void publish(); }}>
              <Icon name="upload" /> Publicar selecionados ({picked.length})
            </button>
          </div>
        </>
      ) : (
        <div className="compendium-empty-card">
          <strong>Nenhum rascunho pendente</strong>
          <p>Todos os seus conteúdos homebrew já estão publicados, ou nenhum rascunho foi criado ainda.</p>
        </div>
      )}
      {error && <p role="alert" className="error">{error}</p>}
      {outcome && <div className="homebrew-created-banner" role="status"><span>{outcome}</span></div>}
    </section>
  );
}
