import { useEffect, useRef, useState, type ReactNode, type MouseEvent } from 'react';
import type { Creature } from 'rules-engine/schemas';
import { confirmThen } from '../../../store/confirm';
import { useTidyContextMenu } from '../context-menu/FloatingContextMenu';
import { TidyMenuButton } from '../context-menu/TidyMenuButton';
import { buildItemContextMenu } from '../context-menu/builders';
import { useTidySetting } from '../settings/store';
import { calculateRowActionWidthRems } from '../features/row-actions';
import { TooltipButton } from '../tooltips/TooltipButton';
import type { TidyTheme } from '../types';
import { ItemsActionBar, TidyItemRow, TidyItemTable, matchesItem, sortItems, type ItemTableControls } from './TidyItemTable';
import { FEATURE_COLUMNS, NPC_FEATURE_GROUPS, npcUseInfo, publishedDetails, publishedFeatureCell, npcFeatureKey } from './NpcStatblockTables';
import { applyCustomSections } from '../features/custom-item-sections';
import { SectionAssignmentPicker } from './SectionAssignmentAction';
import { useTabPanelActive } from './TidyPersistentTab';
import { addNpcDraftFeature, duplicateNpcDraftFeature, npcDraftFeature, npcDraftFeatures, removeNpcDraftFeature, type NpcDraftFeatureRef, type NpcDraftSection } from './npc-statblock-draft';

const sections: readonly { section: NpcDraftSection; title: string; addLabel: string }[] = [
  { section: 'traits', title: 'Traços', addLabel: 'Adicionar traço' },
  ...NPC_FEATURE_GROUPS.map(([section, title]) => ({ section, title, addLabel: section === 'action' ? 'Adicionar ação' : section === 'bonus_action' ? 'Adicionar ação bônus' : section === 'reaction' ? 'Adicionar reação' : 'Adicionar ação lendária' })),
];
const featureKey = (ref: NpcDraftFeatureRef) => ref.collection + ':' + ref.id;
const makeId = () => 'npc_feature_' + crypto.randomUUID().replaceAll('-', '');

/** The same native tables and rows as the play statblock. Changes affect only
 * the local variant draft; no roll or use intents are sent by these commands. */
