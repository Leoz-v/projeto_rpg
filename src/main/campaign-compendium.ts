import type { Compendium } from 'rules-engine';
import type { ContentCatalog, ContentKind } from '../shared/protocol';

/** A lista do compêndio do motor que recebe cada tipo de conteúdo. */
export const COMPENDIUM_LIST = {
  item: 'items', species: 'species', background: 'backgrounds', feat: 'feats', class: 'classes', subclass: 'subclasses',
  spell: 'spells', creature: 'creatures', trap: 'traps', hazard: 'hazards', affliction: 'afflictions',
} as const satisfies Record<ContentKind, keyof Compendium>;

const cache = new WeakMap<Compendium, WeakMap<ContentCatalog, Compendium>>();

/**
 * O SRD com o conteúdo publicado da campanha (notas 0188 e 0232). O SRD nunca
 * é alterado; um catálogo novo invalida os índices pelo objeto, sem
 * compartilhar conteúdo entre campanhas. Rascunhos nunca entram.
 */
export function campaignCompendium(base: Compendium, catalog: ContentCatalog | undefined): Compendium {
  if (!catalog) return base;
  const published = Object.values(catalog).filter(record => record.status === 'published');
  if (published.length === 0) return base;
  let catalogs = cache.get(base);
  if (!catalogs) { catalogs = new WeakMap(); cache.set(base, catalogs); }
  const known = catalogs.get(catalog);
  if (known) return known;
  const result: Compendium = { ...base };
  const lists: Partial<Record<(typeof COMPENDIUM_LIST)[ContentKind], { list: { id: string }[]; ids: Set<string> }>> = {};
  for (const record of published) {
    const key = COMPENDIUM_LIST[record.kind];
    let target = lists[key];
    if (!target) {
      const list: { id: string }[] = [...base[key]];
      target = { list, ids: new Set(list.map(entry => entry.id)) };
      lists[key] = target;
    }
    // O Host recusa identificadores repetidos; aqui o SRD vence por segurança.
    if (target.ids.has(record.definition.id)) continue;
    target.ids.add(record.definition.id);
    target.list.push(record.definition);
  }
  for (const [key, target] of Object.entries(lists)) Object.assign(result, { [key]: target.list });
  catalogs.set(catalog, result);
  return result;
}
