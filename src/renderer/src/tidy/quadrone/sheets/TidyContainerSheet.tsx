import {useDragCancellation} from '../features/use-drag-cancellation';
import { useConfiguredTabs } from '../settings/sheet-configuration';
import { TidyTabs } from '../components/TidyTabs';
import { TidyPersistentTab, tabPanelAttributes } from '../components/TidyPersistentTab';
import { GameIcon } from '../components/GameIcon';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { ItemsActionBar, TidyItemTable, TidyItemRow, useItemTableControls } from '../components/TidyItemTable';
import { calculateRowActionWidthRems } from '../features/row-actions';
import { containerInventorySections, containerInventoryColumns, containerItemValue, inlineContainerStatus, containerHasMatchingDescendant, canDropIntoContainer } from './container-inventory';
import { InlineContainerContents, NestedCapacityCell } from './InlineContainerContents';
import { ContainerCapacityBar } from '../components/ContainerCapacityBar';
import { capacityPresentation } from './container-capacity';
import { type ProjetoRpgTidyApi, tidy5eProjetoRpgApi, useTidyExtensions } from '../ProjetoRpgTidyApi';
import { TidyContextMenuProvider, useTidyContextMenu } from '../context-menu/FloatingContextMenu';
import { TidyMenuButton } from '../context-menu/TidyMenuButton';
import { buildItemContextMenu } from '../context-menu/builders';
import { createDropZoneHandlers, type TidyDragPayload } from '../features/drag-and-drop';
import type { Currency, TidyContainerItem, TidyContainerSheetData } from '../host-api';
import { humanizeId } from '../labels';
import { useTidyTheme } from '../theme/engine';
import type { EmbeddedThemeParent } from '../theme/types';
import { useId } from 'react';
import { ContainerCapacityTooltip } from '../tooltips/QuadroneTooltips';
import { TidyTooltip } from '../tooltips/TooltipPortal';
import type { TidyTheme } from '../types';
import { SheetWindow } from './SheetWindow';
import { SheetProse } from '../components/SheetProse';
import { ItemArtwork } from './item/ItemArtwork';
import { extensionEnabled, SafeExtension } from '../components/ExtensionBoundary';
import { useTidySettings, useTidySettingsStore } from '../settings/store';
import { containerCurrencyEditResult, type ContainerCurrencyDraft } from './container-currency';

export interface TidyContainerSheetProps {
  /** Explicit Host-confirmed parent for embedded appearance. */
  themeParent?: EmbeddedThemeParent;
  container: TidyContainerSheetData;
  identificationPanel?: ReactNode;
  canEdit?: boolean;
  onRemoveItem?: (itemId: string) => void;
  onOpenItem?: (itemId: string) => void;
  canOpenItem?: (itemId: string) => boolean;
  onBack?: () => void;
  onDropItem?: (payload: TidyDragPayload) => void;
  onCreateItem?: () => void;
  onBrowseItems?: () => void;
  onUpdateCurrency?: (currency: Currency) => void;
  floating?: boolean;
  onClose: () => void;
  api?: ProjetoRpgTidyApi;
}

type ContainerTabId = 'contents' | 'details' | (string & {});

const CURRENCIES = [
  { key: 'pp', abbr: 'PL', label: 'Platina' },
  { key: 'gp', abbr: 'PO', label: 'Ouro' },
  { key: 'ep', abbr: 'PE', label: 'Electro' },
  { key: 'sp', abbr: 'PP', label: 'Prata' },
  { key: 'cp', abbr: 'PC', label: 'Cobre' },
] as const;

/**
 * React port of `Tidy5eContainerSheetQuadrone` (`ContainerSheet.svelte`).
 */
export function TidyContainerSheet(props: TidyContainerSheetProps) {
  const { scope } = useTidySettingsStore();
  const key = JSON.stringify([scope?.campaignId, scope?.playerId, props.container.id, props.canEdit ?? false]);
  return <TidyContextMenuProvider key={key}><ContainerSheetInstance {...props} /></TidyContextMenuProvider>;
}

