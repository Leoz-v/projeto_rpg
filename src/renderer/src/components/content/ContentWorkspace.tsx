import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import type { MonsterBlockView, TableView } from '../../../../shared/ipc';
import type { ContentRecord, Intent } from '../../../../shared/protocol';
import { confirmAction, confirmThen } from '../../store/confirm';
import { TidyItemSheet, TidyNpcSheet } from '../../tidy';
import type { ContentEditorKind } from './content-kinds';
import { fieldLabel } from './labels';
import { type ContentRef, type ContentRefs, withReferences } from './references';
import { SchemaField } from './SchemaForm';
import { issuesByPath, type JsonSchema, type JsonValue } from './schema-form';

/**
 * Formulário gerado do schema na ficha do Tidy (notas 0231 e 0234) e referências
 * disponíveis para os campos de seleção de conteúdo.
 */

async function submit(intent: Intent): Promise<string | null> {
  try {
    const result = await window.vtt.sendIntent(intent);
    if (!result.ok) return result.error.message;
    if (result.value.status === 'rejected') return result.value.message;
    if (result.value.status !== 'applied') return 'Aguardando confirmação do Host.';
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : 'Falha ao enviar a alteração.';
  }
}

/** As entradas que um campo pode citar: as do SRD e as da campanha, inclusive rascunhos (notas 0238 e 0239). */
export function useContentRefs(content: TableView['state']['content'], active: boolean, packageRevision = ''): ContentRefs {
  const [srd, setSrd] = useState<Record<RefKind, ContentRef[]>>({ class: [], spell: [], feat: [], creature: [], item: [], species: [] });
  useEffect(() => {
    if (!active) return;
    let live = true;
    for (const kind of REF_KINDS) {
      void window.vtt.contentTemplates(kind).then(result => { if (live && result.ok) setSrd(current => ({ ...current, [kind]: result.value })); });
    }
    return () => { live = false; };
  }, [active, packageRevision]);
  return useMemo(() => {
    const campaign = (kind: RefKind): ContentRef[] => [...srd[kind], ...Object.values(content ?? {}).filter(record => record.kind === kind)
      .map(record => ({ id: record.definition.id, name: record.definition.name, draft: record.status === 'draft' }))];
    return { classes: campaign('class'), spells: campaign('spell'), feats: campaign('feat'), creatures: campaign('creature'), items: campaign('item'), species: campaign('species') };
  }, [srd, content]);
}

const REF_KINDS = ['class', 'spell', 'feat', 'creature', 'item', 'species'] as const;
type RefKind = typeof REF_KINDS[number];

/** O identificador não se edita: some do formulário, também em cada forma de uma união (os itens). */
function withoutId(node: JsonSchema): JsonSchema {
  const variants = (list: JsonSchema[] | undefined) => list?.map(withoutId);
  return {
    ...node,
    ...(node.properties ? { properties: Object.fromEntries(Object.entries(node.properties).filter(([key]) => key !== 'id')) } : {}),
    ...(node.required ? { required: node.required.filter(key => key !== 'id') } : {}),
    ...(node.oneOf ? { oneOf: variants(node.oneOf) } : {}),
    ...(node.anyOf ? { anyOf: variants(node.anyOf) } : {}),
  };
}

/** Os personagens da mesa que usam a entrada em alguma escolha de construção. */
export function affectedCharacters(state: TableView['state'], definitionId: string): string[] {
  const needle = JSON.stringify(definitionId);
  return Object.values(state.characters).filter(c => JSON.stringify(c.steps).includes(needle)).map(c => c.name);
}