export function NpcDraftFeatureTables({ draft, change, controls, initialFeature, theme, disabled, renderEditor, advanced }: {
  draft: Creature; change: (next: Creature) => void; controls: ItemTableControls; initialFeature?: NpcDraftFeatureRef; theme: TidyTheme; disabled: boolean;
  renderEditor: (ref: NpcDraftFeatureRef) => ReactNode; advanced: ReactNode;
}) {
  const [menusEnabled] = useTidySetting('useContextMenu');
  const { openMenu } = useTidyContextMenu();
  const active = useTabPanelActive();
  const [editing, setEditing] = useState<string | undefined>(() => initialFeature ? featureKey(initialFeature) : undefined);
  const [sectionTarget, setSectionTarget] = useState<{ id: string; name: string } | undefined>();
  const [filter, setFilter] = useState<NpcDraftSection>();
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const latest = useRef({ draft, change, active, disabled });
  latest.current = { draft, change, active, disabled };
  useEffect(() => { if (!active || disabled) { setEditing(undefined); setSectionTarget(undefined); } }, [active, disabled]);
  useEffect(() => {
    latest.current.active = active;
    return () => { latest.current.active = false; };
  }, [active]);
  const mutable = active && !disabled;
  const actionWidth = calculateRowActionWidthRems(menusEnabled ? 3 : 2);
  const filters = [
    { section: 'action', label: 'Ação', short: 'A' },
    { section: 'bonus_action', label: 'Ação bônus', short: 'AB' },
    { section: 'reaction', label: 'Reação', short: 'R' },
  ] as const;
  const visibleSections = sections.filter(row => filter === undefined || row.section === filter ||
    npcDraftFeatures(draft, row.section).some(({ ref }) => featureKey(ref) === editing));
  const find = (ref: NpcDraftFeatureRef) => {
    const current = latest.current;
    return current.active && !current.disabled ? npcDraftFeature(current.draft, ref) : undefined;
  };
  const edit = (ref: NpcDraftFeatureRef) => { if (find(ref)) setEditing(featureKey(ref)); };
  const add = (section: NpcDraftSection) => {
    const current = latest.current;
    if (!current.active || current.disabled) return;
    const id = makeId();
    current.change(addNpcDraftFeature(current.draft, section, id));
    controls.setSearch('');
    if (controls.collapsed.has('feature:npc:' + section)) controls.toggle('feature:npc:' + section);
    setEditing(featureKey({ collection: section === 'traits' ? 'traits' : 'actions', id }));
  };
  const duplicate = (ref: NpcDraftFeatureRef) => {
    const feature = find(ref);
    if (!feature || ('kind' in feature && feature.kind === 'spellcasting')) return;
    const current = latest.current;
    const id = makeId();
    current.change(duplicateNpcDraftFeature(current.draft, ref, id));
    controls.setSearch('');
    setEditing(featureKey({ collection: ref.collection, id }));
  };
  const remove = (ref: NpcDraftFeatureRef) => {
    const feature = find(ref);
    if (!feature) return;
    confirmThen({ title: 'Remover ' + feature.name + ' do rascunho?', action: 'Remover', danger: true }, () => {
      if (!find(ref)) return;
      const current = latest.current;
      current.change(removeNpcDraftFeature(current.draft, ref));
      setEditing(previous => previous === featureKey(ref) ? undefined : previous);
    });
  };
  const defaults = visibleSections.map(({ section, title }) => ({ key: 'feature:npc:' + section, title,
    rows: npcDraftFeatures(draft, section) }));
  const assigned = applyCustomSections(defaults, 'feature', controls.customSections.assignments, row => npcFeatureKey(row.feature));
  // Keep empty native sections as insertion targets, even when all rows are assigned elsewhere.
  const groups = controls.orderSections([...assigned, ...defaults.filter(section => !assigned.some(row => row.key === section.key)).map(section => ({ ...section, rows: [] }))]);
  return <>
    <ItemsActionBar controls={controls} sectionKeys={groups.map(row => row.key)}
      configSections={[...defaults, ...assigned.filter(row => row.key.startsWith('custom:'))].map(row => ({ key: row.key, label: row.title }))}
      placeholder="Buscar traços e ações do rascunho.">
      <div className="button-group" role="group" aria-label="Filtrar ações do rascunho">
        {filters.map(({ section, label, short }) => <TooltipButton key={section} type="button"
          className={'button button-secondary button-toggle' + (filter === section ? ' active' : '')}
          aria-label={label} aria-pressed={filter === section} title={label} data-filter-text={label} data-filter-abbr={short}
          onClick={() => setFilter(previous => previous === section ? undefined : section)}>{label}</TooltipButton>)}
      </div>
    </ItemsActionBar>
    <div className="tab-content npc-statblock-edit">
      <div className="tidy-table-container">
        {groups.map(({ key: sectionKey, title, rows: source }) => {
          const native = sections.find(row => 'feature:npc:' + row.section === sectionKey);
          const rows = sortItems(source.filter(({ ref, feature }) =>
            featureKey(ref) === editing || matchesItem(controls.search, feature.name, feature.description ?? '', publishedDetails(feature))), controls.sort, row => row.feature.name);
          return <TidyItemTable key={sectionKey} sectionKey={sectionKey} title={title} rows={rows} controls={controls}
            columns={FEATURE_COLUMNS} actionWidthRems={actionWidth}
            headerActions={native && <TooltipButton type="button" className="button button-borderless button-icon-only" aria-label={native.addLabel} title={native.addLabel} disabled={!mutable} onClick={() => add(native.section)}><i className="fas fa-plus" aria-hidden="true" /></TooltipButton>}
            empty={controls.search ? <p className="font-default-small color-text-lighter npc-edit-empty">Nenhum resultado.</p> : undefined}
            renderRow={({ ref, feature }, columns) => {
              const id = featureKey(ref);
              const name = feature.name || 'Sem nome';
              const isEditing = active && editing === id;
              const isExpanded = expanded.has(id);
              const toggle = () => setExpanded(previous => {
                const next = new Set(previous); if (next.has(id)) next.delete(id); else next.add(id); return next;
              });
              const action = 'kind' in feature ? feature : undefined;
              const canDuplicate = action?.kind !== 'spellcasting';
              const menu = (event: MouseEvent) => {
                if (!menusEnabled || !find(ref)) return;
                openMenu(event, buildItemContextMenu({ canEdit: true, onEdit: () => edit(ref),
                  onChooseSection: controls.canConfigure ? () => setSectionTarget({ id: npcFeatureKey(feature), name }) : undefined,
                  onDuplicate: canDuplicate ? () => duplicate(ref) : undefined, duplicateLabel: 'Duplicar', onDelete: () => remove(ref) }), theme);
              };
              const limit = feature.limit;
              const usage = limit ? npcUseInfo(limit, feature.id) : undefined;
              const uses = usage && limit && 'count' in limit ? usage.text.replace('-/', '') : usage?.text;
              return <TidyItemRow key={id} id={sectionKey + ':' + feature.id} kind="feat" name={name}
                icon={action?.kind === 'attack' ? 'weapon' : action?.kind === 'spellcasting' ? 'spell' : 'feature'}
                subtitle={publishedDetails(feature)} expanded={isExpanded} onExpand={toggle}
                onOpen={mutable ? () => edit(ref) : undefined} iconExpands={false}
                summary={feature.description || 'Descrição não publicada.'}
                columns={columns} cell={key => publishedFeatureCell(feature, key, uses)}
                onContextMenu={menusEnabled && mutable ? menu : undefined} actionWidthRems={actionWidth}
                actions={<>
                  <TooltipButton type="button" className="tidy-table-button button button-borderless button-icon-only" disabled={!mutable}
                    aria-label={'Editar ' + name} title={'Editar ' + name} aria-expanded={isEditing}
                    onClick={() => { if (isEditing) setEditing(undefined); else edit(ref); }}><i className="fas fa-pen-to-square" aria-hidden="true" /></TooltipButton>
                  <TooltipButton type="button" className="tidy-table-button button button-borderless button-icon-only" disabled={!mutable}
                    aria-label={'Remover ' + name} title={'Remover ' + name} onClick={() => remove(ref)}><i className="fas fa-trash" aria-hidden="true" /></TooltipButton>
                  {menusEnabled && <TidyMenuButton tooltip className="tidy-table-button button button-borderless button-icon-only" disabled={!mutable}
                    aria-label={'Opções de ' + name} title={'Opções de ' + name} onClick={menu}><i className="fas fa-ellipsis-vertical" aria-hidden="true" /></TidyMenuButton>}
                </>}
                afterRow={isEditing && <div className="tidy5e-embedded-panel npc-feature-draft-editor" data-npc-draft-feature={id}>
                  <div className="flexrow"><strong className="flex1">Editar {name}</strong>
                    <TooltipButton type="button" className="button button-borderless button-icon-only" aria-label="Fechar edição do item" onClick={() => setEditing(undefined)}><i className="fas fa-times" aria-hidden="true" /></TooltipButton></div>
                  {renderEditor(ref)}
                </div>} />;
            }} />;
        })}
      </div>
      {advanced}
      {mutable && sectionTarget && controls.canConfigure && <SectionAssignmentPicker controls={controls} id={sectionTarget.id} name={sectionTarget.name} initialTheme={theme} onClose={() => setSectionTarget(undefined)} />}
    </div>
  </>;
}
