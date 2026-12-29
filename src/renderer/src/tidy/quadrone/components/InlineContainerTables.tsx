import { Fragment, useState } from 'react';
import { useTabPanelActive } from './TidyPersistentTab';
import { ContainerCapacityBar } from './ContainerCapacityBar';
import { childContainer, containerCapacity, containerPreview } from '../sheets/container-preview';
import { TidyItemTable, TidyItemRow, matchesItem, sortItems, type ItemTableControls, type ItemColumn } from './TidyItemTable';
import { GameIcon } from './GameIcon';
import { useMeasurements, weightUnitLabel } from '../../../store/measurements';
import { formatWeight } from './EncumbranceBar';
import { TidyContainerSheet } from '../sheets/TidyContainerSheet';
import type { InventoryContainerView, TidyContainerItem } from '../host-api';
import type { TidyCharacterContext } from '../types';

export interface ContainerNode { container: InventoryContainerView; children: ContainerNode[] }

/** Normalize the authoritative parent links. Invalid orphan/cyclic links
 * must not hide entries or recursively mount a container inside itself. */
export function containerForest(containers: readonly InventoryContainerView[]): ContainerNode[] {
  const nodes = new Map<string, ContainerNode>();
  for (const container of containers) if (!nodes.has(container.id)) nodes.set(container.id, { container, children: [] });
  const roots: ContainerNode[] = [];
  for (const node of nodes.values()) {
    const parent = node.container.parentId;
    let ancestor = parent;
    const seen = new Set([node.container.id]);
    let invalid = false;
    while (ancestor !== null && nodes.has(ancestor)) {
      if (seen.has(ancestor)) { invalid = true; break; }
      seen.add(ancestor);
      ancestor = nodes.get(ancestor)!.container.parentId;
    }
    if (!invalid && parent !== null && nodes.has(parent)) nodes.get(parent)!.children.push(node);
    else roots.push(node);
  }
  return roots;
}
export function filterContainerForest(nodes: readonly ContainerNode[], search: string): ContainerNode[] {
  return nodes.flatMap(node => {
    if (matchesItem(search, node.container.name)) return [node];
    const children = filterContainerForest(node.children, search);
    const items = node.container.items.filter(item => matchesItem(search, item.name));
    return items.length || children.length ? [{ container: { ...node.container, items }, children }] : [];
  });
}

const COLUMNS: readonly ItemColumn[] = [
  { key: 'quantity', label: 'Qtd', widthRems: 5, priority: 2 },
  { key: 'weight', label: 'Peso (lb)', widthRems: 5, priority: 1 },
];
const CURRENCIES = [{key:'pp',abbr:'PL'}, {key:'gp',abbr:'PO'}, {key:'ep',abbr:'PE'}, {key:'sp',abbr:'PP'}, {key:'cp',abbr:'PC'}] as const;
const KINDS = [{key:'weapon',label:'Armas'}, {key:'armor',label:'Armaduras & Escudos'}, {key:'magic_item',label:'Itens Mágicos'}, {key:'tool',label:'Ferramentas'}, {key:'gear',label:'Equipamentos'}, {key:'other',label:'Outros itens'}] as const;
function itemKind(item: TidyContainerItem) { return KINDS.find(kind => kind.key === item.kind)?.key ?? 'other'; }
export function containerSectionOptions(nodes: readonly ContainerNode[], parent = 'root', parentName = ''): {key:string; label:string}[] {
  if (!nodes.length) return [];
  return [{key:'containers:' + parent,label:parentName ? parentName + ' — Recipientes' : 'Recipientes'}, ...nodes.flatMap(node => [
    ...KINDS.filter(kind => node.container.items.some(item => itemKind(item) === kind.key)).map(kind => ({key:'container-items:' + node.container.id + ':' + kind.key,label:node.container.name + ' — ' + kind.label})),
    ...containerSectionOptions(node.children,node.container.id,node.container.name),
  ])];
}
export function containerSectionKeys(nodes: readonly ContainerNode[], parent = 'root'): string[] {
  if (!nodes.length) return [];
  return ['containers:' + parent, ...nodes.flatMap(node => [
    ...KINDS.filter(kind => node.container.items.some(item => itemKind(item) === kind.key)).map(kind => 'container-items:' + node.container.id + ':' + kind.key),
    ...containerSectionKeys(node.children, node.container.id),
  ])];
}

/** InlineContainerView.svelte / InventoryTables.svelte, upstream f4e01c7.
 * Stored items are read-only here; the host transfer manager owns mutation
 * permissions, capacity validation and partial quantity operations. */
