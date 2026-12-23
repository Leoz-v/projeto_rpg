import { type Compendium, DAMAGE_NAME } from 'rules-engine';
import type { Item } from 'rules-engine/schemas';
import { COMPENDIUM_PAGE_SIZE, type CompendiumEntry, type CompendiumPackId, type CompendiumPage, type CompendiumQuery } from '../shared/compendium-browser';
import type { ContentCatalog, ContentPayload } from '../shared/protocol';
import { campaignCompendium } from './campaign-compendium';

const coins = { cp: 'PC', sp: 'PP', ep: 'PE', gp: 'PO', pp: 'PL' } as const;
const itemKinds = {
  weapon: 'Arma',
  armor: 'Armadura ou escudo',
  gear: 'Equipamento',
  tool: 'Ferramenta',
  magic_item: 'Item mágico',
} satisfies Record<Item['kind'], string>;

function presentItem(item: Item, source: CompendiumEntry['source']): CompendiumEntry {
  const facts: string[] = [];
  if (item.kind === 'weapon') facts.push(`${item.damage.dice} ${DAMAGE_NAME[item.damage.type]}`);
  if (item.kind === 'magic_item' && item.attunement) facts.push('Requer sintonização');
  if (item.cost) facts.push(`${item.cost.amount.toLocaleString('pt-BR')} ${coins[item.cost.coin]}`);
  if (item.weight !== undefined) facts.push(`${item.weight.toLocaleString('pt-BR')} lb`);
  return {
    id: item.id, name: item.name, contentKind: 'item', category: 'items', source, kind: itemKinds[item.kind], facts,
    pack: source === 'campaign' ? 'published-items' : item.kind === 'magic_item' ? 'magic-items' : 'equipment',
    ...(item.description ? { description: item.description } : {}),
  };
}

type Lists = Pick<Compendium, 'items' | 'species' | 'backgrounds' | 'feats' | 'classes' | 'subclasses' | 'spells' | 'creatures' | 'traps' | 'hazards' | 'afflictions'>;

/** Apresenta as listas do compêndio; o conteúdo da campanha vai para os pacotes da campanha (nota 0232). */
function presentLists(lists: Lists, source: CompendiumEntry['source'], classNames: ReadonlyMap<string, string>,
  revisionOf?: (definition: object) => string | undefined): CompendiumEntry[] {
  const campaign = source === 'campaign';
  const base = { source } as const;
  const character = { ...base, category: 'character' } as const;
  const rules = { ...base, category: 'rules', pack: campaign ? 'campaign-hazards' : 'hazards' } as const;
  const origins: CompendiumPackId = campaign ? 'campaign-origins' : 'origins';
  const progression: CompendiumPackId = campaign ? 'campaign-progression' : 'progression';
  const origin = (definition: object) => {
    const studioRevision = revisionOf?.(definition);
    return studioRevision ? { studioRevision } : {};
  };
  const present = (entry: { id: string; name: string; description?: string }, kind: string, facts: string[] = []) => ({
    id: entry.id, name: entry.name, kind, facts, ...origin(entry),
    ...(entry.description ? { description: entry.description } : {}),
  });
  return [
    ...lists.items.map(item => ({ ...presentItem(item, source), ...origin(item) })),
    ...lists.spells.map(spell => ({
      ...base, contentKind: 'spell' as const, spellLevel: spell.level, category: 'spells' as const, pack: campaign ? 'campaign-spells' as const : 'spells' as const,
      ...present(spell, 'Magia', [spell.level === 0 ? 'Truque' : `${spell.level}º círculo`, spell.castingTime, spell.range, spell.duration]),
    })),
    ...lists.creatures.map(creature => ({
      ...base, contentKind: 'creature' as const, creatureSize: creature.size[0] ?? 'medium', category: 'creatures' as const, pack: campaign ? 'campaign-bestiary' as const : 'bestiary' as const,
      ...present(creature, 'Criatura', [`ND ${creature.cr}`, `CA ${creature.ac}`, `PV ${creature.hp.average}`, `${creature.xp.toLocaleString('pt-BR')} XP`]),
      notes: [...creature.traits, ...creature.actions].flatMap(part => part.description ? [{ title: part.name, text: part.description }] : []),
    })),
    ...lists.species.map(entry => ({ contentKind: 'species' as const, ...character, pack: origins, ...present(entry, 'Espécie', [`Deslocamento: ${entry.speed} ft`]) })),
    ...lists.backgrounds.map(entry => ({ contentKind: 'background' as const, ...character, pack: origins, ...present(entry, 'Antecedente') })),
    ...lists.classes.map(entry => ({ contentKind: 'class' as const, ...character, pack: progression, ...present(entry, 'Classe', [`Dado de Vida: d${entry.hitDie}`]) })),
    ...lists.subclasses.map(entry => ({ contentKind: 'subclass' as const, ...character, pack: progression, ...present(entry, 'Subclasse', [classNames.get(entry.classId) ?? entry.classId]) })),
    ...lists.feats.map(entry => ({ contentKind: 'feat' as const, ...character, pack: progression, ...present(entry, 'Talento') })),
    ...lists.traps.map(entry => ({ contentKind: 'trap' as const, ...rules, ...present(entry, 'Armadilha', [`Níveis ${entry.levels}`]) })),
    ...lists.hazards.map(entry => ({ contentKind: 'hazard' as const, ...rules, ...present(entry, 'Perigo') })),
    ...lists.afflictions.map(entry => ({ contentKind: 'affliction' as const, ...rules, ...present(entry, entry.kind === 'curse' ? 'Maldição' : 'Contágio') })),
  ];
}

