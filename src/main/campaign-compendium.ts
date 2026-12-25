import type { Compendium } from 'rules-engine';
import type { ContentCatalog, ContentKind, ContentPayload } from '../shared/protocol';

/** A lista do compêndio do motor que recebe cada tipo de conteúdo. */
export const COMPENDIUM_LIST = {
  item: 'items', species: 'species', background: 'backgrounds', feat: 'feats', class: 'classes', subclass: 'subclasses',
  spell: 'spells', creature: 'creatures', trap: 'traps', hazard: 'hazards', affliction: 'afflictions',
} as const satisfies Record<ContentKind, keyof Compendium>;

const cache = new WeakMap<Compendium, WeakMap<ContentCatalog, Compendium>>();
const packageCache = new WeakMap<Compendium, WeakMap<readonly ContentPayload[], Compendium>>();

function append(base: Compendium, payloads: readonly ContentPayload[], replace = new Set<string>()): Compendium {
  if (!payloads.length) return base;
  const result: Compendium = { ...base };
  const lists: Partial<Record<(typeof COMPENDIUM_LIST)[ContentKind], { list: { id: string }[]; ids: Map<string, number> }>> = {};
  for (const record of payloads) {
    const key = COMPENDIUM_LIST[record.kind];
    let target = lists[key];
    if (!target) {
      const list: { id: string }[] = [...base[key]];
      target = { list, ids: new Map(list.map((entry,index) => [entry.id,index])) };
      lists[key] = target;
    }
    const existing = target.ids.get(record.definition.id);
    if (existing !== undefined) {
      if (replace.has(record.kind + ':' + record.definition.id)) target.list[existing] = record.definition;
      continue;
    }
    target.ids.set(record.definition.id,target.list.length);
    target.list.push(record.definition);
  }
  for (const [key, target] of Object.entries(lists)) Object.assign(result, { [key]: target.list });
  return result;
}

/** Revisões locais explícitas substituem a entrada original; conteúdo publicado
 * precede a versão imutável do pacote. Nunca altera os dados de origem. */
export function campaignCompendium(base: Compendium, catalog: ContentCatalog | undefined, packages: readonly ContentPayload[] = []): Compendium {
  let campaign = base;
  if (catalog) {
    let catalogs = cache.get(base);
    if (!catalogs) { catalogs = new WeakMap(); cache.set(base, catalogs); }
    const known = catalogs.get(catalog);
    if (known) campaign = known;
    else {
      const published = Object.values(catalog).filter(record => record.status === 'published');
      campaign = append(base, published, new Set(published.filter(record=>record.origin?.kind==='srd').map(record=>record.kind+':'+record.definition.id)));
      catalogs.set(catalog, campaign);
    }
  }
  if (!packages.length) return campaign;
  let revisions = packageCache.get(campaign);
  if (!revisions) { revisions = new WeakMap(); packageCache.set(campaign, revisions); }
  const known = revisions.get(packages);
  if (known) return known;
  const combined = append(campaign, packages);
  revisions.set(packages, combined);
  return combined;
}

/** As entradas de um tipo, para começar um homebrew a partir delas (nota 0234). */
export function contentTemplates(compendium: Compendium, kind: ContentKind): { id: string; name: string }[] {
  return compendium[COMPENDIUM_LIST[kind]].map(entry => ({ id: entry.id, name: entry.name }))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

/** A definição completa de uma entrada, com o seu tipo; `null` se ela não existe. */
export function contentTemplate(compendium: Compendium, kind: ContentKind, id: string): ContentPayload | null {
  const find = <T extends { id: string }>(list: readonly T[]): T | undefined => list.find(entry => entry.id === id);
  const wrap = <K extends ContentKind>(k: K, definition: Extract<ContentPayload, { kind: K }>['definition'] | undefined) =>
    definition ? ({ kind: k, definition } as Extract<ContentPayload, { kind: K }>) : null;
  switch (kind) {
    case 'item': return wrap(kind, find(compendium.items));
    case 'species': return wrap(kind, find(compendium.species));
    case 'background': return wrap(kind, find(compendium.backgrounds));
    case 'feat': return wrap(kind, find(compendium.feats));
    case 'class': return wrap(kind, find(compendium.classes));
    case 'subclass': return wrap(kind, find(compendium.subclasses));
    case 'spell': return wrap(kind, find(compendium.spells));
    case 'creature': return wrap(kind, find(compendium.creatures));
    case 'trap': return wrap(kind, find(compendium.traps));
    case 'hazard': return wrap(kind, find(compendium.hazards));
    case 'affliction': return wrap(kind, find(compendium.afflictions));
  }
}
