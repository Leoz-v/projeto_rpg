import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { COMPENDIUM_QUERY_LIMIT, type CompendiumEntry } from '../../../../shared/compendium-browser';
import type { StudioLibraryDetail } from '../../../../shared/compendium-studio';
import type { MonsterBlockView, TableView } from '../../../../shared/ipc';
import type { ContentKind, ContentPayload } from '../../../../shared/protocol';
import { TidyItemSheet, TidyNpcSheet, TidySettingsScope, itemSheetChatMessage, type TidyItemSheetData } from '../../tidy';
import { contentEditorOf } from './content-kinds';
import { sendIntent } from '../../store/table';
import { useContentRefs } from './ContentWorkspace';
import { isObject, type JsonValue } from './schema-form';
import { NativeDefinitionPreview, supplementalDefinitionFields, definitionGroups, definitionShape } from './NativeDefinitionFields';
import { withReferences } from './references';
import { CatalogDefinitionActions } from './CatalogDefinitionActions';
import type { TidyItemSheetProps } from '../../tidy';
import { spellChatMessage } from '../../tidy/quadrone/spellbook';

export type SheetTarget =
  | { origin: 'compendium'; entry: CompendiumEntry }
  | { origin: 'studio'; detail: StudioLibraryDetail };

const STUDIO_COLLECTION_KIND: Record<string, { label: string; icon: string }> = {
  journals: { label: 'Diário', icon: 'fas fa-book-open' },
  tables: { label: 'Tabela', icon: 'fas fa-dice-d20' },
  actors: { label: 'Ator de referência', icon: 'fas fa-user' },
  features: { label: 'Característica', icon: 'fas fa-star' },
  references: { label: 'Referência', icon: 'fas fa-scroll' },
  folders: { label: 'Pasta', icon: 'fas fa-folder' },
};

function fallbackItemSheet(entry: CompendiumEntry): TidyItemSheetData {
  const details: Record<string, string | number | boolean | undefined> = {};
  if (entry.facts.length > 0) details.Resumo = entry.facts.join(' · ');
  const parts = [
    entry.description ?? '',
    ...(entry.notes ?? []).map(note => `${note.title}\n${note.text}`),
  ].filter(Boolean);
  return {
    id: entry.id,
    name: entry.name,
    subtype: 'loot',
    customKind: { label: entry.kind, icon: 'fas fa-book-open' },
    ...(entry.image ? { image: entry.image } : {}),
    ...(parts.length > 0 ? { description: parts.join('\n\n') } : {}),
    details,
  };
}

function studioReferenceSheet(detail: StudioLibraryDetail): TidyItemSheetData {
  const customKind = STUDIO_COLLECTION_KIND[detail.collection] ?? { label: 'Referência', icon: 'fas fa-scroll' };
  const details: Record<string, string | number | boolean | undefined> = {
    Origem: detail.sourcePack,
    ...(detail.facts.length > 0 ? { Resumo: detail.facts.join(' · ') } : {}),
  };
  const parts = [
    detail.referenceNote ?? '',
    ...(detail.mechanics?.length ? [detail.mechanics.join('\n')] : []),
    ...detail.sections.map(section => section.text ? `${section.title}\n${section.text}` : section.title),
  ].filter(Boolean);
  const image = detail.artwork
    ? 'vtt-asset://' + detail.artwork
    : detail.token
      ? 'vtt-asset://' + detail.token
      : undefined;
  return {
    id: detail.id,
    name: detail.name,
    subtype: 'feat',
    customKind,
    ...(image ? { image } : {}),
    ...(parts.length > 0 ? { description: parts.join('\n\n') } : {}),
    details,
  };
}

type LoadedSheet =
  | { kind: 'loading' }
  | { kind: 'npc'; block: MonsterBlockView | null }
  | { kind: 'item'; data: TidyItemSheetData; payload?: ContentPayload };

export function projectPayload(
  payload: ContentPayload,
  image: string | undefined,
  refs: ReturnType<typeof useContentRefs>,
): TidyItemSheetData | null {
  const editor = contentEditorOf(payload.kind);
  if (!editor?.project) return null;
  const projected = editor.project(payload.definition as unknown as JsonValue, refs);
  return image && !projected.image ? { ...projected, image } : projected;
}

/** A spell shared from the catalog uses the same metadata and alternative
 * description as the actor spellbooks. It never spends an actor resource. */
