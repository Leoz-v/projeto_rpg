import { useState } from 'react';
import type { TidyItemSheetData } from '../host-api';
import type { TidyCharacterContext } from '../types';
import { TidyItemSheet } from '../sheets/TidyItemSheet';
import { SectionAssignmentPicker } from './SectionAssignmentAction';
import { useItemTableControls } from './TidyItemTable';
import { assignedSection } from '../features/custom-item-sections';
import { canConfigureItemReference } from '../features/character-item-reference';

/** Foundry's Sidebar Custom Sections, backed by the same assignments as the actor tables. */
export function CharacterItemReferenceWindow({ ctx, item, onClose, onOpenPreparation }: {
  ctx: TidyCharacterContext; item: TidyItemSheetData; onClose: () => void; onOpenPreparation: () => void;
}) {
  const tab = item.subtype === 'spell' ? 'spellbook' : 'features';
  const editable = canConfigureItemReference(ctx, item);
  const controls = useItemTableControls(ctx.character.id, tab, 'character', editable);
  const [changeSection, setChangeSection] = useState(false);
  const assignmentId = item.reference?.assignmentId;
  const assigned = assignmentId ? assignedSection(controls.customSections.assignments, assignmentId) : undefined;
  const section = assigned ?? item.reference?.defaultSection ?? 'Padrão';
  const live = item.reference ? { ...item, reference: { ...item.reference, sidebar: [
    ...item.reference.sidebar.filter(group => group.title !== 'Seções'),
    { title: 'Seções', rows: [{ label: item.subtype === 'spell' ? 'Magias' : 'Características', value: section }] },
  ] } } : item;
  const preparationClass = item.reference?.preparationClass;
  const source = item.inlineRollSource;
  const rollDescription = ctx.canEdit && source ? (marker: string) =>
    ctx.adapter.dispatch({ kind: 'dice.inline_roll', data: { characterId: ctx.character.id, source, marker } }) : undefined;
  return <>
    <TidyItemSheet item={live} themeParent={{ id: ctx.character.id, documentName: 'Actor', type: 'character' }}
      api={ctx.api} rollDescription={rollDescription} canEdit={false} onClose={onClose} referenceEditor={editable && assignmentId ? {
        onExit: () => setChangeSection(false),
        controls: <>
          <button type="button" className="button button-secondary" onClick={() => setChangeSection(true)}>Escolher seção…</button>
          {preparationClass && <button type="button" className="button button-secondary" aria-label="Editar preparação na aba Magias" onClick={onOpenPreparation}>Preparar magias</button>}
          <p className="hint">Compêndio: somente leitura.</p>
        </>,
      } : undefined} />
    {changeSection && editable && assignmentId && <SectionAssignmentPicker controls={controls} id={assignmentId} name={item.name}
      initialTheme={ctx.theme} onClose={() => setChangeSection(false)} />}
  </>;
}
