import { useState } from 'react';
import type { MonsterSpellEntry } from '../host-api';
import type { TidyTheme } from '../types';
import { TidyItemSheet } from '../sheets/TidyItemSheet';
import { npcSpellReference } from './npc-spell-presentation';
import { npcSpellRows } from './NpcStatblockTables';
import { SectionAssignmentPicker } from './SectionAssignmentAction';
import type { ItemTableControls } from './TidyItemTable';
import { assignedSection } from '../features/custom-item-sections';

type ItemProps = Parameters<typeof TidyItemSheet>[0];

export function NpcSpellReferenceWindow({ entry, sheetId, theme, api, rollDescription, onClose, controls }: {
  entry: MonsterSpellEntry; sheetId: string; theme: TidyTheme; api: ItemProps['api'];
  rollDescription?: ItemProps['rollDescription']; onClose: () => void; controls: ItemTableControls;
}) {
  const item = npcSpellReference(entry, sheetId);

  const [chooseSection, setChooseSection] = useState(false);
  const row = npcSpellRows([entry])[0];
  const assignmentId = row ? 'spell:' + row.key : undefined;
  const current = assignmentId ? assignedSection(controls.customSections.assignments, assignmentId) : undefined;
  const section = current ?? (row?.multi ? 'Conjuração múltipla' : item.reference?.defaultSection ?? 'Padrão');
  const live = item.reference ? { ...item, reference: { ...item.reference, assignmentId,
    sidebar: [...item.reference.sidebar, { title: 'Seções', rows: [{ label: 'Magias', value: section }] }] } } : item;
  return <>
    <TidyItemSheet item={live} canEdit={false} api={api} themeParent={{ id: sheetId, documentName: 'Actor', type: 'npc' }}
      onClose={onClose} rollDescription={rollDescription} referenceEditor={assignmentId ? {
        onExit: () => setChooseSection(false), controls: <button type="button" className="button button-secondary"
          onClick={() => setChooseSection(true)}>Escolher seção.</button>,
      } : undefined} />
    {chooseSection && assignmentId && <SectionAssignmentPicker controls={controls} id={assignmentId} name={row?.name ?? item.name}
      initialTheme={theme} onClose={() => setChooseSection(false)} />}
  </>;
}