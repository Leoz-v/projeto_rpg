import { editorErrorMap, localizedIssues } from './editor-validation';
import { type Creature, CreatureSchema } from 'rules-engine/schemas';
import { useMemo } from 'react';
import type { TableView } from '../../../../shared/ipc';
import { CREATURE_EDITOR } from './content-kinds';
import { useContentRefs } from './ContentWorkspace';
import { SchemaField } from './SchemaForm';
import { isObject, itemsOf, issuesByPath, resolve, type JsonSchema, type JsonValue } from './schema-form';
import type { ItemTableControls } from '../../tidy/quadrone/components/TidyItemTable';
import { NpcDraftFeatureTables } from '../../tidy/quadrone/components/NpcDraftFeatureTables';
import type { NpcDraftFeatureRef } from '../../tidy/quadrone/components/npc-statblock-draft';
import type { TidyTheme } from '../../tidy/quadrone/types';
import { withReferences } from './references';

const GROUPS = [
  { label: 'Dados do bloco', fields: ['hp'] },
  { label: 'Notas avançadas do bloco', fields: ['notes'] },
] as const;

/** The same declarative form controls as the campaign creature editor,
 * arranged in NPC sheet sections rather than a second standalone editor. */
export function NpcAdvancedFields({ view, tokenId, draft, change, disabled, theme, controls, initialFeature }: {
  view: TableView; tokenId: string; draft: Creature; change: (next: Creature) => void; disabled: boolean; theme: TidyTheme; controls: ItemTableControls; initialFeature?: NpcDraftFeatureRef;
}) {
  const refs = useContentRefs(view.state.content, true, (view.state.compendiumPackages ?? []).map(pkg => pkg.revision).join(','));
  const root = useMemo(() => withReferences(CREATURE_EDITOR.jsonSchema(), refs), [refs]);
  const checked = CreatureSchema.safeParse(draft, { error: editorErrorMap });
  const issues = issuesByPath(checked.success ? [] : localizedIssues(checked.error.issues));
  const renderFeature = (ref: NpcDraftFeatureRef) => {
    const index = draft[ref.collection].findIndex(feature => feature.id === ref.id);
    const feature = draft[ref.collection][index];
    const list = root.properties?.[ref.collection];
    const node = list && itemsOf(resolve(list, root));
    if (!feature || !node) return null;
    // IDs are referenced by limited uses, multiattack and other mechanics.
    // Do not change them when editing an existing row.
    const omitId = (schema: JsonSchema): JsonSchema => {
      const shape = resolve(schema, root);
      return { ...shape, properties: shape.properties && Object.fromEntries(Object.entries(shape.properties).filter(([key]) => key !== 'id')),
        required: shape.required?.filter(key => key !== 'id'), oneOf: shape.oneOf?.map(omitId), anyOf: shape.anyOf?.map(omitId) };
    };
    return <fieldset className="content-editor stack npc-feature-schema" disabled={disabled}>
      <SchemaField node={omitId(node)} root={root} value={feature} path={[ref.collection, index]} label={feature.name} bare
        idPrefix={'npc-variant-' + tokenId + '-' + ref.collection + '-' + ref.id} issues={issues} onChange={value => {
          if (disabled || !isObject(value)) return;
          const next = { ...value, id: feature.id };
          if (ref.collection === 'traits') change({ ...draft, traits: draft.traits.map(row => row.id === ref.id ? next as Creature['traits'][number] : row) });
          else change({ ...draft, actions: draft.actions.map(row => row.id === ref.id ? next as Creature['actions'][number] : row) });
        }} />
    </fieldset>;
  };
  const advanced = <div className="tidy5e-embedded-panel"><fieldset className="content-editor npc-advanced-fields stack" disabled={disabled}>
    {GROUPS.map(({ label, fields }, index) => {
      const includes = (key: string) => fields.some(field => field === key);
      const form = {
        ...root,
        properties: Object.fromEntries(Object.entries(root.properties ?? {}).filter(([key]) => includes(key))),
        required: root.required?.filter(includes),
      };
      const values = Object.fromEntries(fields.map(key => [key, draft[key]])) as JsonValue;
      return <details className="tidy-table npc-edit-section" key={label}>
        <summary className="tidy-table-header-row theme-dark"><h3>{label}</h3></summary>
        <SchemaField node={form} root={root} value={values} onChange={value => {
          const rest = Object.fromEntries(Object.entries(draft).filter(([key]) => !includes(key)));
          if (!disabled) change({ ...rest, ...value as object } as Creature);
        }} path={[]} label={label} bare issues={issues} idPrefix={'npc-variant-' + tokenId + '-' + String(index)} />
      </details>;
    })}
  </fieldset></div>;
  return <NpcDraftFeatureTables draft={draft} change={change} controls={controls} initialFeature={initialFeature} theme={theme} disabled={disabled}
    renderEditor={renderFeature} advanced={advanced} />;
}

/** The compendium-aware schema editor is shared with the campaign creature
 * editor, but edits only the selected gear reference in the variant draft. */
export function NpcGearField({ view, tokenId, draft, index, change, disabled }: {
  view: TableView; tokenId: string; draft: Creature; index: number; change: (next: Creature) => void; disabled: boolean;
}) {
  const refs = useContentRefs(view.state.content, true, (view.state.compendiumPackages ?? []).map(pkg => pkg.revision).join(','));
  const root = useMemo(() => withReferences(CREATURE_EDITOR.jsonSchema(), refs), [refs]);
  const list = root.properties?.gear;
  const node = list && itemsOf(resolve(list, root));
  const checked = CreatureSchema.safeParse(draft, { error: editorErrorMap });
  const item = draft.gear.at(index);
  if (!item || !node) return null;
  return <fieldset className="content-editor stack npc-feature-schema" disabled={disabled}>
    <SchemaField node={node} root={root} value={item} path={['gear', index]} label={item.name} bare
      idPrefix={'npc-variant-' + tokenId + '-gear-' + String(index)} issues={issuesByPath(checked.success ? [] : localizedIssues(checked.error.issues))}
      onChange={value => {
        if (disabled || !isObject(value)) return;
        change({ ...draft, gear: draft.gear.map((row, i) => i === index ? value as Creature['gear'][number] : row) });
      }} />
  </fieldset>;
}


export function NpcEffectField({ view, tokenId, draft, index, change, disabled }: {
  view: TableView; tokenId: string; draft: Creature; index: number; change: (next: Creature) => void; disabled: boolean;
}) {
  const refs = useContentRefs(view.state.content, true, (view.state.compendiumPackages ?? []).map(pkg => pkg.revision).join(','));
  const root = useMemo(() => withReferences(CREATURE_EDITOR.jsonSchema(), refs), [refs]);
  const list = root.properties?.effects;
  const node = list && itemsOf(resolve(list, root));
  const checked = CreatureSchema.safeParse(draft, { error: editorErrorMap });
  const item = draft.effects.at(index);
  if (!item || !node) return null;
  return <fieldset className="content-editor stack npc-feature-schema" disabled={disabled}>
    <SchemaField node={node} root={root} value={item} path={['effects', index]} label="Efeito declarado" bare
      idPrefix={'npc-variant-' + tokenId + '-effect-' + String(index)} issues={issuesByPath(checked.success ? [] : localizedIssues(checked.error.issues))}
      onChange={value => {
        if (disabled || !isObject(value)) return;
        change({ ...draft, effects: draft.effects.map((row, i) => i === index ? value as Creature['effects'][number] : row) });
      }} />
  </fieldset>;
}
