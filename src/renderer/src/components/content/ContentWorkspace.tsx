import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import type { MonsterBlockView, TableView } from '../../../../shared/ipc';
import type { ContentPayload, ContentRecord, Intent } from '../../../../shared/protocol';
import { confirmAction, confirmThen } from '../../store/confirm';
import { TidyItemSheet, TidyNpcSheet } from '../../tidy';
import type { ContentEditorKind } from './content-kinds';
import { fieldLabel } from './labels';
import { type ContentRef, type ContentRefs, withReferences } from './references';
import { SchemaField } from './SchemaForm';
import { issuesByPath, isObject, type JsonSchema, type JsonValue } from './schema-form';
import { NativeDefinitionFields, NativeDefinitionPreview, supplementalDefinitionFields, definitionGroups, definitionShape, supportsNativeDefinition, type DefinitionTab } from './NativeDefinitionFields';

/**
 * Edição nativa das definições na ficha do Tidy (nota 0341) e referências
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
    const campaign = (kind: RefKind): ContentRef[] => [...new Map([
      ...srd[kind],
      ...Object.values(content ?? {}).filter(record => record.kind === kind)
        .map(record => ({ id: record.definition.id, name: record.definition.name, draft: record.status === 'draft' })),
    ].map(entry => [entry.id,entry])).values()];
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

export function ContentSheet({ view, record, editor, refs, onClose, initialTab = 'details', catalogBase, onCatalogSaved, sourceLabel, sourceImage }: {
  initialTab?: DefinitionTab; view: TableView; record: ContentRecord; editor: ContentEditorKind; refs: ContentRefs; onClose: () => void;
  catalogBase?: ContentPayload; onCatalogSaved?: () => void; sourceLabel?: string; sourceImage?: string | undefined;
}) {
  // Só as alterações locais e a revisão em que começaram; sem elas, a tela mostra a versão do Host.
  const [edit, setEdit] = useState<{ value: JsonValue; base: number; artwork?: string|null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);
  const [selectedTab, setSelectedTab] = useState<{ id: DefinitionTab; request: number }>();
  const draft: JsonValue = edit?.value ?? (record.definition as unknown as JsonValue);
  const artwork = edit?.artwork === undefined ? record.artwork : edit.artwork ?? undefined;
  const definitionDirty = edit !== null && JSON.stringify(edit.value) !== JSON.stringify(record.definition);
  const dirty = definitionDirty || artwork !== record.artwork;
  const conflict = edit !== null && dirty && edit.base !== record.revision;
  const change = (value: JsonValue) => { if (!pending.current && !conflict) setEdit(current => ({ ...current, value, base: current?.base ?? record.revision })); };
  const stageArtwork = (hash: string|null) => { setEdit(current => ({value:current?.value ?? record.definition as unknown as JsonValue,base:current?.base ?? record.revision,artwork:hash})); };
  async function chooseArtwork() {
    if (pending.current || conflict) return;
    pending.current = true; setBusy(true); setError('');
    try {
      const picked = await window.vtt.importAsset();
      if (!picked.ok) { setError(picked.error.message); return; }
      if (!picked.value) return;
      if (!picked.value.mime.startsWith('image/')) { setError('Escolha um arquivo de imagem.'); return; }
      stageArtwork(picked.value.sha256);
    } catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)); }
    finally { pending.current = false; setBusy(false); }
  }

  const result = useMemo(() => editor.validate(draft), [editor, draft]);
  const issues = useMemo(() => issuesByPath(result.ok ? [] : result.issues), [result]);
  const root = useMemo(() => withReferences(editor.jsonSchema(), refs), [editor, refs]);
  const form: JsonSchema = useMemo(() => withoutId(root), [root]);
  const idPrefix = `content-${record.id}`;
  const published = record.status === 'published';
  const native = supportsNativeDefinition(record.kind);
  const object = isObject(draft) ? draft : {};
  const groups = definitionGroups(record.kind, definitionShape(root, draft));
  const tabFor = (path: readonly PropertyKey[]): DefinitionTab =>
    path[0] === 'name' ? 'description' : groups.find(group => group.fields.includes(String(path[0])))?.tab ?? 'details';

  async function run(intent: Intent, after?: () => void) {
    if (pending.current) return;
    pending.current = true; setBusy(true); setError('');
    try {
      const problem = await submit(intent);
      if (problem) setError(problem); else after?.();
    } finally { pending.current = false; setBusy(false); }
  }

  async function save() {
    if (!result.ok || conflict || pending.current || !dirty || !edit) return;
    // A prévia e a confirmação também pertencem à mesma operação: nenhum
    // segundo clique ou edição local pode substituir a definição confirmada.
    pending.current = true; setBusy(true); setError('');
    try {
      if (published && !definitionDirty) {
        if (!(await confirmAction({title:'Salvar a arte publicada?',detail:'Todos na mesa recebem a nova imagem; as regras não mudam.',action:'Salvar'}))) return;
      } else if (published && record.kind === 'item') {
        // As cópias do item na mesa se ajustam à mecânica nova (nota 0248): o mestre vê o que muda antes.
        const preview = await window.vtt.previewItemEdit(catalogBase ? { sourceItemId: record.definition.id, definition: result.payload.definition } : { contentId: record.id, definition: result.payload.definition });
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
      const artworkPatch=edit.artwork===undefined?{}:{artwork:edit.artwork};
      const problem = await submit(catalogBase ? {kind:'content.override',data:{expected:catalogBase,content:result.payload,...artworkPatch}} :
        { kind: 'content.update', data: { id: record.id, expectedRevision: edit.base, content: result.payload, ...artworkPatch } });
      if (problem) setError(problem); else {setEdit(null); if(catalogBase)onCatalogSaved?.();}
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Falha ao salvar a definição.');
    } finally { pending.current = false; setBusy(false); }
  }

  const controls = <>
    <div className="content-editor-bar row">
      <strong>{catalogBase ? 'Edição local da entrada original' : published ? 'No compêndio da campanha' : 'Rascunho'}{catalogBase ? '' : ' · revisão '+String(record.revision)}{dirty ? ' · alterações não salvas' : ''}</strong>
      <button type="button" className={native ? "button button-primary" : undefined} disabled={busy || !dirty || !result.ok || conflict} onClick={() => { void save(); }}>{busy ? 'Salvando…' : 'Salvar'}</button>
      <button type="button" className={native ? "button button-secondary" : "secondary"} disabled={busy || !dirty} onClick={() => { setEdit(null); }}>Descartar</button>
      {!published && <button type="button" className={native ? "button button-secondary" : "secondary"} disabled={busy || dirty || !result.ok}
        title={dirty ? 'Salve antes de publicar' : undefined}
        onClick={() => { confirmThen({ title: 'Publicar esta entrada?', detail: 'Ela entra no compêndio da campanha e fica visível para os jogadores.', action: 'Publicar' }, () => void run({ kind: 'content.publish', data: { id: record.id, expectedRevision: record.revision } })); }}>Publicar</button>}
      {!published && <button type="button" className={native ? "button button-secondary danger" : "secondary danger"} disabled={busy}
        onClick={() => { confirmThen({ title: 'Excluir este rascunho?', action: 'Excluir', danger: true }, () => void run({ kind: 'content.remove', data: { id: record.id, expectedRevision: record.revision } }, onClose)); }}>Excluir</button>}
    </div>
    {conflict && <p role="alert" className="error">A entrada mudou no Host. Descarte as alterações para editar a versão atual.</p>}
    {error && <p role="alert" className="error">{error}</p>}
    {!result.ok && <div className="content-error-summary" role="status">
      <p><strong>{result.issues.length === 1 ? '1 problema impede salvar' : `${result.issues.length} problemas impedem salvar`}</strong></p>
      <ul>{result.issues.slice(0, 8).map((issue, i) => {
        const where = issue.path.map(p => typeof p === 'number' ? 'Item ' + String(p + 1) : fieldLabel(String(p))).join(' › ');
        return <li key={i}>{native ? <button type="button" className="link" onClick={() => { setSelectedTab(current => ({ id: tabFor(issue.path), request: (current?.request ?? 0) + 1 })); }}>{where ? `${where}: ` : ''}{issue.message}</button> : <a href={`#${idPrefix}-${issue.path.join('-') || 'root'}`}>{where ? `${where}: ` : ''}{issue.message}</a>}</li>;
      })}</ul>
    </div>}
  </>;
  const panel = <section className="content-editor stack" aria-label={`Editar ${editor.label.toLowerCase()}`}>
    {controls}
    <SchemaField node={form} root={root} value={draft} onChange={change} path={[]} label={editor.label} issues={issues} idPrefix={idPrefix} />
  </section>;

  const close = () => {
    if (pending.current) return;
    if (dirty) confirmThen({ title: 'Descartar as alterações não salvas?', action: 'Descartar', danger: true }, onClose);
    else onClose();
  };
  if (!editor.project) return <CreaturePreviewSheet definition={result.ok ? result.payload.definition : undefined} panel={panel} isGm onClose={close} />;
  if (!native) return <TidyItemSheet item={editor.project(draft, refs)} canEdit={false} initialTab="advancement" advancementPanel={panel} onClose={close} />;
  const projected = editor.project(result.ok || record.kind === 'spell' ? draft : record.definition as unknown as JsonValue, refs);
  const item = { ...projected, id: record.id, name: typeof object.name === 'string' ? object.name : projected.name,
    ...(typeof object.description === 'string' ? { description: object.description } : {}),
    ...(artwork ? {image:'vtt-asset://'+artwork} : sourceImage ? {image:sourceImage} : {}),
    ...(record.kind === 'spell' ? { spellHeader: { ...projected.spellHeader, publication: sourceLabel ?? (record.origin?.kind==='srd'?'SRD 5.2.1 · Editado na campanha':record.origin?.kind==='studio'?record.origin.title+' · Editado na campanha':record.definition.id.startsWith('homebrew_cst_')?'Importado':record.status === 'published' ? 'Homebrew' : 'Homebrew · Rascunho') } } : {}) };
  const tabs: DefinitionTab[] = ['description', 'details', 'activities', 'advancement', 'effects'];
  const activeTabs = tabs.filter(tab => tab === 'description' || tab === 'details' || (record.kind === 'spell' && tab === 'effects') || groups.some(group => group.tab === tab));
  const fields = {kind: record.kind, root, draft, change, disabled: busy || conflict, issues, idPrefix};
  const size = (key: string): number => Array.isArray(object[key]) ? object[key].length : 0;
  const levelGrants = Array.isArray(object.levels) ? object.levels.reduce<number>((total, row) => total + (isObject(row) && Array.isArray(row.grants) ? row.grants.length : 0), 0) : 0;
  const counts = { advancement: levelGrants + size('grants') + size('startingGrants') + size('multiclassGrants'),
    activities: size('resolution') + size('activities') + ['reaction', 'use', 'casting', 'summon', 'shape'].filter(key => object[key] !== undefined).length,
    effects: record.kind === 'spell' ? item.effects?.length ?? 0 : size('effects') };
  const nameError = issues.get('name')?.join(' · ');
  return <TidyItemSheet item={item} initialTab={initialTab} onClose={close} nativeDefinitionEditor={{
    label: `Editar ${editor.label.toLowerCase()}`, controls: <div className="content-editor native-definition-controls">{controls}</div>,
    artworkControls:<div className="flexcol">
      <button type="button" className="button button-secondary" disabled={fields.disabled} onClick={()=>{void chooseArtwork();}}>{artwork?'Trocar arte':'Escolher arte'}</button>
      {artwork&&<button type="button" className="button button-secondary" disabled={fields.disabled} onClick={()=>{stageArtwork(null);}}>Remover arte própria</button>}
    </div>,
    ...(record.kind === 'spell' ? { onChooseArtwork: () => { if (!fields.disabled) void chooseArtwork(); } } : {}),
    disabled: fields.disabled, name: typeof object.name === 'string' ? object.name : '', counts,
    ...(nameError ? { nameError } : {}),
    onNameChange: name => { if (!fields.disabled) change({...object, name}); },
    panels: Object.fromEntries(activeTabs.map(tab=>[tab,<NativeDefinitionFields {...fields} tab={tab}/>])),
    previews: Object.fromEntries(activeTabs.filter(tab=>tab !== 'description' && !(record.kind === 'spell' && tab === 'effects')).map(tab=>[tab,<NativeDefinitionPreview kind={record.kind} root={root} draft={draft} tab={tab} include={tab === 'details' ? supplementalDefinitionFields(record.kind) : undefined}/>])),
    ...(selectedTab ? { selectedTab } : {}),
  }} />;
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
