import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { TableView } from '../../../../shared/ipc';
import { useTable, tableSnapshot } from '../../store/table';
import { confirmAction } from '../../store/confirm';
import { ContentSheet, useContentRefs } from './ContentWorkspace';
import { newContentId, SPELL_EDITOR } from './content-kinds';

/** References keep the actor's grant and effective level intact. Only the GM
 * may open the actual campaign definition or make an explicitly separate copy. */
export function SpellReferenceDefinitionActions({ spellId }: { spellId: string }) {
  const table = useTable();
  if (table.status !== 'table' || table.view.info.role !== 'gm') return null;
  const { view } = table;
  return <SpellDefinitionAccess key={JSON.stringify([view.state.campaign.id, view.info.playerId, spellId])} view={view} spellId={spellId}/>;
}

function SpellDefinitionAccess({ view, spellId }: { view: TableView; spellId: string }) {
  const [target, setTarget] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);
  const records = Object.values(view.state.content ?? {});
  const source = records.find(row => row.kind === 'spell' && row.definition.id === spellId && row.status === 'published');
  const selected = target ? records.find(row => row.kind === 'spell' && row.definition.id === target) : undefined;
  const refs = useContentRefs(view.state.content, selected !== undefined);
  const stillGm = () => {
    const table = tableSnapshot();
    return table.status === 'table' && table.view.info.role === 'gm' &&
      table.view.state.campaign.id === view.state.campaign.id && table.view.info.playerId === view.info.playerId;
  };

  async function copy() {
    if (pending.current || !stillGm()) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      if (!await confirmAction({
        title: 'Criar uma cópia editável da magia?',
        detail: 'Cria um rascunho separado. A magia original e as concessões das fichas não mudam. Publique e conceda a cópia quando estiver pronta.',
        action: 'Criar cópia',
      }) || !stillGm()) return;
      const result = await window.vtt.contentTemplate({ kind: 'spell', id: spellId });
      if (!result.ok) { setError(result.error.message); return; }
      if (result.value?.kind !== 'spell') { setError('Definição de magia indisponível para copiar.'); return; }
      const id = newContentId();
      if (!stillGm()) return;
      const created = await window.vtt.sendIntent({ kind: 'content.create', data: { content: {
        kind: 'spell', definition: { ...result.value.definition, id, name: result.value.definition.name + ' (cópia)' },
      } } });
      if (!created.ok) { setError(created.error.message); return; }
      if (created.value.status !== 'applied') {
        setError(created.value.status === 'rejected' ? created.value.message : 'Aguardando confirmação do Host.');
        return;
      }
      if (stillGm()) setTarget(id);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Falha ao criar a cópia.'); }
    finally { pending.current = false; setBusy(false); }
  }

  return <section className="tidy-item-reference-editor" aria-label="Definição da magia">
    <button type="button" className="button button-secondary" disabled={busy || target !== undefined}
      onClick={() => { if (source) setTarget(source.definition.id); else void copy(); }}>
      {source ? 'Editar definição da campanha' : 'Criar cópia editável'}
    </button>
    <p className="hint">{source ? 'Alterações na definição publicada afetam todos que usam esta magia.' :
      'A definição do catálogo é somente leitura. A cópia é um rascunho separado.'}</p>
    {error && <p role="alert" className="error">{error}</p>}
    {target && !selected && <><p role="status">Aguardando a definição do Host.</p><button type="button" className="button button-secondary" onClick={()=>{ setTarget(undefined); }}>Fechar</button></>}
    {selected && createPortal(<ContentSheet key={selected.id} view={view} record={selected} editor={SPELL_EDITOR} refs={refs}
      onClose={() => { setTarget(undefined); }}/>, document.body)}
  </section>;
}
