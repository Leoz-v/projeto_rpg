import { TooltipButton } from '../tooltips/TooltipButton';
import { featureItemReference } from '../features/character-item-reference';
import { useTabPanelAttributes, useTabPanelActive } from '../components/TidyPersistentTab';
import { applyCustomSections, appendGlobalSections } from '../features/custom-item-sections';
import { SectionAssignmentAction, SectionAssignmentPicker } from '../components/SectionAssignmentAction';
import { RowActionsColumn } from '../components/RowActionsColumn';
import { resolveRowActions, getRowActionWidthRems, FEATURE_ROW_ACTIONS } from '../features/row-actions';
import { SheetPins } from '../components/SheetPins';
import { useTidyContextMenu } from '../context-menu/FloatingContextMenu';
import { TidyMenuButton } from '../context-menu/TidyMenuButton';
import { buildItemContextMenu } from '../context-menu/builders';
import { useTidySetting, useTidySettingsStore } from '../settings/store';
import { changeTabPinMembership, effectiveTabPins, tabPinScope } from '../features/tab-pin-preferences';
import { itemDescriptionChatMessage } from '../features/item-description-chat';
import { useRef, useState } from 'react';
import { FEATURE_CATEGORIES, featureCategory, featureActivityRows, featureColumnCells, isWildShapeFeature, hasUniqueActivityOwner, activitiesForFeature, mayOpenFeatureActivity, progressionForFeatureSection, type FeatureCategory } from '../features/feature-presentation';
import { humanizeId } from '../labels';
import { FavoriteAction, ItemsActionBar, TidyItemRow, TidyItemTable, matchesItem, sortItems, useItemTableControls, type ItemTableControls, type ItemColumn } from '../components/TidyItemTable';
import type { TidyCharacterContext } from '../types';
type Feature = TidyCharacterContext['sheet']['features'][number];
const FEATURE_COLUMNS: readonly ItemColumn[] = [
  { key: 'uses', label: 'Usos', widthRems: 4, priority: 3 },
  { key: 'activation', label: 'Tempo', widthRems: 4, priority: 2 },
  { key: 'recovery', label: 'Recuperação', widthRems: 6, priority: 1 },
];
const ACTIVITY_COLUMNS: readonly ItemColumn[] = [
  { key: 'activation', label: 'Ativação', widthRems: 5, priority: 2 },
  { key: 'uses', label: 'Usos', widthRems: 4, priority: 3 },
  { key: 'cost', label: 'Custo', widthRems: 5, priority: 1 },
];
type FeatureTiming = 'action' | 'bonus' | 'reaction';
type FeatureFilters = { timing: FeatureTiming | null; onlyUsable: boolean };
function featureTiming(action?: string): FeatureTiming | undefined {
  switch (action?.trim().toLowerCase()) {
    case 'ação': case 'ação de magia': case 'action': case 'magic action': return 'action';
    case 'ação bônus': case 'bonus action': return 'bonus';
    case 'reação': case 'reaction': return 'reaction';
    default: return undefined;
  }
}
export function featureSections(ctx: TidyCharacterContext, controls: ItemTableControls, category: FeatureCategory | 'all' = 'all', filters?: FeatureFilters) {
  const activities = controls.tab === 'features' && (controls.search.trim() || filters?.timing || filters?.onlyUsable) ? featureActivityRows(ctx.sheet.featureUses, ctx.sheet.resources, ctx.character.resourcesSpent) : [];
  const include = (entry: Feature) => {
    if (!filters?.timing && !filters?.onlyUsable) return true;
    const linked = activitiesForFeature(activities, entry.source, entry.feature.id);
    return linked.some(row => matchesFeatureActivity(ctx, row, filters)) ||
      (!filters.timing && filters.onlyUsable && isWildShapeFeature(entry.source, entry.feature.id) &&
        (ctx.slots.wildShapeAvailable?.(ctx) ?? false));
  };
  const grouped = new Map<string, { key: string; title: string; rows: Feature[] }>();
  for (const entry of ctx.sheet.features) {
    if ((category !== 'all' && featureCategory(entry.source, ctx.sheet) !== category) || !include(entry)) continue;
    const key = 'feature:' + entry.source.id;
    const section = grouped.get(key) ?? { key, title: entry.source.name, rows: [] };
    section.rows.push(entry);
    grouped.set(key, section);
  }
  const priority = ctx.sheet.classes.flatMap(entry => entry.subclassId ? [entry.classId, entry.subclassId] : [entry.classId]);
  if (ctx.sheet.backgroundId) priority.push(ctx.sheet.backgroundId);
  if (ctx.sheet.speciesId) priority.push(ctx.sheet.speciesId);
  const rank = (key: string) => { const index = priority.indexOf(key.slice('feature:'.length)); return index < 0 ? Infinity : index; };
  return appendGlobalSections(applyCustomSections([...grouped.values()].sort((a,b) => rank(a.key) - rank(b.key)), 'feature', controls.customSections.assignments, entry => 'feature:' + entry.source.id + ':' + entry.feature.id).map(section => ({
    ...section, rows: sortItems(section.rows.filter(entry => matchesItem(controls.search, entry.feature.name, entry.source.name, section.title, ...activitiesForFeature(activities, entry.source, entry.feature.id).flatMap(activity => [activity.name, activity.activation ?? '', activity.resource ?? '']))), controls.sort, entry => entry.feature.name),
  })).filter(section=>section.rows.length),'feature',controls.emptyGlobalSections,category==='all'&&!controls.search.trim()&&!filters?.timing&&!filters?.onlyUsable);
}
function isFeatureShortRest(ctx: TidyCharacterContext): boolean {
  const rest = ctx.view.state.rest;
  return rest?.kind === 'short' && rest.characterIds.includes(ctx.character.id);
}

