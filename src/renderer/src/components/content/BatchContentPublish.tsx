import { useState } from 'react';
import { CONTENT_KIND_LABEL, type ContentRecord } from '../../../../shared/protocol';
import { confirmAction } from '../../store/confirm';
import { SidebarSection } from '../SidebarSection';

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
      if (!await confirmAction({ title: 'Publicar rascunhos selecionados?', detail: 'As entradas ficarão disponíveis para todos os jogadores de uma só vez.', action: 'Publicar' })) return;
      const result = await window.vtt.sendIntent({ kind: 'content.publish_batch', data: {
        entries: picked.map(record => ({ id: record.id, expectedRevision: record.revision })),
      } });
      if (!result.ok) setError(result.error.message);
      else if (result.value.status === 'rejected') setError(result.value.message);
      else if (result.value.status === 'applied') {
        setOutcome(String(picked.length) + ' entradas publicadas.');
        setSelected(new Set());
      } else setError('Publicação não concluída.');
    } catch { setError('Não foi possível publicar as entradas.'); }
    finally { setBusy(false); }
  }
  if (!drafts.length && !outcome) return null;
  return <SidebarSection id="batch-content-publish" title="Publicar rascunhos em conjunto" defaultOpen={false} className="panel content-kind">
    <div className="stack">
      <p className="hint">Selecione entradas interdependentes, como classes e suas magias. Se um vínculo estiver inválido, nenhuma será publicada.</p>
      {drafts.length > 0 && <>
        <div className="row content-transfer-actions">
          <button type="button" className="secondary small" disabled={busy} onClick={() => { setSelected(new Set(drafts.map(record => record.id))); }}>Marcar tudo</button>
          <button type="button" className="secondary small" disabled={busy} onClick={() => { setSelected(new Set()); }}>Limpar</button>
        </div>
        <ul className="content-transfer-list">{drafts.map(record => <li key={record.id} className="content-transfer-row">
          <label className="row content-transfer-check"><input type="checkbox" checked={selected.has(record.id)} disabled={busy} onChange={() => { toggle(record.id); }} />
            <span>{CONTENT_KIND_LABEL[record.kind]}: {record.definition.name}</span>
          </label>
        </li>)}</ul>
        <button type="button" disabled={!picked.length || busy} onClick={() => { void publish(); }}>Publicar selecionados ({picked.length})</button>
      </>}
      {error && <p role="alert" className="error">{error}</p>}
      {outcome && <p role="status">{outcome}</p>}
    </div>
  </SidebarSection>;
}