export function compendiumSheetChatMessage(item: TidyItemSheetData): string {
  if (item.subtype !== 'spell') return itemSheetChatMessage(item);
  const d = item.details;
  return spellChatMessage({name:item.name,level:typeof d?.level==='number'?d.level:undefined}, {
    ...(typeof d?.castingTime==='string'?{castingTime:d.castingTime}:{}),
    ...(typeof d?.range==='string'?{range:d.range}:{}),
    ...(typeof d?.components==='string'?{components:d.components}:{}),
    ...(typeof d?.school==='string'?{school:d.school}:{}),
    ...(typeof d?.duration==='string'?{duration:d.duration}:{}),
    concentration: d?.concentration === true,
    ritual: d?.ritual === true,
    ...(item.chatDescription!==undefined?{chatDescription:item.chatDescription}:{}),
  },item.description);
}

export function nativeReferencePreview(payload: ContentPayload | undefined, refs: ReturnType<typeof useContentRefs>): TidyItemSheetProps['definitionPreview'] {
  if (!payload) return undefined;
  const editor = contentEditorOf(payload.kind);
  if (!editor) return undefined;
  const draft = payload.definition as unknown as JsonValue;
  if (!isObject(draft)) return undefined;
  const root = withReferences(editor.jsonSchema(), refs);
  const groups = definitionGroups(payload.kind, definitionShape(root, draft));
  const size = (key: string) => Array.isArray(draft[key]) ? draft[key].length : 0;
  const previews: NonNullable<NonNullable<TidyItemSheetProps['definitionPreview']>['previews']> = {};
  const counts: NonNullable<NonNullable<TidyItemSheetProps['definitionPreview']>['counts']> = {};
  for (const tab of ['advancement','activities','effects'] as const) {
    // Spell references use the same native effect-row projection as owned spells.
    if (payload.kind === 'spell' && tab === 'effects') continue;
    if (!groups.some(group => group.tab === tab)) continue;
    previews[tab] = <NativeDefinitionPreview kind={payload.kind} root={root} draft={draft} tab={tab}/>;
    if (tab === 'advancement') {
      const levels = Array.isArray(draft.levels) ? draft.levels.reduce<number>((total,row)=>total+(isObject(row)&&Array.isArray(row.grants)?row.grants.length:0),0) : 0;
      counts.advancement = levels + size('grants') + size('startingGrants') + size('multiclassGrants');
    } else if (tab === 'effects') counts.effects = size('effects');
    else if (payload.kind === 'spell') counts.activities = size('resolution') + ['reaction','summon','shape'].filter(key=>draft[key]!==undefined).length;
    else counts.activities = size('activities') + ['use','casting','summon'].filter(key=>draft[key]!==undefined).length;
  }
  const include = supplementalDefinitionFields(payload.kind);
  if (include.length) previews.details = <NativeDefinitionPreview kind={payload.kind} root={root} draft={draft} tab="details" include={include}/>;
  if (Object.keys(previews).length) return {previews, counts};
  return undefined;
}

/**
 * Abre qualquer entrada do Compêndio (Biblioteca ou pacote do Studio) na ficha
 * real do Tidy correspondente (NPC para criaturas; Item/Magia/Classe/etc. para demais tipos).
 */
