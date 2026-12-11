import { TooltipButton } from '../tooltips/TooltipButton';
import {cancelTidyDrags} from '../features/drag-lifecycle';
import { SECTION_ASSIGNMENT_MIME, assignmentDomain } from '../features/section-assignment-drag';
import { useTabPanelActive } from './TidyPersistentTab';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { SectionSelectorDialog } from '../applications/Dialogs';
import { assignedSection } from '../features/custom-item-sections';
import type { TidyTheme } from '../types';
import type { ItemTableControls } from './TidyItemTable';

/** Shared modal for the inline drag/assign button and the spell row menu. */
export function SectionAssignmentPicker({ controls, id, name, initialTheme, onClose, isAvailable }: {
  controls: ItemTableControls; id: string; name: string; initialTheme: TidyTheme | undefined;
  onClose: () => void; isAvailable?: () => boolean;
}) {
  const active = useTabPanelActive();
  const start = useRef({ id, scopeKey: controls.customSections.scopeKey, previous: assignedSection(controls.customSections.assignments, id) });
  const latest = useRef({ controls, id, active, isAvailable });
  latest.current = { controls, id, active, isAvailable };
  const eligible = () => {
    const now = latest.current;
    return now.active && now.controls.canConfigure && now.id === start.current.id &&
      now.controls.customSections.scopeKey === start.current.scopeKey && (now.isAvailable?.() ?? true);
  };
  if (!eligible() || typeof document === 'undefined') return null;
  const sections = [...new Set([...Object.values(controls.customSections.assignments), ...controls.globalSectionNames]
    .map(value => value.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  return createPortal(<SectionSelectorDialog itemName={name} currentSection={start.current.previous}
    availableSections={sections} initialTheme={initialTheme} onSelectSection={value => {
      if (eligible()) latest.current.controls.customSections.assignIfCurrent(id, start.current.previous, value?.trim() || null);
    }} onClose={onClose} />, document.body);
}

export function SectionAssignmentAction({ controls, id, name }: {controls:ItemTableControls;id:string;name:string}) {
  const [open,setOpen] = useState(false);
  const active=useTabPanelActive();
  const button=useRef<HTMLButtonElement>(null);
  const latest=useRef({controls,id,active});
  latest.current={controls,id,active};
  const cancelDrag=()=>{
    const ref=latest.current.controls.sectionDrag;
    if(ref.current?.source===button.current){ref.current=null;cancelTidyDrags();}
  };
  useEffect(()=>{const source=button.current;return ()=>{
    if(controls.sectionDrag.current?.source===source){controls.sectionDrag.current=null;cancelTidyDrags();}
  };},[controls.sectionDrag,controls.customSections.scopeKey,id]);
  useEffect(()=>{if(!active){cancelDrag();setOpen(false);}},[active]);
  const [initialTheme,setInitialTheme] = useState<TidyTheme>();
  return <>
    <TooltipButton ref={button} type="button" className="button button-borderless button-icon-only" aria-label={'Escolher seção: '+name} title="Escolher seção (arraste para uma seção personalizada)" draggable={active&&!!assignmentDomain(id)} disabled={!active}
      onDragStart={event=>{
        const now=latest.current;
        if(!now.active||!now.controls.canConfigure||now.id!==id||now.controls.customSections.scopeKey!==controls.customSections.scopeKey||!assignmentDomain(id)){event.preventDefault();return;}
        event.stopPropagation();
        now.controls.sectionDrag.current={scopeKey:now.controls.customSections.scopeKey,id,previous:assignedSection(now.controls.customSections.assignments,id),source:event.currentTarget};
        event.dataTransfer.effectAllowed='move';event.dataTransfer.setData(SECTION_ASSIGNMENT_MIME,id);
      }}
      onDragEnd={cancelDrag} onClick={event=>{
      const sheet = event.currentTarget.closest('.tidy5e-sheet.application.quadrone');
      setInitialTheme(sheet?.classList.contains('theme-light') ? 'theme-light' : sheet?.classList.contains('theme-dark') ? 'theme-dark' : undefined);
      setOpen(true);
    }}><i className="fas fa-folder-open" /></TooltipButton>
    {active && controls.canConfigure && open && <SectionAssignmentPicker controls={controls} id={id}
      name={name} initialTheme={initialTheme} onClose={() => setOpen(false)} />}
  </>;
}