function ContainerSheetInstance({
  container,themeParent,identificationPanel,
  canEdit = false,
  onRemoveItem,
  onOpenItem,
  canOpenItem,
  onBack,
  onDropItem,
  onCreateItem,
  onBrowseItems,
  onUpdateCurrency,
  floating = false,
  onClose,
  api = tidy5eProjetoRpgApi,
}: TidyContainerSheetProps) {
  useTidyExtensions(api);
  const [activeTab, setActiveTab] = useState<ContainerTabId>('contents');
  const [theme, setTheme] = useState<TidyTheme>(api.config.defaultTheme);
  const controls = useItemTableControls(container.id, 'contents');
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const { useContextMenu } = useTidySettings();
  const [currencyDraft, setCurrencyDraft] = useState<ContainerCurrencyDraft | null>(null);
  const currencyDraftRef = useRef<ContainerCurrencyDraft | null>(null);
  const [currencyError, setCurrencyError] = useState('');
  const currencyHost = useRef({ currency: container.currency, canEdit, onUpdateCurrency });
  currencyHost.current = { currency: container.currency, canEdit, onUpdateCurrency };
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; currencyDraftRef.current = null; }; }, []);
  const updateCurrencyDraft = (draft: ContainerCurrencyDraft | null) => {
    currencyDraftRef.current = draft;
    setCurrencyDraft(draft);
  };
  useEffect(() => {
    if (!canEdit || !onUpdateCurrency) {
      currencyDraftRef.current = null;
      setCurrencyDraft(null);
      setCurrencyError('');
    }
  }, [canEdit, onUpdateCurrency]);
  const commitCurrency = (key: keyof Currency) => {
    const draft = currencyDraftRef.current;
    if (!draft || draft.key !== key) return;
    updateCurrencyDraft(null);
    const current = currencyHost.current;
    if (!mounted.current || !current.canEdit || !current.onUpdateCurrency) return;
    // Focusing and leaving without editing must never overwrite a host update.
    if (draft.text === String(draft.original)) return;
    const result = containerCurrencyEditResult(current.currency, draft);
    if (result.status === 'updated') { setCurrencyError(''); current.onUpdateCurrency(result.currency); }
    else if (result.status === 'conflict') setCurrencyError('A quantidade mudou no Host. Confira o saldo e tente novamente.');
    else if (result.status === 'invalid') setCurrencyError('Informe uma quantidade inteira não negativa ou um ajuste válido (+N, -N).');
    else setCurrencyError('');
  };
  const [dragOver, setDragOver] = useState(false);
  useDragCancellation(()=>setDragOver(false));
  const { openMenu, closeMenu } = useTidyContextMenu();
  const sheetElementId=useId();
  const themeTarget={id:container.id,documentName:'Item',type:'container',parent:themeParent,sheetElementId};
  useTidyTheme(themeTarget);

  const allSections = containerInventorySections(container.items);
  const searching = controls.search.trim() !== '';
  const sections = controls.orderSections(containerInventorySections(container.items, controls.search, controls.sort, [container.id]));
  const sectionKeys = sections.map(section => section.key);
  const tableControls = searching ? {...controls, collapsed: new Set<string>()} : controls;
  const actionCount = (canEdit && onRemoveItem ? 1 : 0) + (onOpenItem ? 1 : 0);
  const actionWidth = actionCount ? calculateRowActionWidthRems(useContextMenu ? 1 : actionCount) : 0;

  const cap = container.capacity;
  const capDisplay = cap ? capacityPresentation(cap) : undefined;
  const itemOpen = (id: string) => !!onOpenItem && (canOpenItem?.(id) ?? true);

  const sheetCtx = { sheetKind: 'container' as const, container, canEdit };
  const headerControls = api
    .getRegisteredHeaderControls()
    .filter((c) => extensionEnabled(c.id, c.visible, sheetCtx));
  const customTabs = api
    .getRegisteredContainerTabs()
    .filter((t) => extensionEnabled(t.id, t.enabled, sheetCtx));
  const builtInTabs = [
    { id: 'contents', title: `Conteúdo (${container.items.length})`, iconClass: 'fas fa-box-open' },
    { id: 'details', title: 'Detalhes', iconClass: 'fas fa-sliders' },
  ];
  const availableCustomTabs = customTabs.filter(tab => !builtInTabs.some(builtIn => builtIn.id === tab.id));
  const tabs = useConfiguredTabs([...builtInTabs, ...availableCustomTabs], { documentName: 'Item', type: 'container', id: container.id });
  const selectedTab = tabs.some(tab => tab.id === activeTab) ? activeTab : tabs[0]?.id ?? 'contents';
  if (activeTab !== selectedTab) setActiveTab(selectedTab);
  const inventoryHost = useRef({ container, canEdit, onRemoveItem, onOpenItem, canOpenItem, selectedTab, onDropItem, onCreateItem, onBrowseItems });
  inventoryHost.current = { container, canEdit, onRemoveItem, onOpenItem, canOpenItem, selectedTab, onDropItem, onCreateItem, onBrowseItems };
  useEffect(() => {
    if (selectedTab !== 'contents' || !canEdit || !onDropItem) setDragOver(false);
    if (selectedTab !== 'contents') closeMenu();
  }, [selectedTab, canEdit, onDropItem, closeMenu, container.id]);
  const inventoryActive = () => mounted.current && inventoryHost.current.selectedTab === 'contents' && inventoryHost.current.container.id === container.id;
  const dropHandlers = canEdit && onDropItem && selectedTab === 'contents' ? createDropZoneHandlers({
    accept: ['item','compendium-item'],
    canTarget: event => {
      const current = inventoryHost.current;
      // Inline views are read-only; reject even the dragover feedback there.
      return inventoryActive() && current.canEdit && !!current.onDropItem &&
        !(event.target instanceof Element && event.target.closest('[data-tidy-container-id]'));
    },
    canDrop: payload => {
      const current=inventoryHost.current;
      return canDropIntoContainer(payload,current.container.id,current.container.items);
    },
    onDrop: payload => { inventoryHost.current.onDropItem?.(payload); },
    onDragStateChange: over => { if (inventoryActive()) setDragOver(over); },
  }) : {};
  const inventoryAction = (action: 'create' | 'browse') => {
    const current = inventoryHost.current;
    if (!inventoryActive() || !current.canEdit) return;
    if (action === 'create') current.onCreateItem?.(); else current.onBrowseItems?.();
  };
  const currentRow = (item: TidyContainerItem) => {
    const current = inventoryHost.current;
    if (!mounted.current || current.selectedTab !== 'contents' || current.container.id !== container.id || !item.id || item.id === current.container.id) return undefined;
    const rows = current.container.items.filter(row => row.id === item.id);
    return rows.length === 1 ? rows[0] : undefined;
  };
  const openItem = (item: TidyContainerItem) => {
    const current = inventoryHost.current;
    if (currentRow(item) && (current.canOpenItem?.(item.id) ?? true)) current.onOpenItem?.(item.id);
  };
  const removeItem = (item: TidyContainerItem) => {
    const current = inventoryHost.current;
    const row = currentRow(item);
    // Compare the direct row fields; nested read-only projections may be cyclic.
    if (row && current.canEdit && row.name === item.name && row.kind === item.kind && row.quantity === item.quantity && row.weight === item.weight && row.rarity === item.rarity && row.equipped === item.equipped) current.onRemoveItem?.(item.id);
  };
  const toggleItem = (id: string) => setExpanded(previous => {
    const next = new Set(previous);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  return (
    <SheetWindow
      extensionApi={api}
      floating={floating}
      itemLayout
      sheetClass="container item"
      sheetId={container.id}
      themeTarget={themeTarget}
      title={container.name}
      subtitle="Recipiente"
      iconClass="fas fa-backpack"
      theme={theme}
      onToggleTheme={() => {
        setTheme((t) => (t === 'theme-dark' ? 'theme-light' : 'theme-dark'));
      }}
      headerControls={headerControls}
      controlContext={sheetCtx}
      onClose={onClose}
    >
      <aside className="sidebar theme-dark">
        <ItemArtwork image={container.image} name={container.name} icon="fas fa-backpack" />
        <div>
          <h4>Recipiente</h4>
          <ul className="pills stacked">
            {capDisplay && <li className="pill"><span><span className="color-text-lighter fw-normal">Capacidade: </span>{capDisplay.maximum} <span className="color-text-lighter fw-normal">{capDisplay.units}</span></span></li>}
            <li className="pill centered">{container.items.length} itens</li>
            {container.weightlessContents && <li className="pill centered">Conteúdo sem peso</li>}
          </ul>
        </div>
        <div>
          <h4 className="currency-header">Moedas</h4>
          <div className="currencies">
            {CURRENCIES.map(({ key, abbr, label }) => (
                      <label key={key} className="input-group" title={label}>
                        <GameIcon name="coin" className={`currency ${key}`} />
                        <input
                          type="text"
                          inputMode="text"
                          aria-label={label}
                          data-tidy-field={'currency.' + key}
                          className={`currency-item currency-${key}`}
                          value={currencyDraft?.key === key ? currencyDraft.text : container.currency[key]}
                          disabled={!canEdit || !onUpdateCurrency}
                          onFocus={e => {
                            if (!canEdit || !onUpdateCurrency) return;
                            setCurrencyError('');
                            updateCurrencyDraft({ key, text: String(container.currency[key]), original: container.currency[key] });
                            e.currentTarget.select();
                          }}
                          onChange={e => {
                            const text = e.target.value;
                            const previous = currencyDraftRef.current;
                            updateCurrencyDraft({ key, text, original: previous?.key === key ? previous.original : container.currency[key] });
                            setCurrencyError('');
                          }}
                          onKeyDown={e => {
                            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); updateCurrencyDraft(null); setCurrencyError(''); e.currentTarget.blur(); }
                            if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); }
                          }}
                          onBlur={() => commitCurrency(key)}
                        />
                        <span className={`denomination ${key}`}>{abbr}</span>
                      </label>
                    ))}
          </div>
          {canEdit && onUpdateCurrency && <p className="hint font-default-small">Use +N ou -N para ajustar; =N para definir o saldo. Enter confirma, Esc cancela.</p>}
          {currencyError && <p role="alert" className="font-default-small">{currencyError}</p>}
        </div>
      </aside>

      <main className="item-content">
        <div className="item-name-wrapper flexrow">
          {onBack && <button type="button" className="button button-borderless button-icon-only" aria-label="Voltar ao recipiente anterior" onClick={onBack}><i className="fas fa-arrow-left" aria-hidden="true" /></button>}
          <h1 className="document-name" title={container.name}>{container.name}</h1>
        </div>
          <div className="item-header-summary">
            {cap && capDisplay ? (
            <TidyTooltip focusable theme={theme} content={
              <ContainerCapacityTooltip value={cap.value} max={cap.max}
                units={capDisplay.units} capacityType={cap.type}
                itemCount={container.items.length} unknownItems={cap.unknownItems} coinWeight={cap.coinWeight} />
            }>
              <div className="item-capacity">
                <i className="fas fa-scale-unbalanced item-capacity-icon text-label-icon color-text-gold" aria-hidden="true" />
                <span className="item-capacity-counter">
                  <span className="capacity-value text-data font-data-medium">{capDisplay.current}</span>
                  <span className="separator">/</span>
                  <span className="capacity-max text-data font-data-medium">{capDisplay.maximum}</span>
                  <span className="capacity-units color-text-lighter">{capDisplay.units}</span>
                </span>
              </div>
            </TidyTooltip>
            ) : <span className="color-text-lighter">Capacidade não informada</span>}
          </div>
          <TidyTabs tabs={tabs} selectedTabId={selectedTab} onTabSelected={setActiveTab}
            cssClass="item-tabs" label="Seções do recipiente" tabContext={sheetCtx} />
        <hr className="golden-fade" />
        {identificationPanel && <details className="tidy5e-embedded-panel"><summary>Identificação do recipiente</summary>{identificationPanel}</details>}
        <div className="tidy-tab-contents">
            <TidyPersistentTab active={selectedTab === 'contents'} available={tabs.some(tab => tab.id === 'contents')}>
              <div {...tabPanelAttributes('contents', selectedTab === 'contents', 'tidy-tab contents')}>
                <ItemsActionBar controls={controls} sectionKeys={sectionKeys} configSections={allSections.map(({key,label})=>({key,label}))} placeholder="Filtrar conteúdo…" />
                <div className="tab-content tidy-table-container" {...(selectedTab === 'contents' ? dropHandlers : {})}
                  style={dragOver ? {outline:'2px dashed var(--t5e-color-gold, #9f9275)',outlineOffset:'-4px'} : undefined}>
                  {sections.length === 0 && <div className="inventory-empty empty-state-container">
                    <span className="color-text-lighter font-default-medium">{container.items.length === 0 ? 'O recipiente está vazio.' : controls.search.trim() ? 'Nenhum item corresponde à busca.' : 'Nenhuma seção visível.'}</span>
                  </div>}
                  {sections.map(section => <TidyItemTable key={section.key} sectionKey={section.key} title={section.label}
                    rows={section.rows} columns={containerInventoryColumns(section.kind)} controls={tableControls} actionWidthRems={actionWidth}
                    renderRow={(item, columns, index) => {
                      const unique = !!item.id && item.id !== container.id && container.items.filter(row=>row.id===item.id).length===1;
                      const nested = section.kind === 'container';
                      const validNested = inlineContainerStatus(item,[container.id],container.items) !== 'invalid';
                      const canOpen = unique && itemOpen(item.id);
                      const canRemove = unique && canEdit && !!onRemoveItem;
                      const menu = buildItemContextMenu({canEdit:canRemove, onInspect:canOpen ? ()=>openItem(item) : undefined, onDelete:canRemove ? ()=>removeItem(item) : undefined});
                      const open = expanded.has(item.id) || (nested && containerHasMatchingDescendant(item,controls.search,[container.id],container.items));
                      return <TidyItemRow key={item.id+':'+index} id={item.id} kind={item.kind ?? 'other'} name={item.name} icon={section.icon}
                        subtitle={[item.kind ? humanizeId(item.kind) : undefined,item.rarity].filter(Boolean).join(' · ')}
                        {...(item.equipped === undefined ? {} : {equipped:item.equipped})}
                        expanded={open} onExpand={()=>toggleItem(item.id)} {...(canOpen ? {onOpen:()=>openItem(item)} : {})}
                        onContextMenu={event=>{if (selectedTab==='contents' && menu.length) openMenu(event,menu,theme);}}
                        columns={columns} actionWidthRems={actionWidth}
                        cell={key=>nested && !validNested ? <span>—</span> : <NestedCapacityCell item={item} column={key}/>}
                        actions={useContextMenu ? menu.length>0 && <TidyMenuButton className="button button-borderless button-icon-only" aria-label={'Opções de '+item.name} onClick={event=>openMenu(event,menu,theme)}><i className="fas fa-ellipsis-vertical" aria-hidden="true"/></TidyMenuButton> : <>
                          {canOpen && <button type="button" className="button button-borderless button-icon-only" aria-label={'Abrir '+item.name} onClick={()=>openItem(item)}><i className="fas fa-circle-info" aria-hidden="true"/></button>}
                          {canRemove && <button type="button" className="button button-borderless button-icon-only" aria-label={'Remover '+item.name} onClick={()=>removeItem(item)}><i className="fas fa-trash" aria-hidden="true"/></button>}
                        </>}
                        summary={<div className="flexcol">
                          <span>Quantidade: {containerItemValue(item,'quantity')} · Peso: {containerItemValue(item,'weight')}</span>
                          {!unique && <span role="alert">Identificador indisponível ou duplicado.</span>}
                          {nested && validNested && item.containerContents?.capacity && <span>Capacidade: {capacityPresentation(item.containerContents.capacity)?.label ?? '—'}</span>}
                          {canOpen && <button type="button" className="button button-borderless" onClick={()=>openItem(item)}>Abrir ficha</button>}
                        </div>}
                        afterRow={open && nested && selectedTab === 'contents' && <InlineContainerContents item={item} ancestors={[container.id]} siblings={container.items} search={controls.search} sort={controls.sort}/>}/>;
                    }}/>)}
                </div>
                {(cap || (canEdit && (onCreateItem || onBrowseItems))) && <footer className="contents-footer">
                  {cap && <ContainerCapacityBar capacity={cap} itemCount={container.items.length} />}
                  {canEdit && onBrowseItems && <button type="button" className="button button-primary button-icon-only" title="Consultar compêndio" aria-label="Consultar compêndio" onClick={()=>inventoryAction('browse')}><i className="fas fa-book" aria-hidden="true"/></button>}
                  {canEdit && onCreateItem && <button type="button" className="button button-icon-only button-primary item-create" title="Criar item" aria-label="Criar item" onClick={()=>inventoryAction('create')}><i className="fas fa-plus" aria-hidden="true"/></button>}
                </footer>}
              </div>
            </TidyPersistentTab>

            <TidyPersistentTab active={selectedTab === 'details'} available={tabs.some(tab => tab.id === 'details')}>
              <div {...tabPanelAttributes('details', selectedTab === 'details', 'tidy-tab details')}>
                <div className="tab-content">
                  <fieldset><legend>Detalhes do recipiente</legend>
                    <div className="form-group"><span>Conteúdo sem peso</span><div className="form-fields"><span className="font-data-medium">{container.weightlessContents === undefined ? '—' : container.weightlessContents ? 'Sim' : 'Não'}</span></div></div>
                  </fieldset>
                  <fieldset><legend>Capacidade</legend>
                    <div className="form-group"><span>Tipo</span><div className="form-fields"><span>{cap ? cap.type === 'weight' ? 'Peso' : 'Quantidade' : '—'}</span></div></div>
                    <div className="form-group split-group" role="group" aria-label="Capacidade máxima">
                      <span>Capacidade máxima</span><div className="form-fields">
                        <div className="form-group label-top"><span>Valor</span><div className="form-fields"><span className="font-data-medium">{capDisplay?.maximum ?? '—'}</span></div></div>
                        <div className="form-group label-top"><span>Unidade</span><div className="form-fields"><span>{capDisplay?.units ?? '—'}</span></div></div>
                      </div>
                    </div>
                    {capDisplay && <p className="hint">{capDisplay.usageLabel}{capDisplay.note ? '. ' + capDisplay.note : ''}</p>}
                  </fieldset>
                  <p className="font-default-longform color-text-default" style={{ whiteSpace: 'pre-wrap' }}>
                    {container.description && container.description.trim() !== ''
                      ? <SheetProse value={container.description}/>
                      : 'Sem descrição.'}
                  </p>
                </div>
              </div>
            </TidyPersistentTab>

            {availableCustomTabs.filter(tab => tabs.some(entry => entry.id === tab.id)).map(tab => (
              <TidyPersistentTab key={tab.id} active={selectedTab === tab.id}>
              <div {...tabPanelAttributes(tab.id, selectedTab === tab.id)} aria-label={tab.title}>
                <div className="tab-content">
                  <SafeExtension id={tab.id} lifetimeKey={tab.lifetimeKey} onVisible={tab.onVisible} render={tab.render} context={sheetCtx} />
                </div>
              </div>
              </TidyPersistentTab>
            ))}
        </div>
      </main>
    </SheetWindow>
  );
}