export function CompendiumEntrySheet({
  view,
  target,
  onClose,
}: {
  view: TableView;
  target: SheetTarget;
  onClose: () => void;
}) {
  const isGm = view.info.role === 'gm';
  const refs = useContentRefs(
    view.state.content,
    true,
    (view.state.compendiumPackages ?? []).map(pkg => pkg.revision).join(','),
  );
  const [loaded, setLoaded] = useState<LoadedSheet>({ kind: 'loading' });

  useEffect(() => {
    let live = true;
    async function load() {
      if (target.origin === 'studio') {
        const { detail } = target;
        const image = detail.artwork ? 'vtt-asset://' + detail.artwork : detail.token ? 'vtt-asset://' + detail.token : undefined;
        if (detail.payload?.kind === 'creature') {
          const response = await window.vtt.previewMonsterBlock(detail.payload.definition);
          if (!live) return;
          const block = response.ok ? response.value : null;
          const decorated = block
            ? {
                ...block,
                ...(detail.artwork ? { artwork: detail.artwork } : {}),
                ...(detail.token ? { tokenArtwork: detail.token } : {}),
              }
            : null;
          setLoaded({ kind: 'npc', block: decorated });
          return;
        }
        if (detail.payload) {
          const projected = projectPayload(detail.payload, image, refs);
          if (projected) {
            if (live) setLoaded({ kind: 'item', data: projected, payload: detail.payload });
            return;
          }
        }
        if (live) setLoaded({ kind: 'item', data: studioReferenceSheet(detail) });
        return;
      }

      const { entry } = target;
      const contentKind: ContentKind | undefined = entry.contentKind;
      if (contentKind === 'creature') {
        const response = await window.vtt.monsterBlock(entry.id);
        if (!live) return;
        setLoaded({ kind: 'npc', block: response.ok ? response.value : null });
        return;
      }

      if (contentKind) {
        // Conteúdo publicado localmente na campanha já existe no estado da mesa.
        const local = Object.values(view.state.content ?? {}).find(
          record => record.status === 'published' && record.kind === contentKind && record.definition.id === entry.id,
        );
        if (local) {
          let image = local.artwork ? 'vtt-asset://' + local.artwork : undefined;
          // The open card may contain the previous custom image after a Host edit/removal.
          // Resolve any packaged fallback from the live catalog, never the stale URL.
          if (!image && entry.image) {
            const refreshed = await window.vtt.browseCompendium({ query: local.definition.name.slice(0, COMPENDIUM_QUERY_LIMIT), category: entry.category, source: 'homebrew', page: 0 });
            if (!live) return;
            if (refreshed.ok) image = refreshed.value.entries.find(match => match.contentKind === contentKind && match.id === entry.id)?.image;
          }
          const projected = projectPayload(local, image, refs);
          if (projected) {
            if (live) setLoaded({ kind: 'item', data: projected, payload: local });
            return;
          }
        }
        const response = await window.vtt.contentTemplate({ kind: contentKind, id: entry.id });
        if (!live) return;
        if (response.ok && response.value) {
          const projected = projectPayload(response.value, entry.image, refs);
          if (projected) {
            setLoaded({ kind: 'item', data: projected, payload: response.value });
            return;
          }
        }
      }
      if (live) setLoaded({ kind: 'item', data: fallbackItemSheet(entry) });
    }
    void load();
    return () => { live = false; };
  }, [target, view.state.content, refs]);

  const preview = useMemo(() => loaded.kind === 'item' ? nativeReferencePreview(loaded.payload, refs) : undefined, [loaded, refs]);
  if (loaded.kind === 'loading') return null;

  const entry=target.origin==='compendium'?target.entry:undefined;
  const record=entry?Object.values(view.state.content??{}).find(row=>row.status==='published'&&row.kind===entry.contentKind&&row.definition.id===entry.id):undefined;
  const publication=target.origin==='studio'?target.detail.sourcePack:
    record?.origin?.kind==='srd'?'SRD 5.2.1 · Editado na campanha':
    record?.origin?.kind==='studio'?record.origin.title+' · Editado na campanha':
    (view.state.compendiumPackages?.find(pkg=>pkg.revision===entry?.studioRevision)?.title??entry?.sourceTitle??
      (entry?.source==='srd'?'SRD 5.2.1':entry?.imported?'Importado':'Homebrew'))+(entry?.campaignEdited?' · Editado na campanha':'');
  const action=isGm&&entry?.contentKind&&(loaded.kind==='npc'?!!loaded.block:!!loaded.payload)
    ? <CatalogDefinitionActions kind={entry.contentKind} definitionId={entry.id} sourceLabel={publication} sourceImage={loaded.kind==='item'?loaded.data.image:undefined}/> : undefined;
  return createPortal(
    <TidySettingsScope scope={{ campaignId: view.state.campaign.id, playerId: view.info.playerId }}>
      {loaded.kind === 'npc' ? (
        <TidyNpcSheet block={loaded.block} isGm={isGm} onClose={onClose} catalogDefinitionAction={action} />
      ) : (
        <TidyItemSheet item={loaded.data.subtype==='spell'?{...loaded.data,spellHeader:{...loaded.data.spellHeader,publication}}:loaded.data}
          canEdit={false} referenceDefinitionAction={action}
          shareDescription={target.origin==='compendium'&&loaded.payload&&['item','spell','feat'].includes(loaded.payload.kind)
            ? ()=>sendIntent({kind:'chat.message',data:{text:compendiumSheetChatMessage(loaded.data)}}) : undefined}
          {...(preview?{definitionPreview:preview}:{})} onClose={onClose}/>
      )}
    </TidySettingsScope>,
    document.body,
  );
}
