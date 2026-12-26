import { InlineSpellCasting } from './InlineSpellCasting';
import { SpellPreferredSourceControl } from './SpellPreferredSourceControl';
import { useState } from 'react';
import { SpellReferenceDefinitionActions } from '../../../components/content/CatalogDefinitionActions';
import { createPortal } from 'react-dom';
import { DocumentSheetDialog } from '../applications/Dialogs';
import { ClassPreparationPanel } from '../tabs/SpellbookTab';
import { spellChatMessage } from '../spellbook';
import { itemDescriptionChatMessage } from '../features/item-description-chat';
import type { TidyItemSheetData } from '../host-api';
import type { TidyCharacterContext } from '../types';
import { TidyItemSheet } from '../sheets/TidyItemSheet';
import { SectionAssignmentPicker } from './SectionAssignmentAction';
import { useItemTableControls } from './TidyItemTable';
import { assignedSection } from '../features/custom-item-sections';
import { canConfigureItemReference, refreshSpellReference, canCastSpellReference } from '../features/character-item-reference';

/** Foundry's Sidebar Custom Sections, backed by the same assignments as the actor tables. */
export function CharacterItemReferenceWindow({ ctx, item, onClose, onOpenPreparation }: {
  ctx: TidyCharacterContext; item: TidyItemSheetData; onClose: () => void; onOpenPreparation: () => void;
}) {
  const current = item.subtype === 'spell' ? refreshSpellReference(ctx,item) : item;
  const tab = item.subtype === 'spell' ? 'spellbook' : 'features';
  const editable = !!current && canConfigureItemReference(ctx,current);
  const controls = useItemTableControls(ctx.character.id, tab, 'character', editable);
  const actions = useItemTableControls(ctx.character.id, 'actions', 'character', editable);
  const [changeSection, setChangeSection] = useState<'sheet'|'actions'|null>(null);
  const [preparing, setPreparing] = useState(false);
  const [casting,setCasting] = useState(false);
  if (!current) return <DocumentSheetDialog title="Magia indisponível" initialTheme={ctx.theme} onClose={onClose}>
    <p>Esta origem da magia não está mais disponível na ficha.</p>
  </DocumentSheetDialog>;
  const assignmentId = current.reference?.assignmentId;
  const assigned = assignmentId ? assignedSection(controls.customSections.assignments, assignmentId) : undefined;
  const section = assigned ?? current.reference?.defaultSection ?? 'Padrão';
  const spellId = current.reference?.spellIdentity?.id;
  const actionSection = assignmentId ? assignedSection(actions.customSections.assignments, assignmentId) : undefined;
  const reference = current.reference;
  const preparationClass = reference?.preparationClass;
  const caster = preparationClass ? ctx.sheet.spellcasting.classes.find(c => c.classId === preparationClass && c.preparedSpellIds !== undefined) : undefined;
  const previous = preparationClass === 'wizard' ? ctx.character.wizardPreparation : ctx.character.druidPreparation;
  const canPrepare = !!(editable && caster && preparationClass && (preparationClass !== 'wizard' || previous) && ctx.view.state.combat === null && (!previous || previous.canChange || ctx.isGm));
  const live = reference ? { ...current, reference: { ...reference, sidebar: [
    ...reference.sidebar.filter(group => group.title !== 'Seções'),
    { title: 'Seções', rows: [{ label: current.subtype === 'spell' ? 'Magias' : 'Características', value: section },
      ...(current.subtype === 'spell' ? [{ label:'Ações',value:actionSection ?? 'Padrão' }] : [])] },
  ] } } : current;
  const source = current.inlineRollSource;
  const rollDescription = ctx.canEdit && source ? (marker: string) =>
    ctx.adapter.dispatch({ kind: 'dice.inline_roll', data: { characterId: ctx.character.id, source, marker } }) : undefined;
  const canCast=current.subtype==='spell'&&canCastSpellReference(ctx,current);
  const preparation = current.spellHeader?.preparation;
  const share = ctx.canEdit
    ? spellId
      ? () => ctx.adapter.dispatch({ kind: 'chat.message', data: { text: spellChatMessage({ name: current.name, level: typeof current.details?.level === 'number' ? current.details.level : undefined }, ctx.sheetView.spellDetails?.[spellId], current.description) } })
      : current.subtype === 'feat'
        ? () => ctx.adapter.dispatch({ kind: 'chat.message', data: { text: itemDescriptionChatMessage(`Característica: ${current.name}`, current.reference?.source ?? current.subtitle, current.chatDescription?.trim() || current.description) } })
        : undefined
    : undefined;
  return <>
    <TidyItemSheet item={live} themeParent={{ id: ctx.character.id, documentName: 'Actor', type: 'character' }}
      api={ctx.api} rollDescription={rollDescription} shareDescription={share} canEdit={false} onClose={onClose}
      onUseActivity={canCast ? () => { setCasting(true); } : undefined}
      referenceDefinitionAction={spellId && ctx.isGm ? <SpellReferenceDefinitionActions spellId={spellId} sourceImage={current.image} sourceLabel={current.spellHeader?.publication}/> : undefined}
      onReferenceSection={editable && assignmentId ? setChangeSection : undefined}
      referencePreparation={preparation !== undefined && caster ? <button type="button" className="pill tidy-item-reference-pill tidy-spell-preparation" aria-label="Alterar preparação da magia" aria-pressed={preparation} aria-haspopup="dialog" disabled={!canPrepare}
        title={canPrepare ? 'Alterar seleção de magias preparadas' : 'Preparação indisponível'} onClick={()=>setPreparing(true)}>
        <i className={preparation?'fas fa-book':'fas fa-book-open'} aria-hidden="true"/><span>{preparation?'Preparada':'Não preparada'}</span><span className="tidy-spell-preparation-switch" aria-hidden="true">{preparation?'✓':'×'}</span>
      </button> : undefined}
      referenceEditor={editable && assignmentId ? {
        onExit: () => setChangeSection(null),
        controls: <>
          <button type="button" className="button button-secondary" onClick={() => setChangeSection('sheet')}>Escolher seção…</button>
          {spellId && <button type="button" className="button button-secondary" onClick={()=>setChangeSection('actions')}>Escolher seção de ações…</button>}
          {preparationClass && <button type="button" className="button button-secondary" aria-label="Editar preparação na aba Magias" onClick={onOpenPreparation}>Preparar magias</button>}
          {spellId && <SpellPreferredSourceControl key={spellId} ctx={ctx} spellId={spellId}/>}
          <p className="hint">A organização da referência não altera a definição da magia.</p>
        </>,
      } : undefined} />
    {casting && spellId && ctx.canEdit && ctx.slots.castSpellForm && <InlineSpellCasting key={current.id} theme={ctx.theme} spellName={current.name} onClose={()=>setCasting(false)}>
      {dialog=>ctx.slots.castSpellForm?.({ctx,spellId,sourceKey:current.reference?.spellIdentity?.sourceKey,...dialog})}
    </InlineSpellCasting>}
    {changeSection && editable && assignmentId && <SectionAssignmentPicker controls={changeSection==='actions'?actions:controls} id={assignmentId} name={current.name}
      initialTheme={ctx.theme} onClose={() => setChangeSection(null)} />}
    {preparing && canPrepare && preparationClass && caster && typeof document !== 'undefined' && createPortal(
      <DocumentSheetDialog title="Preparar magias" initialTheme={ctx.theme} onClose={()=>setPreparing(false)}>
        <p className="hint">Escolha a lista completa de magias preparadas. Para trocar uma magia, desmarque a anterior primeiro.</p>
        <ClassPreparationPanel ctx={ctx} classId={preparationClass} caster={caster} previous={previous}>
          {panel=><div className="tidy-spell-preparation-list">{caster.spells.map(id=><label key={id}><input type="checkbox" checked={panel.selected.has(id)} disabled={panel.disabled(id)} onChange={()=>panel.toggle(id)}/> {ctx.sheetView.names[id]??id}</label>)}</div>}
        </ClassPreparationPanel>
      </DocumentSheetDialog>, document.body)}
  </>;
}
