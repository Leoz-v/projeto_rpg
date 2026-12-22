import { type Creature, CreatureSchema } from 'rules-engine/schemas';
import { useMemo } from 'react';
import type { TableView } from '../../../../shared/ipc';
import { CREATURE_EDITOR } from './content-kinds';
import { useContentRefs } from './ContentWorkspace';
import { SchemaField } from './SchemaForm';
import { issuesByPath, type JsonValue } from './schema-form';
import { withReferences } from './references';

const GROUPS = [
  { label: 'Dados do bloco', fields: ['hp', 'swarmOf', 'tags', 'lairXp', 'legendaryActionUses'] },
  { label: 'Sentidos e defesas', fields: ['effects', 'notes'] },
  { label: 'Traços', fields: ['traits'] },
  { label: 'Ações e magias', fields: ['actions'] },
  { label: 'Equipamento do bloco', fields: ['gear'] },
] as const;

/** The same declarative form controls as the campaign creature editor,
 * arranged in NPC sheet sections rather than a second standalone editor. */
export function NpcAdvancedFields({ view, tokenId, draft, change }: {
  view: TableView; tokenId: string; draft: Creature; change: (next: Creature) => void;
}) {
  const refs = useContentRefs(view.state.content, true);
  const root = useMemo(() => withReferences(CREATURE_EDITOR.jsonSchema(), refs), [refs]);
  const checked = CreatureSchema.safeParse(draft);
  const issues = issuesByPath(checked.success ? [] : checked.error.issues);
  return <div className="tidy5e-embedded-panel"><div className="content-editor npc-advanced-fields stack">
    {GROUPS.map(({ label, fields }, index) => {
      const includes = (key: string) => fields.some(field => field === key);
      const form = {
        ...root,
        properties: Object.fromEntries(Object.entries(root.properties ?? {}).filter(([key]) => includes(key))),
        required: root.required?.filter(includes),
      };
      const values = Object.fromEntries(fields.flatMap(key => draft[key] === undefined ? [] : [[key, draft[key]]])) as JsonValue;
      return <details className="tidy-table npc-edit-section" key={label} open={index === 0 ? true : undefined}>
        <summary className="tidy-table-header-row theme-dark"><h3>{label}</h3></summary>
        <SchemaField node={form} root={root} value={values} onChange={value => {
          const rest = Object.fromEntries(Object.entries(draft).filter(([key]) => !includes(key)));
          change({ ...rest, ...value as object } as Creature);
        }} path={[]} label={label} bare issues={issues} idPrefix={'npc-variant-' + tokenId + '-' + String(index)} />
      </details>;
    })}
  </div></div>;
}