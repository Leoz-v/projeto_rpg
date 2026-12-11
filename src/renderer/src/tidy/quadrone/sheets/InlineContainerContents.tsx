import { TidyTooltip } from '../tooltips/TooltipPortal';
import { ContainerCapacityTooltip } from '../tooltips/QuadroneTooltips';
import { useState } from 'react';
import type { TidyContainerItem } from '../host-api';
import { TidyItemRow, TidyItemTable, useItemTableControls } from '../components/TidyItemTable';
import { ContainerCapacityBar } from '../components/ContainerCapacityBar';
import { capacityPresentation } from './container-capacity';
import { containerInventorySections, containerInventoryColumns, containerItemValue, inlineContainerStatus, containerHasMatchingDescendant } from './container-inventory';
import { humanizeId } from '../labels';

export function NestedCapacityCell({ item, column }: { item: TidyContainerItem; column: string }) {
  const capacity = item.containerContents?.capacity;
  const display = capacity ? capacityPresentation(capacity) : undefined;
  if (column === 'capacityTracker') return <div className="inline-container-capacity-tracker">{capacity && display ? <TidyTooltip content={<ContainerCapacityTooltip value={capacity.value} max={capacity.max} units={display.units} capacityType={capacity.type} unknownItems={capacity.unknownItems} coinWeight={capacity.coinWeight} itemCount={item.containerContents?.items?.length} />} renderTrigger={trigger => <span {...trigger} className="label" tabIndex={0}>{display.label}</span>} /> : <span className="label">—</span>}</div>;
  if (column === 'capacityBar') return <div className="inline-container-capacity-bar flexrow">{capacity && display ? <ContainerCapacityBar capacity={capacity} showTracker={false} itemCount={item.containerContents?.items?.length}/> : <span className="color-text-lighter">—</span>}</div>;
  return <span className="font-data-medium">{containerItemValue(item,column)}</span>;
}

/** Read-only inline projection. Root-only host mutation callbacks cannot safely
 * target nested documents, so no nested mutation or navigation is invented. */
export function InlineContainerContents({ item, ancestors, siblings, search = '', sort = 'original' }: { item: TidyContainerItem; ancestors: readonly string[]; siblings: readonly TidyContainerItem[]; search?: string; sort?: 'original' | 'name' }) {
  const status = inlineContainerStatus(item, ancestors, siblings);
  if (status !== 'available') return <div className="empty-container color-text-lighter" data-tidy-container-id={item.id}>{status === 'invalid' ? 'Referência de recipiente inválida ou limite de profundidade atingido.' : 'Conteúdo não informado pelo Host.'}</div>;
  return <InlineInventory key={JSON.stringify([...ancestors,item.id])} items={item.containerContents?.items ?? []} path={[...ancestors,item.id]} search={search} sort={sort}/>;
}
function InlineInventory({ items, path, search, sort }: { items: readonly TidyContainerItem[]; path: readonly string[]; search: string; sort: 'original' | 'name' }) {
  const controls = useItemTableControls(JSON.stringify(path), 'contents');
  const [expanded,setExpanded] = useState<ReadonlySet<string>>(new Set());
  const sections=containerInventorySections(items,search,sort,path);
  const tableControls = search.trim() ? {...controls, collapsed: new Set<string>()} : controls;
  return <div className="inline-content-view full-height" data-tidy-container-id={path[path.length-1]}>
    <div role="region" aria-label="Conteúdo interno" className="flex-column extra-small-gap flex-1 inline-container-view">
      {!items.length && <div className="empty-container"><span className="empty-container-text">O recipiente está vazio.</span></div>}
      {items.length>0 && sections.length===0 && <div className="empty-container"><span className="empty-container-text">Nenhum item corresponde à busca.</span></div>}
      {controls.orderSections(sections).map(section=><TidyItemTable key={section.key} sectionKey={section.key} title={section.label} rows={section.rows} columns={containerInventoryColumns(section.kind)} controls={tableControls}
        renderRow={(row,columns,index)=>{
          const key=JSON.stringify([row.id,index]);
          const nested=section.kind==='container';
          const open=expanded.has(key) || (nested && containerHasMatchingDescendant(row,search,path,items));
          const valid=inlineContainerStatus(row,path,items)!=='invalid';
          return <TidyItemRow key={key} id={row.id} kind={row.kind??'other'} name={row.name} icon={section.icon}
            subtitle={[row.kind ? humanizeId(row.kind) : undefined,row.rarity].filter(Boolean).join(' · ')}
            {...(row.equipped === undefined ? {} : {equipped:row.equipped})}
            columns={columns} cell={column=>valid ? <NestedCapacityCell item={row} column={column}/> : <span>—</span>}
            expanded={open} onExpand={()=>setExpanded(previous=>{const next=new Set(previous);if(next.has(key))next.delete(key);else next.add(key);return next;})}
            summary={<span>Quantidade: {containerItemValue(row,'quantity')} · Peso: {containerItemValue(row,'weight')}{nested && valid && row.containerContents?.capacity ? ' · '+(capacityPresentation(row.containerContents.capacity)?.label??'—') : ''}</span>}
            afterRow={open && nested && <InlineContainerContents item={row} ancestors={path} siblings={items} search={search} sort={sort}/>}/>;
        }}/>)}
    </div>
  </div>;
}