export function InlineContainerTables({ ctx, controls, nodes }: { ctx: TidyCharacterContext; controls: ItemTableControls; nodes: ContainerNode[] }) {
  const { weight: weightUnit } = useMeasurements();
  const unitLabel = weightUnitLabel(weightUnit);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [navigation, setNavigation] = useState<readonly string[]>([]);
  const panelActive = useTabPanelActive();
  const allContainers = ctx.sheet.containers ?? [];
  if (!panelActive && navigation.length) setNavigation([]);
  const current = panelActive ? allContainers.find(entry => entry.id === navigation.at(-1)) : undefined;
  const preview = current ? containerPreview(ctx.character.id, current, allContainers) : undefined;
  const searching = controls.search.trim() !== '';
  function renderContainers(entries: readonly ContainerNode[], parent: string) {
    if (!entries.length) return null;
    return <TidyItemTable sectionKey={'containers:' + parent} title="Recipientes" rows={sortItems(entries, controls.sort, node => node.container.name)}
      columns={COLUMNS} controls={controls} renderRow={(node, visible) => {
        const c = node.container;
        const fullContainer = allContainers.find(entry => entry.id === c.id);
        const open = searching || expanded.has(c.id);
        const toggle = () => setExpanded(previous => { const next = new Set(previous); if (next.has(c.id)) next.delete(c.id); else next.add(c.id); return next; });
        return <TidyItemRow key={c.id} id={c.id} kind="container" name={c.name} icon="other"
          subtitle={formatWeight(c.contentWeight) + (c.unknownItems ? '+' : '') + (c.capacity === undefined ? '' : ' / ' + formatWeight(c.capacity)) + ' ' + unitLabel}
          columns={visible} cell={key => key === 'quantity' ? '1' : formatWeight(c.carriedWeight) + (c.carriedUnknown ? '+' : '')}
          expanded={open} onExpand={toggle} onOpen={() => setNavigation([c.id])}
          afterRow={open && <div className="inline-content-view full-height" data-item-id={c.id}>
            {c.capacity !== undefined && <ContainerCapacityBar capacity={containerCapacity(c)!} itemCount={fullContainer ? containerPreview(ctx.character.id, fullContainer, allContainers).items.length : undefined} />}
            <div role="region" aria-label={c.name} className="flex-column extra-small-gap flex-1 inline-container-view" data-tidy-container-id={c.id}>
              {controls.orderSections([
                ...KINDS.flatMap(kind => {
                  const items = sortItems(c.items.filter(item => itemKind(item) === kind.key), controls.sort, item => item.name);
                  const key = 'container-items:' + c.id + ':' + kind.key;
                  return items.length ? [{key, content:<TidyItemTable sectionKey={key} title={kind.label}
                    rows={items} controls={controls} columns={COLUMNS} renderRow={(item, cols) => <TidyItemRow key={item.id}
                      id={item.id} kind={item.kind ?? 'other'} icon={itemKind(item)} name={item.name} columns={cols}
                      cell={key => key === 'quantity' ? item.quantity : item.weight === undefined ? '—' : formatWeight(item.weight)} />} />}] : [];
                }),
                ...(node.children.length ? [{key:'containers:' + c.id,content:renderContainers(node.children,c.id)}] : []),
              ]).map(section => <Fragment key={section.key}>{section.content}</Fragment>)}
              {c.items.length === 0 && node.children.length === 0 && <div className="empty-container"><span className="empty-container-text">Recipiente vazio</span></div>}
            </div>
            <div className="currency-container flexrow flex1 extra-small-gap align-items-center">
              {CURRENCIES.map(({key,abbr}) => <label key={key} className="input-group">
                <GameIcon name="coin" className={'currency ' + key} />
                <input type="text" className={'currency-item uninput currency-' + key} aria-label={abbr} value={c.currency[key]} disabled />
                <span className={'denomination ' + key} data-denom={key}>{abbr}</span>
              </label>)}
            </div>
          </div>} />;
      }} />;
  }
  return <>
    {renderContainers(nodes, 'root')}
    {current && preview && <TidyContainerSheet key={current.id} canEdit={false} container={preview} onClose={() => setNavigation([])}
      canOpenItem={id => !!childContainer(current, id, allContainers, navigation)}
      onOpenItem={id => {
        const child = childContainer(current, id, allContainers, navigation);
        if (child) setNavigation(path => [...path, child.id]);
      }}
      onBack={navigation.length > 1 ? () => setNavigation(path => path.slice(0, -1)) : undefined} />}
  </>;
}
