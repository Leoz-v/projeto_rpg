import { confirmAction } from '../../../store/confirm';
import { TooltipButton } from '../tooltips/TooltipButton';
import { useTabPanelAttributes, useTabPanelActive } from '../components/TidyPersistentTab';
import { applyCustomSections, appendGlobalSections } from '../features/custom-item-sections';
import { SectionAssignmentAction } from '../components/SectionAssignmentAction';
import { RowActionsColumn } from '../components/RowActionsColumn';
import { RowExtensionActions } from '../components/RowExtensionActions';
import { buildRowExtensionItems, characterRowCommandContext, emptyRowExtensionItems, type RowExtensionItems } from '../extensions/row-commands';
import { resolveRowActions, getRowActionWidthRems, INVENTORY_ROW_ACTIONS } from '../features/row-actions';
import { SheetPins } from '../components/SheetPins';
import { ActorInventoryFooter } from '../components/ActorInventoryFooter';
import { FavoriteAction, ItemsActionBar, TidyItemRow, TidyItemTable, matchesItem, sortItems, useItemTableControls, type ItemTableControls, type ItemColumn } from '../components/TidyItemTable';
import { Fragment, useRef, useState } from 'react';
import { useTidyContextMenu } from '../context-menu/FloatingContextMenu';
import { useTidySetting } from '../settings/store';
import { buildItemContextMenu } from '../context-menu/builders';
import { inventoryActivityRoute, visibleInventoryRow } from '../features/inventory-activity';
import { InventoryWorkspace } from '../components/InventoryWorkspace';
import { useMeasurements, weightUnitLabel } from '../../../store/measurements';
import { formatWeight } from '../components/EncumbranceBar';
import { CompendiumBrowser } from '../components/CompendiumBrowser';
import { InlineContainerTables, containerForest, filterContainerForest, containerSectionKeys, containerSectionOptions } from '../components/InlineContainerTables';
import { rootInventoryDrag, writeHostInventoryDrag } from '../features/host-inventory-drag';
import type { InventoryLine } from '../host-api';
import { canEquip } from '../features/favorite-item-context';
import type { TidyCharacterContext } from '../types';
import { type ContainerCurrencyDraft } from '../sheets/container-currency';

import { INVENTORY_GROUPS, inventoryRowPresentation, inventoryUses } from '../features/inventory-row-presentation';
import { ItemReferenceDescription } from '../components/ItemReferenceDescription';