export function ContentSheet({ view, record, editor, refs, onClose }: { view: TableView; record: ContentRecord; editor: ContentEditorKind; refs: ContentRefs; onClose: () => void }) {
  // Só as alterações locais e a revisão em que começaram; sem elas, a tela mostra a versão do Host.
  const [edit, setEdit] = useState<{ value: JsonValue; base: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);
  const draft: JsonValue = edit?.value ?? (record.definition as unknown as JsonValue);
  const dirty = edit !== null && JSON.stringify(edit.value) !== JSON.stringify(record.definition);
  const conflict = dirty && edit.base !== record.revision;
  const change = (value: JsonValue) => { setEdit(current => ({ value, base: current?.base ?? record.revision })); };

  const result = useMemo(() => editor.validate(draft), [editor, draft]);
  const issues = useMemo(() => issuesByPath(result.ok ? [] : result.issues), [result]);
  const root = useMemo(() => withReferences(editor.jsonSchema(), refs), [editor, refs]);
  const form: JsonSchema = useMemo(() => withoutId(root), [root]);
  const idPrefix = `content-${record.id}`;
  const published = record.status === 'published';

  async function run(intent: Intent, after?: () => void) {
    if (pending.current) return;
    pending.current = true; setBusy(true); setError('');
    try {
      const problem = await submit(intent);
      if (problem) setError(problem); else after?.();
    } finally { pending.current = false; setBusy(false); }
  }

  async function save() {
    if (!result.ok || conflict || pending.current) return;
    if (published && record.kind === 'item') {
      // As cópias do item na mesa se ajustam à mecânica nova (nota 0248): o mestre vê o que muda antes.
      const preview = await window.vtt.previewItemEdit({ contentId: record.id, definition: result.payload.definition });
      if (!preview.ok) { setError(preview.error.message); return; }
      if (preview.value.problem) { setError(preview.value.problem); return; }
      const owners = preview.value.owners;
      const list = owners.length > 0
        ? `\n\nCópias que mudam:\n${owners.map(o => `• ${o.owner}: ${o.changes.length > 0 ? o.changes.join('; ') : 'ajustadas'}`).join('\n')}`
        : '\n\nNenhuma cópia na mesa precisa de ajuste.';
      if (!(await confirmAction({ title: 'Salvar a mudança no item publicado?', detail: `Todos na mesa recebem a versão nova, e as fichas são recalculadas.${list}`, action: 'Salvar' }))) return;
    } else if (published) {
      const names = affectedCharacters(view.state, record.definition.id);
      const who = names.length > 0 ? `\n\nPersonagens que usam ${editor.words.this}: ${names.join(', ')}. As fichas serão recalculadas, e escolhas que deixarem de existir voltam como pendentes.` : '';
      if (!(await confirmAction({ title: 'Salvar a mudança no conteúdo publicado?', detail: `Todos na mesa recebem a versão nova.${who}`, action: 'Salvar' }))) return;
    }
    void run({ kind: 'content.update', data: { id: record.id, expectedRevision: edit?.base ?? record.revision, content: result.payload } }, () => { setEdit(null); });
  }

  const panel = <section className="content-editor stack" aria-label={`Editar ${editor.label.toLowerCase()}`}>
    <div className="content-editor-bar row">
      <strong>{published ? 'No compêndio da campanha' : 'Rascunho'} · revisão {record.revision}{dirty ? ' · alterações não salvas' : ''}</strong>
      <button type="button" disabled={busy || !dirty || !result.ok || conflict} onClick={() => { void save(); }}>{busy ? 'Salvando…' : 'Salvar'}</button>
      <button type="button" className="secondary" disabled={busy || !dirty} onClick={() => { setEdit(null); }}>Descartar</button>
      {!published && <button type="button" className="secondary" disabled={busy || dirty || !result.ok}
        title={dirty ? 'Salve antes de publicar' : undefined}
        onClick={() => { confirmThen({ title: 'Publicar esta entrada?', detail: 'Ela entra no compêndio da campanha e fica visível para os jogadores.', action: 'Publicar' }, () => void run({ kind: 'content.publish', data: { id: record.id, expectedRevision: record.revision } })); }}>Publicar</button>}
      {!published && <button type="button" className="secondary danger" disabled={busy}
        onClick={() => { confirmThen({ title: 'Excluir este rascunho?', action: 'Excluir', danger: true }, () => void run({ kind: 'content.remove', data: { id: record.id, expectedRevision: record.revision } }, onClose)); }}>Excluir</button>}
    </div>
    {conflict && <p role="alert" className="error">A entrada mudou no Host. Descarte as alterações para editar a versão atual.</p>}
    {error && <p role="alert" className="error">{error}</p>}
    {!result.ok && <div className="content-error-summary" role="status">
      <p><strong>{result.issues.length === 1 ? '1 problema impede salvar' : `${result.issues.length} problemas impedem salvar`}</strong></p>
      <ul>{result.issues.slice(0, 8).map((issue, i) => {
        const where = issue.path.filter(p => typeof p === 'string').map(p => fieldLabel(p)).join(' › ');
        return <li key={i}><a href={`#${idPrefix}-${issue.path.join('-') || 'root'}`}>{where ? `${where}: ` : ''}{issue.message}</a></li>;
      })}</ul>
    </div>}
    <SchemaField node={form} root={root} value={draft} onChange={change} path={[]} label={editor.label} issues={issues} idPrefix={idPrefix} />
  </section>;

  const close = () => {
    if (dirty) confirmThen({ title: 'Descartar as alterações não salvas?', action: 'Descartar', danger: true }, onClose);
    else onClose();
  };
  if (!editor.project) return <CreaturePreviewSheet definition={result.ok ? result.payload.definition : undefined} panel={panel} isGm onClose={close} />;
  return <TidyItemSheet item={editor.project(draft, refs)} canEdit={false} initialTab="advancement" advancementPanel={panel} onClose={close} />;
}

/** Espera antes de pedir a prévia do bloco: digitar não gera um pedido por tecla. */
const PREVIEW_DELAY_MS = 250;

/**
 * A criatura na ficha de NPC do Tidy (nota 0240): o bloco é montado pelo
 * processo main a partir da definição válida mais recente; com erros, a
 * prévia mantém a última versão válida.
 */
function CreaturePreviewSheet({ definition, panel, isGm, onClose }: { definition: unknown; panel: ReactNode; isGm: boolean; onClose: () => void }) {
  const [block, setBlock] = useState<MonsterBlockView | null>(null);
  useEffect(() => {
    if (definition === undefined) return;
    let live = true;
    const timer = window.setTimeout(() => {
      void window.vtt.previewMonsterBlock(definition).then(next => { if (live && next.ok && next.value) setBlock(next.value); });
    }, PREVIEW_DELAY_MS);
    return () => { live = false; window.clearTimeout(timer); };
  }, [definition]);
  return <TidyNpcSheet block={block} isGm={isGm} editorPanel={panel} onClose={onClose} />;
}