const searchKey = (text: string): string => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('pt-BR');
const collator = new Intl.Collator('pt-BR', { sensitivity: 'base' });
type IndexedEntry = { entry: CompendiumEntry; name: string; searchable: string };
const index = (entry: CompendiumEntry): IndexedEntry => ({
  entry, name: searchKey(entry.name),
  searchable: searchKey(`${entry.name} ${entry.kind} ${entry.id.replaceAll('_', ' ')}`),
});
const srdIndex = new WeakMap<Compendium, IndexedEntry[]>();
const campaignIndex = new WeakMap<Compendium, IndexedEntry[]>();

/** Apenas conteúdo publicado entra no índice da campanha. Rascunhos nunca chegam a esta consulta. */
export function browseCompendium(srd: Compendium, catalog: ContentCatalog | undefined, options: CompendiumQuery,
  packages: readonly ContentPayload[] = [], revisionOf?: (definition: object) => string | undefined): CompendiumPage {
  let official = srdIndex.get(srd);
  if (!official) {
    official = presentLists(srd, 'srd', new Map(srd.classes.map(entry => [entry.id, entry.name]))).map(index);
    srdIndex.set(srd, official);
  }
  const campaign = campaignCompendium(srd, catalog, packages);
  let custom = campaignIndex.get(campaign);
  if (!custom) {
    // O compêndio da campanha acrescenta o conteúdo publicado depois das entradas do SRD.
    const lists: Lists = {
      items: campaign.items.slice(srd.items.length),
      species: campaign.species.slice(srd.species.length),
      backgrounds: campaign.backgrounds.slice(srd.backgrounds.length),
      feats: campaign.feats.slice(srd.feats.length),
      classes: campaign.classes.slice(srd.classes.length),
      subclasses: campaign.subclasses.slice(srd.subclasses.length),
      spells: campaign.spells.slice(srd.spells.length),
      creatures: campaign.creatures.slice(srd.creatures.length),
      traps: campaign.traps.slice(srd.traps.length),
      hazards: campaign.hazards.slice(srd.hazards.length),
      afflictions: campaign.afflictions.slice(srd.afflictions.length),
    };
    custom = presentLists(lists, 'campaign', new Map(campaign.classes.map(entry => [entry.id, entry.name])), revisionOf).map(index);
    campaignIndex.set(campaign, custom);
  }
  const entries = [...official, ...custom];
  const packCounts: Partial<Record<CompendiumPackId, number>> = {};
  for (const { entry: { pack } } of entries) packCounts[pack] = (packCounts[pack] ?? 0) + 1;
  const source = options.source === 'srd' ? official : options.source === 'all' ? entries : custom;
  const query = searchKey(options.query).trim();
  const terms = query.split(/\s+/).filter(Boolean);
  const results = source
    .filter(({ entry, searchable }) => (!options.pack || entry.pack === options.pack)
      && (options.source !== 'studio' || (entry.studioRevision !== undefined &&
        (!options.studioRevision || entry.studioRevision === options.studioRevision)))
      && (options.source !== 'homebrew' || !entry.studioRevision)
      && (options.category === 'all' || entry.category === options.category) && terms.every(term => searchable.includes(term)))
    .sort((a, b) => Number(b.name.startsWith(query)) - Number(a.name.startsWith(query))
      || collator.compare(a.entry.name, b.entry.name) || a.entry.category.localeCompare(b.entry.category) || a.entry.id.localeCompare(b.entry.id));
  const total = results.length;
  const page = Math.min(options.page, Math.max(0, Math.ceil(total / COMPENDIUM_PAGE_SIZE) - 1));
  return { entries: results.slice(page * COMPENDIUM_PAGE_SIZE, (page + 1) * COMPENDIUM_PAGE_SIZE).map(row => row.entry), total, page, packCounts };
}
