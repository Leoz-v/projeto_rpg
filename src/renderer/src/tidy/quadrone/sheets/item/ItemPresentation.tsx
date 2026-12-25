import type { TidyItemSheetData } from '../../host-api';
import { GameIcon } from '../../components/GameIcon';
import { TidyTooltip } from '../../tooltips/TooltipPortal';
import { itemHeaderFacts, itemProperty, itemSchool, itemSidebarFacts, itemSubtitle, type ItemFact } from './item-presentation';

function Fact({ row }: { row: ItemFact }) {
  return <TidyTooltip content={row.hint} accessibleDescription={row.hint} focusable>
    <span className="tidy-item-fact"><span>{row.label}</span><strong>{row.value}</strong></span>
  </TidyTooltip>;
}

export function ItemPresentationSidebar({ item }: { item: TidyItemSheetData }) {
  const details = item.details ?? {};
  const spellRows: ItemFact[] = [];
  const add = (label: string, value: unknown, hint: string) => {
    if (typeof value === 'string' && value.trim()) spellRows.push({ label, value, hint });
  };
  if (item.subtype === 'spell' && !item.reference) {
    add('Conjuração', details.castingTime, details.ritual ? 'Também pode ser conjurada como ritual.' : 'Tempo de conjuração declarado.');
    add('Alcance', details.range, 'Alcance declarado da magia.');
    add('Alvo', details.target, 'Alvo declarado.');
    add('Área', details.area, 'Área de efeito declarada; não define quantos alvos são atingidos.');
    add('Componentes', details.components, [details.materials, 'Componentes verbais, somáticos e materiais declarados.'].filter(Boolean).join(' · '));
    add('Material', details.materials, 'Componente material declarado.');
    add('Suprimentos', details.materialSupply, 'Componentes físicos exigidos do inventário na conjuração.');
    add('Duração', details.duration, details.concentration ? 'Requer concentração.' : 'Duração declarada da magia.');
    if (details.ritual === true) spellRows.push({ label: 'Ritual', value: 'Sim', hint: 'Pode ser conjurada como ritual.' });
    if (details.concentration === true) spellRows.push({ label: 'Concentração', value: 'Sim', hint: 'Requer manter concentração.' });
  }
  return <>
    {spellRows.length > 0 && <section className="tidy-item-subtype-facts" aria-label="Conjuração"><h4>Conjuração</h4>{spellRows.map(row => <Fact key={row.label} row={row}/>)}</section>}
    {itemSidebarFacts(item).map(group => <section className="tidy-item-subtype-facts" key={group.title} aria-label={group.title}><h4>{group.title}</h4>{group.rows.map(row => <Fact key={row.label} row={row}/>)}</section>)}
  </>;
}

export function ItemPresentationSubtitle({ item, fallback }: { item: TidyItemSheetData; fallback: string }) {
  return <>{itemSubtitle(item, fallback)}</>;
}

/** SpellSheet.svelte keeps the large school emblem beside the identity, not
 * inline with the subtitle. The icon uses the existing themed native SVG. */
export function SpellSchoolEmblem({ item }: { item: TidyItemSheetData }) {
  const school = itemSchool(item.details?.school);
  if (!school) return null;
  return <div className="school"><TidyTooltip content={school.label} accessibleDescription={school.label} focusable>
    <span role="img" aria-label={school.label}><GameIcon name={school.key} className="tidy-item-school-icon"/></span>
  </TidyTooltip></div>;
}
export function SpellClassList({ item }: { item: TidyItemSheetData }) {
  const classes = item.details?.classes;
  return typeof classes === 'string' && classes.trim() ? <div className="spell-classes" aria-label="Listas de classe"><span className="spell-class-names">{classes}</span></div> : null;
}

export function ItemPresentationUses({ item }: { item: TidyItemSheetData }) {
  return <>{itemHeaderFacts(item).map(row => <Fact key={row.label} row={row}/>)}</>;
}

export function ItemPropertyPills({ properties }: { properties: TidyItemSheetData['properties'] }) {
  if (!properties?.length) return null;
  return <div><h4>Propriedades</h4><ul className="pills stacked">{[...new Set(properties)].map(prop => {
    const property = itemProperty(prop);
    return <li key={prop} className="pill centered"><TidyTooltip content={property.hint} accessibleDescription={property.hint} focusable>{property.label}</TidyTooltip></li>;
  })}</ul></div>;
}