function matchesFeatureActivity(ctx: TidyCharacterContext, row: ReturnType<typeof featureActivityRows>[number], filters: FeatureFilters): boolean {
  return (!filters.timing || featureTiming(row.activation) === filters.timing) &&
    (!filters.onlyUsable || (ctx.slots.featureActivityAvailable?.(ctx, row.id) ?? false));
}

function InlineFeatureOptions({ ctx, title, activityIds, wildShape = false, onClose }: {
  ctx: TidyCharacterContext; title: string; activityIds: readonly string[]; wildShape?: boolean; onClose: () => void;
}) {
  return <div className="tidy5e-embedded-panel" data-tidy-sheet-part="feature-use-row" role="group" aria-label={`Ativar: ${title}`}>
    <TooltipButton type="button" className="button button-borderless button-icon-only" aria-label="Fechar opções da característica" onClick={onClose}>
      <i className="fas fa-times" aria-hidden="true" />
    </TooltipButton>
    {ctx.slots.featureActivityOptions?.({ ctx, activityIds, wildShape })}
  </div>;
}

export function FeatureTables({ ctx, controls, sections }: { ctx: TidyCharacterContext; controls: ItemTableControls; sections: ReturnType<typeof featureSections> }) {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const panelActive = useTabPanelActive();
  const hasControls = panelActive && ctx.canEdit && !!ctx.slots.featureActivityOptions;
  const showMetadata = controls.tab === 'features';
  const { openMenu } = useTidyContextMenu();
  const [menusEnabled] = useTidySetting('useContextMenu');
  const store = useTidySettingsStore();
  const [sectionPicker, setSectionPicker] = useState<{ id: string; name: string; isAvailable: () => boolean } | null>(null);
  const pendingChat = useRef(new Set<string>());
  const scope = tabPinScope(ctx.view.state.campaign.id, ctx.view.info.playerId, ctx.character.id, controls.tab);
  const latest = useRef({ ctx, controls, sections, scope, panelActive, menusEnabled });
  latest.current = { ctx, controls, sections, scope, panelActive, menusEnabled };
  if (sectionPicker && !sectionPicker.isAvailable()) setSectionPicker(null);
  const allActivities = featureActivityRows(ctx.sheet.featureUses, ctx.sheet.resources, ctx.character.resourcesSpent);
  const available = allActivities.filter(row => mayOpenFeatureActivity(row, isFeatureShortRest(ctx)));
  const optionsFor = (entry: Feature) => {
    const activityIds = activitiesForFeature(available, entry.source, entry.feature.id).map(row => row.id);
    const wildShape = isWildShapeFeature(entry.source, entry.feature.id) &&
      (ctx.slots.canOpenWildShape?.(ctx) ?? false);
    return { activityIds, wildShape };
  };
  const active = activeKey !== null && hasControls && sections.some(section =>
    !controls.collapsed.has(section.key) && !controls.layout.sections.hidden.includes(section.key) &&
    section.rows.some(entry => {
      const options = optionsFor(entry);
      return JSON.stringify([section.key, entry.source.id, entry.feature.id]) === activeKey && (options.activityIds.length > 0 || options.wildShape);
    }));
  if (activeKey !== null && !active) setActiveKey(null);
  const rowKeys = controls.actionKeys('feature', resolveRowActions(FEATURE_ROW_ACTIONS, { inFeatures: showMetadata, menu: showMetadata && menusEnabled && panelActive }));
  const actionWidth = getRowActionWidthRems([undefined], () => rowKeys);
  return <>
    {sectionPicker && <SectionAssignmentPicker controls={controls} id={sectionPicker.id} name={sectionPicker.name}
      initialTheme={ctx.theme} isAvailable={sectionPicker.isAvailable} onClose={() => setSectionPicker(null)} />}
    {controls.orderSections(sections).map(section => {
    const progression = controls.tab === 'features' && ctx.canEdit && ctx.unlocked && ctx.openProgression && ctx.slots.buildPanel
      ? progressionForFeatureSection(section, ctx.sheetView.progressionSources) : undefined;
    return <TidyItemTable key={section.key} sectionKey={section.key} title={section.title} rows={section.rows}
    headerEnd={progression && <TooltipButton type="button" className="button button-borderless button-icon-only" title="Abrir progressão" aria-label={'Configurar ' + section.title} onClick={() => { if (ctx.canEdit && ctx.unlocked) ctx.openProgression?.(progression); }}><i className="fas fa-cog" aria-hidden="true" /></TooltipButton>}
    controls={controls} columns={showMetadata ? FEATURE_COLUMNS : []} actionWidthRems={actionWidth} renderRow={(entry, columns, index) => {
      const favKey = 'feature:' + entry.source.id + ':' + entry.feature.id;
      const duplicate = section.rows.filter(row => row.source.id === entry.source.id && row.feature.id === entry.feature.id).length > 1;
      const key = duplicate ? favKey + ':' + index : favKey;
      const open = expanded.has(key);
      const featureKey = JSON.stringify([section.key, entry.source.id, entry.feature.id]);
      const { activityIds, wildShape } = optionsFor(entry);
      const canUse = hasControls && !duplicate && (activityIds.length > 0 || wildShape);
      const useOpen = canUse && activeKey === featureKey;
      const metadata = showMetadata && !duplicate ? activitiesForFeature(allActivities, entry.source, entry.feature.id) : [];
      const wildShapeMetadata = showMetadata && !duplicate && isWildShapeFeature(entry.source, entry.feature.id);
      const cell = (column: string) => {
        if (column !== 'uses' && column !== 'activation' && column !== 'recovery') return undefined;
        const cells = featureColumnCells(column === 'activation' ? 'time' : column, metadata, wildShapeMetadata, ctx.sheet.resources, ctx.character.resourcesSpent);
        return cells.length ? <span className="tidy-feature-metadata">
          {cells.map((value, idx) => <span key={idx} title={value.title} aria-label={value.label + ' · ' + value.title}>{value.label}</span>)}
        </span> : <span className="color-text-disabled">—</span>;
      };

      const toggle = () => setExpanded(previous => { const next = new Set(previous); if (next.has(key)) next.delete(key); else next.add(key); return next; });
      const inspect = () => ctx.openItemReference?.(featureItemReference(ctx, entry, section.title));
      const sameFeature = (row: Feature) => row.source.id === entry.source.id && row.feature.id === entry.feature.id;
      const currentRow = () => {
        const now = latest.current;
        if (now.scope !== scope || !now.panelActive || !now.menusEnabled ||
          now.controls.collapsed.has(section.key) || now.controls.layout.sections.hidden.includes(section.key)) return;
        const matches = now.ctx.sheet.features.filter(sameFeature);
        const visible = now.sections.find(group => group.key === section.key)?.rows.some(sameFeature);
        return visible && matches.length === 1 && JSON.stringify(matches[0]) === JSON.stringify(entry) ? now : undefined;
      };
      const shareInChat = async () => {
        const now = currentRow();
        const requestKey = JSON.stringify([scope, favKey]);
        if (!now?.ctx.canEdit || pendingChat.current.has(requestKey)) return;
        pendingChat.current.add(requestKey);
        try {
          const text = itemDescriptionChatMessage(`Característica: ${entry.feature.name}`, entry.source.name, entry.feature.chatDescription?.trim() || entry.feature.description);
          const result = await now.ctx.adapter.dispatch({ kind: 'chat.message', data: { text } });
          if (result && latest.current.scope === scope) latest.current.ctx.setErrorBanner(result);
        } catch (error) {
          if (latest.current.scope === scope) latest.current.ctx.setErrorBanner(error instanceof Error ? error.message : String(error));
        } finally {
          pendingChat.current.delete(requestKey);
        }
      };
      const showMenu = showMetadata && menusEnabled && panelActive && ctx.sheet.features.filter(sameFeature).length === 1 ?
        (event: Parameters<typeof openMenu>[0]) => {
          const now = currentRow();
          if (!now) return;
          const isFavorite = now.ctx.favorites.has(favKey);
          const canConfigure = () => currentRow()?.controls.canConfigure === true;
          const items = buildItemContextMenu({
            canEdit: now.ctx.canEdit,
            onInspect: now.ctx.openItemReference ? () => { const current = currentRow(); if (current) current.ctx.openItemReference?.(featureItemReference(current.ctx, entry, section.title)); } : undefined,
            onToggleFavorite: () => { const current = currentRow(); if (current && current.ctx.favorites.has(favKey) === isFavorite) current.ctx.toggleFavorite(favKey); },
            isFavorite,
            onUse: canUse ? () => { if (currentRow()?.ctx.canEdit) setActiveKey(featureKey); } : undefined,
            useLabel: 'Opções da característica',
            useIcon: 'fas fa-bolt fa-fw',
            onDisplayInChat: now.ctx.canEdit ? () => { void shareInChat(); } : undefined,
            onChooseSection: now.controls.canConfigure ? () => {
              if (canConfigure()) setSectionPicker({ id: favKey, name: entry.feature.name, isAvailable: canConfigure });
            } : undefined,
          });
          if (now.controls.canConfigure) for (const [tab, label] of [['features', 'no topo'], ['actions', 'na aba Ações']] as const) {
            const key = tabPinScope(now.ctx.view.state.campaign.id, now.ctx.view.info.playerId, now.ctx.character.id, tab);
            const snapshots = store.get('tabPinPreferences');
            const pinned = effectiveTabPins(snapshots[key], now.ctx.favorites).some(pin => pin.id === favKey);
            items.push({ id: 'pin-' + tab, label: (pinned ? 'Desafixar ' : 'Fixar ') + label,
              icon: 'fa-solid fa-thumbtack fa-fw', group: 'customize', onSelect: () => {
                const current = currentRow();
                if (!current?.controls.canConfigure) return;
                const all = store.get('tabPinPreferences');
                const rows = effectiveTabPins(all[key], current.ctx.favorites);
                const updated = changeTabPinMembership(rows, favKey, pinned);
                if (updated !== rows) store.set('tabPinPreferences', { ...all, [key]: [...updated] });
              } });
          }
          openMenu(event, items, now.ctx.theme);
        } : undefined;
      return <TidyItemRow key={key} id={key} kind="feat" name={entry.feature.name} icon="feature" subtitle={entry.source.name}
        expanded={open} onExpand={toggle} iconExpands={false} onContextMenu={showMenu}
        onUse={canUse ? () => setActiveKey(previous => previous === featureKey ? null : featureKey) : undefined}
        useLabel={`Opções de ${entry.feature.name}`} useExpanded={useOpen} useIcon="fas fa-bolt"
        columns={columns} cell={cell} actionWidthRems={actionWidth} summary={entry.feature.description}
        afterRow={useOpen && <InlineFeatureOptions key={JSON.stringify([featureKey, activityIds, wildShape])} ctx={ctx}
          title={entry.feature.name} activityIds={activityIds} wildShape={wildShape} onClose={() => setActiveKey(null)} />}
        actions={<RowActionsColumn keys={rowKeys} renderers={{
          section: () => <SectionAssignmentAction controls={controls} id={favKey} name={entry.feature.name} />,
          favorite: () => <FavoriteAction active={ctx.favorites.has(favKey)} toggle={() => ctx.toggleFavorite(favKey)} />,
          inspect: () => <TooltipButton type="button" className="button button-borderless button-icon-only" aria-label="Abrir ficha da característica" onClick={inspect}><i className="fas fa-circle-info" /></TooltipButton>,
          menu: () => showMenu && <TidyMenuButton tooltip className="tidy-table-button button button-borderless button-icon-only"
            aria-label={`Menu da característica: ${entry.feature.name}`} title="Menu da característica" onClick={showMenu}>
            <i className="fa-solid fa-ellipsis-vertical" aria-hidden="true" />
          </TidyMenuButton>,
        }} />} />;
    }} />; })}</>;
}
export function FeaturesTab({ ctx }: { ctx: TidyCharacterContext }) {
  const panel = useTabPanelAttributes('features');
  const panelActive = useTabPanelActive();
  const { sheet, canEdit, slots } = ctx;
  const controls = useItemTableControls(ctx.character.id, 'features', 'character', ctx.canEdit && ctx.unlocked);
  const [category, setCategory] = useState<FeatureCategory | 'all'>('all');
  const [timing, setTiming] = useState<FeatureTiming | null>(null);
  const [onlyUsable, setOnlyUsable] = useState(false);
  const filters = { timing, onlyUsable: onlyUsable && !!slots.featureActivityAvailable };
  const buildPanel = useRef<HTMLDivElement>(null);
  const sections = featureSections(ctx, controls, category, filters);
  const extraActivities = featureActivityRows(sheet.featureUses, sheet.resources, ctx.character.resourcesSpent)
    .filter(row => !hasUniqueActivityOwner(row, sheet.features));
  const activities = extraActivities.filter(row =>
    (category === 'all' || featureCategory(row.source, sheet) === category) && matchesFeatureActivity(ctx, row, filters) && matchesItem(controls.search, row.name, row.source.name, row.activation ?? '', row.resource ?? ''));
  const activityKey = 'feature:host-activities';
  const [selectedActivity, setSelectedActivity] = useState<string | null>(null);
  const [expandedActivity, setExpandedActivity] = useState<string | null>(null);
  const hasControls = panelActive && canEdit && !!slots.featureActivityOptions;
  const canUseActivity = (row: typeof activities[number]) => hasControls && mayOpenFeatureActivity(row, isFeatureShortRest(ctx));
  const visibleActivity = !controls.collapsed.has(activityKey) && !controls.layout.sections.hidden.includes(activityKey);
  if (selectedActivity !== null && (!visibleActivity || !activities.some(row => row.id === selectedActivity && canUseActivity(row)))) setSelectedActivity(null);

  const availableCategories = new Set([...sheet.features.map(entry => featureCategory(entry.source, sheet)), ...featureActivityRows(sheet.featureUses, sheet.resources, ctx.character.resourcesSpent).map(row => featureCategory(row.source, sheet))]);
  const canBuild = controls.canConfigure && !!slots.buildPanel;
  const focusBuild = () => { if (canBuild && panelActive) { buildPanel.current?.scrollIntoView({ block: 'start' }); buildPanel.current?.focus(); } };
  const pending = sheet.pending ?? [];
  const issues = sheet.issues ?? [];
  return <div {...panel}>
    <ItemsActionBar controls={controls} sectionKeys={[...sections.map(section => section.key), ...(activities.length ? [activityKey] : [])]} configSections={[...featureSections(ctx, {...controls, search:''}).map(section => ({key:section.key,label:section.title})), ...(extraActivities.length ? [{ key: activityKey, label: 'Atividades de características' }] : [])]} placeholder="Filtrar características e talentos…">
      <div className="button-group flexrow" role="group" aria-label="Filtrar ativação">
        {([['action','Ação'], ['bonus','Ação bônus'], ['reaction','Reação']] as const).map(([key, label]) =>
          <button key={key} type="button" className={`button button-secondary button-toggle${timing === key ? ' active' : ''}`}
            aria-pressed={timing === key} onClick={() => setTiming(value => value === key ? null : key)}>{label}</button>)}
        {slots.featureActivityAvailable && <TooltipButton type="button" className={`button button-secondary button-toggle${onlyUsable ? ' active' : ''}`}
          title="Disponibilidade antes de escolher alvos e opções" aria-pressed={onlyUsable} onClick={() => setOnlyUsable(value => !value)}>Pode usar</TooltipButton>}
      </div>
      <select className="flexshrink" aria-label="Origem das características" value={category} onChange={event => { const next = FEATURE_CATEGORIES.find(entry => entry.key === event.target.value); setCategory(next?.key ?? 'all'); }}>
        <option value="all">Todas as origens</option>
        {FEATURE_CATEGORIES.filter(entry => availableCategories.has(entry.key) || category === entry.key).map(entry => <option key={entry.key} value={entry.key}>{entry.label}</option>)}
      </select>
    </ItemsActionBar>
    <div className="tab-content">
        <SheetPins ctx={ctx} tab="features" search={controls.search} />
        {/* Pending Choices & Issues */}
        {!canBuild && (pending.length > 0 || issues.length > 0) && (
          <div className="tidy5e-embedded-panel">
            {pending.length > 0 && (
              <>
                <h4 className="font-title-small color-text-gold">Escolhas pendentes</h4>
                <ul className="unlist">
                  {pending.map((p, i) => (
                    <li key={i} className="font-default-small">
                      {p.source.name}: {humanizeId(p.choiceId)} ({p.count})
                    </li>
                  ))}
                </ul>
              </>
            )}
            {issues.map((issue, i) => (
              <p key={i} className={issue.severity === 'error' ? 'error' : 'color-text-lighter font-default-small'}>
                {issue.message}
              </p>
            ))}
          </div>
        )}

        {/* Build / Level-up Panel (projeto_rpg derived choices) */}
        {canBuild && slots.buildPanel && (
          <div className="tidy5e-embedded-panel" ref={buildPanel} tabIndex={-1} aria-label="Progressão do personagem">
            {slots.buildPanel({ ctx, progressionRequest: panelActive ? ctx.progressionRequest : undefined, onProgressionRequestHandled: ctx.onProgressionRequestHandled, panelActive })}
          </div>
        )}


      <div className="tidy-table-container">
        {sections.length > 0 && <FeatureTables ctx={ctx} controls={controls} sections={sections} />}
        {activities.length > 0 && <TidyItemTable sectionKey={activityKey} title="Atividades de características" rows={activities} controls={controls} columns={ACTIVITY_COLUMNS}
          headerEnd={canEdit && slots.featureUses && ctx.selectTab && <TooltipButton type="button" className="button button-borderless button-icon-only" title="Abrir ações do Host" aria-label="Abrir ações do Host" onClick={() => ctx.selectTab?.('actions')}><i className="fas fa-bolt" aria-hidden="true" /></TooltipButton>}
          renderRow={(row, columns) => {
            const feature = row.originFeatureId === undefined ? undefined : sheet.features.find(entry =>
              entry.source.id === row.source.id && entry.source.kind === row.source.kind && entry.feature.id === row.originFeatureId);
            const canUse = canUseActivity(row);
            const useOpen = canUse && selectedActivity === row.id;
            return <TidyItemRow key={row.id} id={row.id} kind="feat" name={row.name} icon="feature" iconExpands={false}
              subtitle={[row.source.name, row.activation].filter(Boolean).join(' · ')} columns={columns}
              expanded={expandedActivity === row.id}
              onExpand={feature ? () => setExpandedActivity(previous => previous === row.id ? null : row.id) : undefined}
              summary={feature?.feature.description}
              onUse={canUse ? () => setSelectedActivity(previous => previous === row.id ? null : row.id) : undefined}
              useLabel={`Opções de ${row.name}`} useExpanded={useOpen} useIcon="fas fa-bolt"
              afterRow={useOpen && <InlineFeatureOptions ctx={ctx} title={row.name} activityIds={[row.id]} onClose={() => setSelectedActivity(null)} />}
              cell={key => key === 'activation' ? row.activation ?? '—' : key === 'uses' ? <span className="inline-uses" title={row.resource ?? 'Recurso não informado'}>{row.balance ?? '—'}</span> : row.costLabel ?? '—'} />;
          }} />}
        {!sections.length && !activities.length && <div className="features-empty empty-state-container">Nenhuma característica encontrada.{canBuild && !controls.search.trim() && category === 'all' && <button type="button" className="button button-tertiary" onClick={focusBuild}><i className="fas fa-plus" aria-hidden="true" /> Abrir progressão</button>}</div>}
      </div>
      {canBuild && <div className="sheet-footer flexrow features-footer"><div className="footer-content-right flexrow">
        <button type="button" className="button button-primary flexshrink" onClick={focusBuild}><i className="fas fa-book-atlas" aria-hidden="true" /> Progressão</button>
      </div></div>}
    </div>
  </div>;
}
