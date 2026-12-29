import { chatFields, itemDescriptionChatMessage } from './features/item-description-chat';
import { itemSchool } from './sheets/item/item-presentation';
import type { ProjetoRpgDerivedSheet, TidySpellPresentation } from './host-api';
import { ABILITY_LABEL, damageLabel, nameOf } from './labels';
import { spellCastingTiming } from '../../spell-casting-fields';

type Spellcasting = ProjetoRpgDerivedSheet['spellcasting'];
export type SpellFilter = 'all' | 'ritual' | 'concentration' | 'prepared' | 'unprepared';
export const SPELL_TIMING_KEYS = ['action', 'bonus', 'reaction'] as const;
export type SpellTimingKey = typeof SPELL_TIMING_KEYS[number];
type SpellPropertyFilter = 'ritual' | 'concentration' | 'prepared';
export type SpellFilterKey = SpellPropertyFilter | SpellTimingKey;
export type SpellFilterChoices = Readonly<Partial<Record<SpellFilterKey, boolean>>>;
export type SpellFilterQuery = SpellFilter | SpellFilterChoices;
export type SpellSort = 'name' | 'level';
export interface SpellbookRow {
  id: string;
  name: string;
  level: number | undefined;
  ritual: boolean | undefined;
  concentration: boolean | undefined;
  castable: boolean;
  prepared: boolean | undefined;
  sourceLabel?: string;
  sourceKey?: string;
  /** Source-specific grant eligibility, not the host’s aggregate castability. */
  grantUsesSlots?: boolean;
  alwaysPrepared?: true;
}
export interface SpellbookSection {
  key: string;
  title: string;
  rows: SpellbookRow[];
}

/** Svelte FilterToggle uses primary click for inclusion and context click
 * for exclusion. Repeating the same choice restores the unset state. */
export function toggleSpellFilter(filters: SpellFilterChoices, key: SpellFilterKey, include: boolean): SpellFilterChoices {
  if (filters[key] !== include) return { ...filters, [key]: include };
  const next = { ...filters };
  delete next[key];
  return next;
}

function normalizeSpellFilters(filter: SpellFilterQuery): SpellFilterChoices {
  if (typeof filter !== 'string') return filter;
  if (filter === 'all') return {};
  if (filter === 'unprepared') return { prepared: false };
  return { [filter]: true };
}

const propertyFilterKeys: readonly SpellPropertyFilter[] = ['ritual', 'concentration', 'prepared'];
export function hasSpellFilters(filter: SpellFilterQuery): boolean {
  const choices = normalizeSpellFilters(filter);
  return [...propertyFilterKeys, ...SPELL_TIMING_KEYS].some(key => choices[key] !== undefined);
}

/** Missing or mixed casting-time text proves neither inclusion nor exclusion. */
export function matchesTiming(time: string | undefined, choices: SpellFilterChoices): boolean {
  const { activation, known } = spellCastingTiming(time);
  return SPELL_TIMING_KEYS.every(key => choices[key] === undefined || (known && (activation === key) === choices[key]));
}

/** Preserve the host's sources and choices; never infer prepared spells or slot costs. */
export function spellbookSections(
  casting: Spellcasting, names: Record<string, string>, search: string,
  filter: SpellFilterQuery, sort: SpellSort,
  presentation: Readonly<Record<string, TidySpellPresentation>> = {},
): SpellbookSection[] {
  const metadata = new Map((casting.castable ?? []).map(spell => [spell.spellId, spell]));
  const query = search.trim().toLocaleLowerCase('pt-BR');
  const choices = normalizeSpellFilters(filter);
  const makeRow = (id: string, cantrip = false, prepared?: boolean): SpellbookRow => {
    const data = metadata.get(id);
    const info = presentation[id];
    return {
      id, name: nameOf(id, names), level: data?.level ?? info?.level ?? (cantrip ? 0 : undefined),
      ritual: data?.ritual ?? info?.ritual,
      concentration: data?.concentration ?? info?.concentration ?? (casting.concentration.includes(id) ? true : undefined),
      castable: data !== undefined, prepared,
    };
  };
  const sections: SpellbookSection[] = [];
  const seen = new Set<string>();
  const add = (key: string, title: string, rows: SpellbookRow[]) => {
    for (const row of rows) seen.add(row.id);
    const unique = [...new Map(rows.map(row => [row.id, row])).values()];
    const visible = unique.filter(row =>
      (!query || row.name.toLocaleLowerCase('pt-BR').includes(query) || title.toLocaleLowerCase('pt-BR').includes(query)) &&
      propertyFilterKeys.every(key => choices[key] === undefined || (key === 'prepared' && row.alwaysPrepared ? true : row[key]) === choices[key]) &&
      matchesTiming(presentation[row.id]?.castingTime, choices));
    const byName = (a: SpellbookRow, b: SpellbookRow) => a.name.localeCompare(b.name, 'pt-BR') || a.id.localeCompare(b.id);
    visible.sort((a, b) => sort === 'level' ? ((a.level ?? Infinity) - (b.level ?? Infinity) || byName(a, b)) : byName(a, b));
    if (visible.length) sections.push({ key, title, rows: visible });
  };
  for (const sc of casting.classes) {
    add('class:' + sc.classId, nameOf(sc.classId, names), [
      ...sc.cantrips.map(id => makeRow(id, true)),
      ...sc.spells.map(id => {
        const row = makeRow(id, false, sc.preparedSpellIds?.includes(id));
        // A separate grant of the same spell does not make the druid row prepared.
        if (sc.classId === 'druid' && row.prepared === false) row.castable = false;
        return row;
      }),
    ]);
  }
  const grants = new Map<string, Map<string, SpellbookRow>>();
  for (const grant of casting.granted) {
    const rows = grants.get(grant.source.name) ?? new Map<string, SpellbookRow>();
    const row = rows.get(grant.spellId) ?? makeRow(grant.spellId);
    const uses = grant.uses;
    const usesSlots = uses === 'slot' || (typeof uses === 'object' && uses?.slots === true);
    // A legacy grant with missing usage does not establish a slot route.
    if (uses !== undefined && (row.grantUsesSlots !== true || usesSlots)) row.grantUsesSlots = usesSlots;
    if (grant.alwaysPrepared) row.alwaysPrepared = true;
    rows.set(grant.spellId, row);
    grants.set(grant.source.name, rows);
  }
  for (const [source, rows] of grants) add('grant:' + source, source, [...rows.values()]);
  add('other', 'Outras magias', [...metadata.keys()].filter(id => !seen.has(id)).map(id => makeRow(id)));
  return sections;
}

