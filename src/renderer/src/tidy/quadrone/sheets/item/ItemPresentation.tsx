import { spellCastingDisplay } from '../../../../spell-casting-fields';
import type { TidyItemSheetData } from '../../host-api';
import { GameIcon } from '../../components/GameIcon';
import { useTidySetting } from '../../settings/store';
import { TidyTooltip } from '../../tooltips/TooltipPortal';
import { itemHeaderFacts, itemProperty, itemSchool, itemSidebarFacts, itemSubtitle, type ItemFact } from './item-presentation';

function Fact({ row, inline = false, note }: { row: ItemFact; inline?: boolean; note?: string }) {
  return <TidyTooltip content={row.hint} accessibleDescription={row.hint} focusable>
    <span className={`tidy-item-fact${inline ? " inline-spell-fact" : ""}`}><span>{row.label}</span><strong>{row.value}{note && <> <em className="materials">({note})</em></>}</strong></span>
  </TidyTooltip>;
}

export function ItemPresentationSidebar({ item }: { item: TidyItemSheetData }) {
  const details = item.details ?? {};
  const spellRows: ItemFact[] = [];
  const add = (label: string, value: unknown, hint: string, original?: string) => {
    if (typeof value === 'string' && value.trim()) spellRows.push({ label, value, hint: original&&original!==value?hint+' '+original:hint });
  };
  if (item.subtype === 'spell' && !item.reference) {
    const time=typeof details.castingTime==='string'?details.castingTime:undefined;
    const range=typeof details.range==='string'?details.range:undefined;
    const duration=typeof details.duration==='string'?details.duration:undefined;
    add('Tempo de conjuração', spellCastingDisplay('castingTime',time,{ritual:details.ritual===true}), details.ritual ? 'Também pode ser conjurada como ritual.' : 'Tempo de conjuração declarado.',time);
    add('Alcance', spellCastingDisplay('range',range), 'Alcance declarado da magia.',range);
    add('Alvo', details.target, 'Alvo declarado.');
    add('Área', details.area, 'Área de efeito declarada; não define quantos alvos são atingidos.');
    add('Componentes', details.components, [details.materials, 'Componentes verbais, somáticos e materiais declarados.'].filter(Boolean).join(' · '));
    add('Suprimentos', details.materialSupply, 'Componentes físicos exigidos do inventário na conjuração.');
    add('Duração', spellCastingDisplay('duration',duration,{concentration:details.concentration===true}), details.concentration ? 'Requer concentração.' : 'Duração declarada da magia.',duration);
  }
  return <>
    {spellRows.length > 0 && <section className="tidy-item-subtype-facts tidy-spell-facts" aria-label="Conjuração"><h4>Magia</h4>{spellRows.map(row => <Fact key={row.label} row={row} inline {...(row.label === "Componentes" && typeof details.materials === "string" ? {note: details.materials} : {})}/>)}</section>}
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
  const [propertyReferences] = useTidySetting('referenceTooltipProperty');
  if (!properties?.length) return null;
  return <div><h4>Propriedades</h4><ul className="pills stacked">{[...new Set(properties)].map(prop => {
    const property = itemProperty(prop);
    return <li key={prop} className="pill centered">{propertyReferences
      ? <TidyTooltip content={property.hint} accessibleDescription={property.hint} focusable>{property.label}</TidyTooltip>
      : property.label}</li>;
  })}</ul></div>;
}
