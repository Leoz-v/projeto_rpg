import type { Compendium } from 'rules-engine';
import type { PublishedItemDefinitions } from '../shared/protocol';

const cache = new WeakMap<Compendium, WeakMap<PublishedItemDefinitions, Compendium>>();

/** O SRD nunca é alterado. Um novo catálogo publicado invalida os índices do
 * compêndio pelo objeto, sem compartilhar conteúdo entre campanhas. */
export function campaignCompendium(base: Compendium, published: PublishedItemDefinitions | undefined): Compendium {
  if (!published || Object.keys(published).length === 0) return base;
  let catalogs = cache.get(base);
  if (!catalogs) { catalogs = new WeakMap(); cache.set(base, catalogs); }
  const known = catalogs.get(published);
  if (known) return known;
  const ids = new Set(base.items.map(item => item.id));
  const items = [...base.items];
  for (const record of Object.values(published)) {
    if (ids.has(record.definition.id)) continue;
    ids.add(record.definition.id);
    items.push(record.definition);
  }
  const result = { ...base, items };
  catalogs.set(published, result);
  return result;
}