export function InventoryTab({ ctx }: { ctx: TidyCharacterContext }) {
  const panel = useTabPanelAttributes('inventory');
  const panelActive = useTabPanelActive();
  const { sheet, canEdit, slots } = ctx;
  const controls = useItemTableControls(ctx.character.id, 'inventory', 'character', ctx.canEdit && ctx.unlocked);
  const [showAddDrawer, setShowAddDrawer] = useState(false);
  if ((!panelActive || !controls.canConfigure) && showAddDrawer) setShowAddDrawer(false);
  const toggleDrawer = () => { if (panelActive && controls.canConfigure) setShowAddDrawer(value => !value); };
  const [filter, setFilter] = useState<'all' | 'equipped' | 'attuned'>('all');

  const [currencyDraft, setCurrencyDraft] = useState<ContainerCurrencyDraft | null>(null);

  const sections = inventorySections(ctx, controls, sheet.inventory.filter(line => filter === 'all' || line[filter]), filter==='all');
  const inspector=useInventoryInspector(ctx,controls,sections);
  const containers = filter === 'all' ? filterContainerForest(containerForest(sheet.containers ?? []), controls.search) : [];
  const sectionKeys = [...sections.map(section => section.key), ...containerSectionKeys(containers)];



  return (
    <div {...panel} aria-label="Inventário">
      <ItemsActionBar controls={controls} sectionKeys={sectionKeys} configSections={[...inventorySections(ctx, {...controls,search:''}).map(section => ({key:section.key,label:section.title})), ...containerSectionOptions(containerForest(sheet.containers ?? []))]} placeholder="Filtrar inventário…">
        <div className="button-group" role="group" aria-label="Filtros de inventário">
          <TooltipButton type="button" className={`button button-secondary button-toggle${filter === 'equipped' ? ' active' : ''}`} aria-label="Equipados" title="Equipados" data-filter-text="Equipados" data-filter-abbr="Equip." aria-pressed={filter === 'equipped'} onClick={() => setFilter(value => value === 'equipped' ? 'all' : 'equipped')}>Equipados</TooltipButton>
          <TooltipButton type="button" className={`button button-secondary button-toggle${filter === 'attuned' ? ' active' : ''}`} aria-label="Sintonizados" title="Sintonizados" data-filter-text="Sintonizados" data-filter-abbr="Sint." aria-pressed={filter === 'attuned'} onClick={() => setFilter(value => value === 'attuned' ? 'all' : 'attuned')}>Sintonizados</TooltipButton>
        </div>
        {controls.canConfigure && <TooltipButton type="button" className="button button-icon-only button-secondary" aria-label={ctx.isGm ? 'Adicionar item do compêndio' : 'Gerenciar inventário'} aria-expanded={showAddDrawer} onClick={toggleDrawer}><i className="fas fa-book-atlas" /></TooltipButton>}
      </ItemsActionBar>

      <div className="tab-content">
        <SheetPins ctx={ctx} tab="inventory" search={controls.search} renderControls={pinControl =>
          <InventoryWorkspace load={sheet.inventoryLoad}
            strength={ctx.abilities.find(ability => ability.key === 'str')?.score} size={ctx.sizeLabel}
            pinControl={pinControl}
            management={controls.canConfigure && slots.inventoryContainers ? () => slots.inventoryContainers?.({ ctx }) : undefined}
            suppressManagement={Boolean(showAddDrawer && canEdit && slots.inventoryDrawer)} />
        } />
        {/* Full projeto_rpg Compendium Add-Item Drawer */}
        {panelActive && showAddDrawer && controls.canConfigure && (
          <div className="tidy5e-embedded-panel">
            {slots.inventoryDrawer ? slots.inventoryDrawer({ ctx }) : <CompendiumBrowser ctx={ctx} />}
          </div>
        )}


        <div className="tidy-table-container">
          {controls.orderSections([
            ...sections.map(section => ({key:section.key, content:<InventoryTables ctx={ctx} controls={controls} sections={[section]} onInspect={inspector.inspect} />})),
            ...(containers.length ? [{key:'containers:root',content:<InlineContainerTables ctx={ctx} controls={controls} nodes={containers} />}] : []),
          ]).map(section => <Fragment key={section.key}>{section.content}</Fragment>)}
          {!sectionKeys.length && <div className="empty-state-container">{sheet.inventory.length === 0 && !sheet.containers?.length ? (ctx.isGm && controls.canConfigure ? 'O inventário está vazio. Use Adicionar item para buscar no compêndio.' : 'O inventário está vazio.') : 'Nenhum item corresponde à busca.'}</div>}
        </div>
        {inspector.sheet}
        <ActorInventoryFooter ctx={ctx} variant="inline" draft={currencyDraft} setDraft={setCurrencyDraft} />
      </div>

      <ActorInventoryFooter ctx={ctx} variant="pinned" draft={currencyDraft} setDraft={setCurrencyDraft} onBrowse={controls.canConfigure ? toggleDrawer : undefined} />

    </div>
  );
}