/** The host accepts a complete, unique selection of exactly this size. */
export function wizardPreparationLimit(known: readonly string[], limit: number): number {
  return Math.min(new Set(known).size, Math.max(0, limit));
}

export function wizardPreparationSelection(known: readonly string[], limit: number, selected: ReadonlySet<string>): string[] | undefined {
  const unique = [...new Set(known)];
  if (selected.size !== wizardPreparationLimit(known, limit)) return undefined;
  const result = unique.filter(id => selected.has(id));
  return result.length === selected.size ? result : undefined;
}

export function toggleWizardPreparation(known: readonly string[], limit: number, selected: ReadonlySet<string>, id: string): ReadonlySet<string> {
  if (!known.includes(id)) return selected;
  if (!selected.has(id) && selected.size >= wizardPreparationLimit(known, limit)) return selected;
  const next = new Set(selected);
  if (next.has(id)) next.delete(id); else next.add(id);
  return next;
}

export type PreparationClass = 'wizard' | 'druid';
export function spellPreparationClass(sectionKey: string, row: SpellbookRow): PreparationClass | undefined {
  if (row.level === 0 || row.prepared === undefined || row.alwaysPrepared) return undefined;
  const key = row.sourceKey ?? sectionKey;
  if (key === 'spell:class:wizard' || key.startsWith('spell:class:wizard:')) return 'wizard';
  if (key === 'spell:class:druid' || key.startsWith('spell:class:druid:')) return 'druid';
  return undefined;
}
/** Native Host descriptions are namespaced; retain legacy unqualified keys. */
export function spellDescription(details: Readonly<Record<string, string>> | undefined, spellId: string): string | undefined {
  return details?.['spell:' + spellId] ?? details?.[spellId];
}

/** Public spell metadata only. Never include private block notes or inventory. */
export function spellChatMessage(row: Pick<SpellbookRow, 'name' | 'level'>, metadata: TidySpellPresentation | undefined, description: string | undefined): string {
  const level = row.level === undefined ? '' : row.level === 0 ? 'Truque' : row.level + 'º círculo';
  const actions = metadata?.resolutions ?? [];
  const saves = new Set(actions.flatMap(({ saveAbility }) => saveAbility && Object.hasOwn(ABILITY_LABEL, saveAbility)
    ? [ABILITY_LABEL[saveAbility as keyof typeof ABILITY_LABEL].long] : []));
  const formulas = new Set(actions.flatMap(({ formula }) => formula ? [formula] : []));
  const timing = chatFields({
    Nível: level, Escola: itemSchool(metadata?.school)?.label ?? metadata?.school,
    Conjuração: metadata?.castingTime, Alcance: metadata?.range, Área: metadata?.target,
    Duração: metadata?.duration, Componentes: metadata?.components,
    Salvaguarda: [...saves].join(' / '),
    Fórmula: [...formulas].join(' / '),
    'Tipo de dano': metadata?.damageTypes?.map(damageLabel).join(', '),
    Requisitos: [metadata?.concentration && 'Concentração', metadata?.ritual && 'Ritual'].filter(Boolean).join(' · '),
  });
  return itemDescriptionChatMessage(`Magia: ${row.name}`, timing, metadata?.chatDescription?.trim() || description);
}

/** Do not conflate a preparation draft, availability, or granted spells
 * with the authoritative preparation status. */
export function spellPreparationPresentation(row: Pick<SpellbookRow, 'level' | 'prepared' | 'alwaysPrepared'>) {
  if (row.level === 0) return { className: 'cannot-prepare', label: 'Truque', icon: 'fa-feather-pointed' };
  if (row.alwaysPrepared) return { className: 'can-prepare always', label: 'Sempre preparada', icon: 'fa-book' };
  if (row.prepared === true) return { className: 'can-prepare prepared', label: 'Preparada', icon: 'fa-book' };
  if (row.prepared === false) return { className: 'can-prepare diminished', label: 'Não preparada', icon: 'fa-book-open' };
  return { className: 'cannot-prepare', label: 'Preparação não informada', icon: 'fa-circle-info' };
}
