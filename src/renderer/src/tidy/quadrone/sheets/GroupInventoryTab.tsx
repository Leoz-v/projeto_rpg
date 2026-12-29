import { useState, type CSSProperties, type ReactNode } from 'react';
import type { TidyGroupMember, TidyGroupSheetData } from '../host-api';
import { ItemsActionBar, TidyItemTable, TidyItemRow, useItemTableControls } from '../components/TidyItemTable';
import { ReadOnlyActorInventoryFooter } from '../components/ActorInventoryFooter';
import { SecondaryActorPortrait } from './SecondaryActorPortrait';
import { groupMemberKind } from './group-member-layout';
import { containerInventorySections, containerHasMatchingDescendant } from './container-inventory';
import { InlineContainerContents, NestedCapacityCell } from './InlineContainerContents';
import { groupInventoryColumns, groupInventoryCellValue, groupInventoryMemberSummary, groupInventoryExpansionKey } from './group-inventory';
import { humanizeId } from '../labels';
import { useMeasurements, weightUnitLabel } from '../../../store/measurements';
import { formatWeight } from '../components/EncumbranceBar';
import { knownNumber } from './group-statistics';

function MemberLoad({ load }: { load: NonNullable<NonNullable<TidyGroupMember['inventorySummary']>['load']> }) {
  const { weight: weightUnit } = useMeasurements();
  const value = knownNumber(load.value), max = knownNumber(load.max);
  if (value === undefined || max === undefined || value < 0 || max < 0) return null;
  const percentage = max > 0 ? Math.min(100, Math.round(value / max * 100)) : value > 0 ? 100 : 0;
  const units = load.units === 'lb' ? weightUnitLabel(weightUnit) : load.units;
  const valueLabel = formatWeight(value);
  const maxLabel = formatWeight(max);
  return <div className={`meter progress encumbrance theme-dark ${value > max ? 'exceeded' : 'low'}${value === 0 ? ' empty' : ''}`}
    role="meter" aria-label="Carga transportada" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percentage}
    aria-valuetext={`${valueLabel}/${maxLabel}${units ? ' ' + units : ''}`}
    style={{ '--bar-percentage': `${percentage}%`, '--encumbrance-low': '100%', '--encumbrance-high': '100%' } as CSSProperties}>
    <div className="label"><i className="fas fa-weight-hanging text-label-icon" aria-hidden="true" />
      <span className="value font-weight-label">{valueLabel}</span><span className="separator">/</span>
      <span className="max color-text-default">{maxLabel}{units ? ' ' + units : ''}</span>
    </div>
  </div>;
}

function MemberInventorySidebar({ members, onOpenMember }: { members: readonly TidyGroupMember[]; onOpenMember?: (id: string) => void }) {
  return <aside className="sidebar expanded" aria-label="Inventário dos membros">
    {members.map(member => {
      const summary = groupInventoryMemberSummary(member);
      const content = <>
        <div className="actor-image-container flexshrink"><SecondaryActorPortrait image={member.image} name={member.name} icon="fas fa-user" /></div>
        <div className="actor-name flexcol">
          <h4 className="font-label-medium">{member.name}</h4>
          {summary?.wealth && knownNumber(summary.wealth.value) !== undefined && <div className="separated-list"><span className="actor-currency">
            <span className="font-label-medium color-text-default flexshrink">{summary.wealth.value.toLocaleString('pt-BR')}</span>
            <span className="font-body-medium color-text-lighter flexshrink">{summary.wealth.denomination}</span>
          </span></div>}
          {summary?.load && <MemberLoad load={summary.load} />}
        </div>
      </>;
      const kind = groupMemberKind(member);
      return <div key={member.id} data-member-id={member.id} data-member-kind={kind}>
        {onOpenMember ? <button type="button" className="unbutton actor-container flexrow" aria-label={'Abrir ficha: ' + member.name} onClick={() => onOpenMember(member.id)}>{content}</button>
          : <div className="actor-container flexrow">{content}</div>}
      </div>;
    })}
  </aside>;
}

/** GroupInventoryTab.svelte at f4e01c7. The embedded host panel owns stock
 * transfers and edits; these shared tables project only authorized snapshots. */
export function GroupInventoryTab({ group, canConfigure = false, onOpenMember, inventoryPanel }: {
  group: TidyGroupSheetData;
  canConfigure?: boolean;
  onOpenMember?: (id: string) => void;
  inventoryPanel?: ReactNode;
}) {
  const controls = useItemTableControls(group.id, 'inventory', 'group', canConfigure);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const allSections = containerInventorySections(group.inventory);
  const sections = controls.orderSections(containerInventorySections(group.inventory, controls.search, controls.sort, [group.id]));
  const searching = controls.search.trim() !== '';
  const visibleSections = sections.filter(section => !controls.layout.sections.hidden.includes(section.key));
  const toggleItem = (key: string) => setExpanded(previous => {
    const next = new Set(previous);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });
  return <>
    <MemberInventorySidebar members={group.members} onOpenMember={onOpenMember} />
    <div className="tab-right-column">
      <ItemsActionBar controls={controls} sectionKeys={sections.map(s => s.key)} configSections={allSections.map(({key,label})=>({key,label}))} placeholder="Buscar no inventário…" disableCollapse={searching} configTab="group-inventory" />
      <div className="tab-content">
        <div className="tidy-table-container">
          {!visibleSections.length && <div className="inventory-empty empty-state-container"><span className="color-text-lighter font-default-medium">
            {group.inventory.length === 0 ? 'Nenhum item no estoque do grupo.' : searching ? 'Nenhum item corresponde à busca.' : 'Nenhuma seção visível.'}
          </span></div>}
          {sections.map(section => <TidyItemTable key={section.key} sectionKey={section.key} title={section.label}
            rows={section.rows} columns={groupInventoryColumns(section.kind, section.rows)} controls={controls} forceOpen={searching}
            renderRow={(item, columns, index) => {
              const identity = groupInventoryExpansionKey(item, group.id, group.inventory);
              const key = identity ?? JSON.stringify(['invalid',item.id,index]);
              const nested = section.kind === 'container';
              const valid = identity !== undefined;
              const forced = valid && nested && containerHasMatchingDescendant(item, controls.search, [group.id], group.inventory);
              const open = valid && (expanded.has(key) || forced);
              return <TidyItemRow key={key} id={item.id} kind={item.kind ?? 'other'} name={item.name} icon={section.icon} image={item.image}
                subtitle={[item.kind ? humanizeId(item.kind) : undefined, item.rarity].filter(Boolean).join(' · ')}
                equipped={item.equipped} expanded={open} onExpand={valid && !forced ? () => toggleItem(key) : undefined} columns={columns}
                cell={column => nested ? valid ? <NestedCapacityCell item={item} column={column} /> : <span>—</span> : <span className="font-data-medium">{groupInventoryCellValue(item,column)}</span>}
                summary={<span>Quantidade: {groupInventoryCellValue(item,'quantity')} · Peso: {groupInventoryCellValue(item,'weight')}{!valid && ' · Identificador inválido ou duplicado.'}</span>}
                afterRow={open && nested && <InlineContainerContents item={item} ancestors={[group.id]} siblings={group.inventory} search={controls.search} sort={controls.sort} />} />;
            }} />)}
        </div>
        {inventoryPanel && <div className="tidy5e-embedded-panel">{inventoryPanel}</div>}
      </div>
      <ReadOnlyActorInventoryFooter currency={group.currency} />
    </div>
  </>;
}