/** Native InventoryTable sections; keep host-specific item types and unknowns. */
export function inventorySections(ctx: TidyCharacterContext, controls: ItemTableControls, source: readonly InventoryLine[] = ctx.sheet.inventory, includeEmpty=true) {
  const presentations = new Map(source.map(line => [line.instanceId, inventoryRowPresentation(line, ctx.sheetView.inventoryDetails)]));
  const grouped = INVENTORY_GROUPS.map(({key,label}) => ({
    key: 'inventory:' + key, title: label,
    rows: sortItems(source.filter(line => presentations.get(line.instanceId)?.group === key), controls.sort, line => line.name),
  })).filter(section => section.rows.length);
  return appendGlobalSections(applyCustomSections(grouped,'inventory',controls.customSections.assignments,line=>'item:'+line.instanceId).map(section=>({...section,rows:sortItems(section.rows.filter(line=>matchesItem(controls.search,line.name,section.title,presentations.get(line.instanceId)?.subtitle ?? '')),controls.sort,line=>line.name)})).filter(section=>section.rows.length),'inventory',controls.emptyGlobalSections,includeEmpty&&!controls.search.trim());
}

// The inspector belongs to the tab, not a category table: identification or
// classification may move the same authoritative instance to another section.
export function useInventoryInspector(ctx:TidyCharacterContext, controls:ItemTableControls, sections:ReturnType<typeof inventorySections>) {
  const active=useTabPanelActive();
  const [selected,setSelected]=useState<string|null>(null);
  const visible=selected!==null&&active&&visibleInventoryRow(selected,sections,controls.layout.sections.hidden,controls.collapsed);
  const matches=visible?ctx.sheet.inventory.filter(line=>line.instanceId===selected):[];
  const item=matches.length===1?matches[0]:undefined;
  if(selected!==null&&!item)setSelected(null);
  return {inspect:(id:string)=>setSelected(id),sheet:item&&ctx.slots.inventoryItemSheet?.({ctx,line:item,onClose:()=>setSelected(null)})};
}

export function InventoryTables({ ctx, controls, sections, showActivityUses = false, onInspect }: { ctx: TidyCharacterContext; controls: ItemTableControls; sections: ReturnType<typeof inventorySections>; showActivityUses?: boolean; onInspect:(id:string)=>void }) {
  const { character, sheet, canEdit, actions, slots } = ctx;
  const panelActive = useTabPanelActive();
  const { openMenu } = useTidyContextMenu();
  const [menusEnabled] = useTidySetting('useContextMenu');
  const latest = useRef({ctx,controls,sections,panelActive,menusEnabled});
  latest.current = {ctx,controls,sections,panelActive,menusEnabled};
  const currentLine = (line: InventoryLine) => {
    const now=latest.current;
    if(!now.panelActive || now.ctx.character.id!==character.id || !visibleInventoryRow(line.instanceId,now.sections,now.controls.layout.sections.hidden,now.controls.collapsed))return undefined;
    const matches=now.ctx.sheet.inventory.filter(item=>item.instanceId===line.instanceId);
    return matches.length===1 && JSON.stringify(matches[0])===JSON.stringify(line) ? now.ctx : undefined;
  };
  const dragPayload = (line:InventoryLine, current:TidyCharacterContext) => rootInventoryDrag(current.character.id,line,current.sheet.inventory,{
    editable:current.canEdit && current.unlocked,inCombat:current.view.state.combat!==null,transformed:!!current.character.form,hasManager:current.slots.inventoryContainers!==undefined,pactInstanceId:current.sheet.pactWeapon?.instanceId,
  });
  const remove = async (line: InventoryLine) => {
    const before = currentLine(line);
    if(!before?.canEdit || !before.unlocked || !(await confirmAction({ title: 'Remover '+line.name+'?', action: 'Remover', danger: true })))return;
    const now=currentLine(line);
    if(now?.canEdit && now.unlocked)void now.actions.removeItem(line.instanceId);
  };
  const [usingId, setUsingId] = useState<string | null>(null);
  const visible = (id: string) => panelActive && visibleInventoryRow(id, sections, controls.layout.sections.hidden, controls.collapsed);
  if (usingId !== null && (!canEdit || !visible(usingId))) setUsingId(null);
  const route = (line: InventoryLine) => inventoryActivityRoute(line, { canEdit: canEdit && panelActive, useForm: !!slots.itemUseForm, chargesForm: !!slots.itemChargesControl, itemSheet: !!slots.inventoryItemSheet });
  const { weight: weightUnit } = useMeasurements();
  const unitLabel = weightUnitLabel(weightUnit);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const columns: ItemColumn[] = [{ key: 'quantity', label: 'Qtd', widthRems: 5, priority: 3 }];
  if (showActivityUses || sections.some(section => section.rows.some(line => inventoryUses(line).length))) columns.push({ key: 'uses', label: 'Usos', widthRems: 4, priority: 2 });
  if (!showActivityUses && sheet.inventoryLoad) columns.push({ key: 'weight', label: `Peso (${unitLabel})`, widthRems: 5, priority: 1 });
  return <>
    {controls.orderSections(sections).map(section => {
      const rowKeys = (line: InventoryLine) => controls.actionKeys('inventory', resolveRowActions(INVENTORY_ROW_ACTIONS, {
        editable: canEdit && panelActive, inspect: slots.inventoryItemSheet !== undefined,
        read: route(line) === 'scroll', use: ['inline', 'sheet'].includes(route(line) ?? ''),
        equip: canEquip(line), attune: line.requiresAttunement,
      }));
      const extensions = new Map<InventoryLine, RowExtensionItems>();
      if (panelActive && !controls.collapsed.has(section.key) && !controls.layout.sections.hidden.includes(section.key) && ctx.api.getRegisteredRowCommands().length) {
        for (const line of section.rows) {
          const makeContext = (current: TidyCharacterContext, tab: string) =>
            characterRowCommandContext(current.character.id, current.canEdit, tab, section.key, 'inventory', line.instanceId, line.instanceId, line.name);
          const initial = makeContext(ctx, controls.tab);
          if (initial) extensions.set(line, buildRowExtensionItems({ api: ctx.api, context: initial }, placement => {
            const now = latest.current;
            if (placement === 'menu' && !now.menusEnabled) return;
            const current = currentLine(line);
            if (!current || now.controls.collapsed.has(section.key) || now.controls.layout.sections.hidden.includes(section.key) ||
                !now.sections.some(candidate => candidate.key === section.key && candidate.rows.some(row => row.instanceId === line.instanceId))) return;
            const context = makeContext(current, now.controls.tab);
            return context ? { api: current.api, context, onError: current.setErrorBanner } : undefined;
          }));
        }
      }
      const actionWidth = getRowActionWidthRems(section.rows, line => [...rowKeys(line), ...(extensions.get(line)?.inline.map(item => item.id) ?? [])]);
      return <TidyItemTable key={section.key} sectionKey={section.key} title={section.title} rows={section.rows} columns={columns} actionWidthRems={actionWidth} controls={controls}
        renderRow={(line, visible) => {
          const rowExtensions = extensions.get(line) ?? emptyRowExtensionItems;
          const favKey = 'item:' + line.instanceId;
          const draggable = dragPayload(line,ctx)!==null;
          const inspect = slots.inventoryItemSheet ? () => onInspect(line.instanceId) : undefined;
          const activity = route(line);
          const use = activity === 'scroll' ? () => { void actions.readItem(line.instanceId); } :
            activity === 'sheet' ? inspect : activity === 'inline' ? () => setUsingId(value => value === line.instanceId ? null : line.instanceId) : undefined;
          const inlineOpen = activity === 'inline' && usingId === line.instanceId;
          const chargeControls = line.charges != null || line.spells != null;
          const quantity = <span className="character-item-quantity">
            {canEdit && <TooltipButton type="button" className="button button-borderless button-icon-only"
              aria-label="Diminuir quantidade" disabled={line.quantity <= 1}
              onClick={() => { void actions.setQuantity(line.instanceId, line.quantity - 1); }}>
              <i className="fas fa-minus" aria-hidden="true" />
            </TooltipButton>}
            <span className="font-data-medium">× {line.quantity}</span>
            {canEdit && <TooltipButton type="button" className="button button-borderless button-icon-only"
              aria-label="Aumentar quantidade"
              onClick={() => { void actions.setQuantity(line.instanceId, line.quantity + 1); }}>
              <i className="fas fa-plus" aria-hidden="true" />
            </TooltipButton>}
          </span>;
          const open = expanded.has(line.instanceId);
          const toggle = () => setExpanded(previous => {
            const next = new Set(previous);
            if (next.has(line.instanceId)) next.delete(line.instanceId); else next.add(line.instanceId);
            return next;
          });
          const uses = inventoryUses(line);
          const presentation = inventoryRowPresentation(line, ctx.sheetView.inventoryDetails);
          const rowActionKeys = rowKeys(line);
          const name = line.name + (line.scroll?.spell != null ? ': ' + line.scroll.spell : '');
          return <TidyItemRow key={line.instanceId} id={line.instanceId} kind={presentation.group} name={name} icon={presentation.icon} className={presentation.rarityClass}
            image={line.unidentifiedDescription===undefined?ctx.sheetView.inventoryDetails?.[line.instanceId]?.image:undefined}
            subtitle={presentation.subtitle} expandLabel={name} equipped={line.equipped} useIcon={activity === 'scroll' ? 'fa-solid fa-scroll' : 'fa-solid fa-bolt'} useLabel={activity === 'scroll' ? 'Ler ' + name : 'Usar ' + name} onUse={use} onOpen={inspect} onExpand={toggle} expanded={open}
            onContextMenu={menusEnabled && panelActive ? event => openMenu(event, [...buildItemContextMenu({
              canEdit: canEdit && panelActive, equipped: line.equipped, attuned: line.attuned, requiresAttunement: line.requiresAttunement,
              isFavorite: ctx.favorites.has(favKey), onUse: use ? () => { if(currentLine(line)?.canEdit) use(); } : undefined,
              onInspect: inspect ? () => { if(currentLine(line)?.slots.inventoryItemSheet) inspect(); } : undefined,
              onToggleEquip: canEquip(line) ? () => { const now=currentLine(line); if(now?.canEdit)void now.actions.toggleEquip(line.instanceId,!line.equipped); } : undefined,
              onToggleAttune: line.requiresAttunement ? () => { const now=currentLine(line); if(now?.canEdit)void now.actions.toggleAttune(line.instanceId,!line.attuned); } : undefined,
              onToggleFavorite: () => { const now=currentLine(line); if(now && now.favorites.has(favKey)===ctx.favorites.has(favKey))now.toggleFavorite(favKey); },
              onDelete: controls.canConfigure ? () => remove(line) : undefined,
            }), ...rowExtensions.menu], ctx.theme) : undefined}
            summary={<div className="inventory-row-summary flexcol">
              <div className="flexrow inventory-row-summary-stats"><span>Quantidade:</span>{quantity}
                {line.totalWeight !== undefined && <span>Peso total: {formatWeight(line.totalWeight)} {unitLabel}</span>}
                {uses.map((entry, index) => <span key={index}>{entry.label}: {entry.summary}</span>)}
                {inspect && <TooltipButton type="button" className="button button-tertiary" aria-label="Abrir ficha do item" onClick={inspect}><i className="fas fa-book-open" /> Abrir ficha</TooltipButton>}
              </div>
              {presentation.description&&<ItemReferenceDescription text={presentation.description} />}
            </div>}
            onDragStart={draggable && panelActive ? event => {
              const now=currentLine(line);
              const payload=now?dragPayload(line,now):null;
              if(!payload||!writeHostInventoryDrag(event.dataTransfer,payload)){event.preventDefault();return;}
            } : undefined}
            state={<>
              {line.equipped && !rowActionKeys.includes('equip') && <i className="fa-solid fa-hand-fist equip-icon color-text-lightest item-state-indicator" title="Equipado" role="img" aria-label="Equipado" />}
              {line.requiresAttunement && !rowActionKeys.includes('attune') && <i title={line.attuned ? 'Sintonizado' : 'Não sintonizado'} aria-label={line.attuned ? 'Sintonizado' : 'Não sintonizado'} role="img" className={`item-state-indicator ${line.attuned ? 'fas fa-sun color-icon-theme-highlight highlighted' : 'far fa-sun color-text-lightest'}`} />}
              {line.unidentifiedDescription === undefined && line.active === false && <i className="fas fa-circle-minus color-text-lightest item-state-indicator" title="Efeitos do item inativos" role="img" aria-label="Efeitos do item inativos" />}
            </>}
            columns={visible} actionWidthRems={actionWidth} cell={key => key === 'quantity' ? quantity : key === 'uses' ? <span className="inline-uses" title={uses.map(entry => entry.label + ': ' + entry.summary).join(' \u00b7 ') || 'Sem usos limitados'}>{uses.length === 1 ? uses[0]?.summary : uses.length > 1 ? uses.length + ' reservas' : '\u2014'}</span> : <span className="font-data-small" title={line.unitWeight === undefined ? 'Peso não informado' : `${formatWeight(line.unitWeight)} ${unitLabel} por unidade`}>{line.totalWeight === undefined ? '—' : formatWeight(line.totalWeight)}</span>}
            actions={<><RowActionsColumn keys={rowActionKeys} renderers={{
              section: () => <SectionAssignmentAction controls={controls} id={favKey} name={line.name} />,
          favorite: () => <FavoriteAction active={ctx.favorites.has(favKey)} toggle={() => ctx.toggleFavorite(favKey)} />,
              inspect: () => <TooltipButton type="button" className="button button-borderless button-icon-only" aria-label="Abrir ficha do item" onClick={inspect}><i className="fas fa-book-open" /></TooltipButton>,
              read: () => <TooltipButton type="button" className="button button-borderless button-icon-only" title="Ler pergaminho" aria-label="ler" onClick={() => { void actions.readItem(line.instanceId); }}><i className="fas fa-scroll color-text-gold" /></TooltipButton>,
              use: () => <TooltipButton type="button" className="button button-borderless button-icon-only" title="Usar item" aria-label="usar" aria-expanded={activity === 'inline' ? inlineOpen : undefined} onClick={use}><i className={`fas fa-bolt ${inlineOpen ? 'color-text-gold' : 'color-text-lightest'}`} /></TooltipButton>,
              equip: () => <TooltipButton type="button" role="checkbox" aria-checked={line.equipped} className="button button-borderless button-icon-only" title={line.equipped ? 'Desequipar' : 'Equipar'} aria-label="equipado" onClick={() => { void actions.toggleEquip(line.instanceId, !line.equipped); }}><i className={`fas fa-hand-fist ${line.equipped ? 'color-text-gold' : 'color-text-lightest'}`} /></TooltipButton>,
              attune: () => <TooltipButton type="button" role="checkbox" aria-checked={line.attuned} className="button button-borderless button-icon-only" title={line.attuned ? 'Encerrar sintonia' : 'Sintonizar'} aria-label="sintonizado" onClick={() => { void actions.toggleAttune(line.instanceId, !line.attuned); }}><i className={`fas fa-sun ${line.attuned ? 'color-text-gold' : 'color-text-lightest'}`} /></TooltipButton>,
              remove: () => <TooltipButton type="button" className="button button-borderless button-icon-only" title="Remover item" aria-label="Remover item" onClick={() => remove(line)}><i className="fas fa-trash color-text-lighter" /></TooltipButton>,
            }} /><RowExtensionActions actions={rowExtensions.inline} /></>}
            afterRow={inlineOpen && canEdit && panelActive ? <div className="tidy5e-embedded-panel inventory-inline-controls flexrow">
              <TooltipButton type="button" className="button button-borderless button-icon-only" aria-label="Fechar controles de item" onClick={() => setUsingId(null)}><i className="fas fa-times" aria-hidden="true" /></TooltipButton>
              {chargeControls && slots.itemChargesControl?.({ ctx, line })}
              {line.use != null && slots.itemUseForm?.({ ctx, line, onDone: () => setUsingId(null) })}
            </div> : undefined} />;
        }} />;
    })}
  </>;
}
