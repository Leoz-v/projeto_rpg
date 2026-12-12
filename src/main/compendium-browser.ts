import { type Compendium, DAMAGE_NAME } from 'rules-engine';
import type { Item } from 'rules-engine/schemas';
import { COMPENDIUM_PAGE_SIZE, type CompendiumEntry, type CompendiumPackId, type CompendiumPage, type CompendiumQuery } from '../shared/compendium-browser';
import type { PublishedItemDefinitions } from '../shared/protocol';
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
    id: item.id, name: item.name, category: 'items', source, kind: itemKinds[item.kind], facts,
    pack: source === 'campaign' ? 'published-items' : item.kind === 'magic_item' ? 'magic-items' : 'equipment',
    ...(item.description ? { description: item.description } : {}),
  };
}

function presentSrd(srd: Compendium): CompendiumEntry[] {
  const srdSource = { source: 'srd' } as const;
  const character = { ...srdSource, category: 'character' } as const;
  const rules = { ...srdSource, category: 'rules', pack: 'hazards' } as const;
  const present = (entry: { id: string; name: string; description?: string }, kind: string, facts: string[] = []): Pick<CompendiumEntry, 'id' | 'name' | 'description' | 'kind' | 'facts'> => ({
    id: entry.id, name: entry.name, kind, facts,
    ...(entry.description ? { description: entry.description } : {}),
  });
  const classNames = new Map(srd.classes.map(entry => [entry.id, entry.name]));
  return [
    ...srd.items.map(item => presentItem(item, 'srd')),
    ...srd.spells.map(spell => ({
      ...srdSource, category: 'spells' as const, pack: 'spells' as const,
      ...present(spell, 'Magia', [spell.level === 0 ? 'Truque' : `${spell.level}º círculo`, spell.castingTime, spell.range, spell.duration]),
    })),
    ...srd.creatures.map(creature => ({
      ...srdSource, category: 'creatures' as const, pack: 'bestiary' as const,
      ...present(creature, 'Criatura', [`ND ${creature.cr}`, `CA ${creature.ac}`, `PV ${creature.hp.average}`, `${creature.xp.toLocaleString('pt-BR')} XP`]),
      notes: [...creature.traits, ...creature.actions].flatMap(part => part.description ? [{ title: part.name, text: part.description }] : []),
    })),
    ...srd.species.map(entry => ({ ...character, pack: 'origins' as const, ...present(entry, 'Espécie', [`Deslocamento: ${entry.speed} ft`]) })),
    ...srd.backgrounds.map(entry => ({ ...character, pack: 'origins' as const, ...present(entry, 'Antecedente') })),
    ...srd.classes.map(entry => ({ ...character, pack: 'progression' as const, ...present(entry, 'Classe', [`Dado de Vida: d${entry.hitDie}`]) })),
    ...srd.subclasses.map(entry => ({ ...character, pack: 'progression' as const, ...present(entry, 'Subclasse', [classNames.get(entry.classId) ?? entry.classId]) })),
    ...srd.feats.map(entry => ({ ...character, pack: 'progression' as const, ...present(entry, 'Talento') })),
    ...srd.traps.map(entry => ({ ...rules, ...present(entry, 'Armadilha', [`Níveis ${entry.levels}`]) })),
    ...srd.hazards.map(entry => ({ ...rules, ...present(entry, 'Perigo') })),
    ...srd.afflictions.map(entry => ({ ...rules, ...present(entry, entry.kind === 'curse' ? 'Maldição' : 'Contágio') })),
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

/** Apenas itens publicados entram no índice da campanha. Rascunhos nunca chegam a esta consulta. */
export function browseCompendium(srd: Compendium, published: PublishedItemDefinitions | undefined, options: CompendiumQuery): CompendiumPage {
  let official = srdIndex.get(srd);
  if (!official) { official = presentSrd(srd).map(index); srdIndex.set(srd, official); }
  const campaign = campaignCompendium(srd, published);
  let custom = campaignIndex.get(campaign);
  if (!custom) {
    custom = campaign.items.slice(srd.items.length).map(item => index(presentItem(item, 'campaign')));
    campaignIndex.set(campaign, custom);
  }
  const entries = [...official, ...custom];
  const packCounts: Partial<Record<CompendiumPackId, number>> = {};
  for (const { entry: { pack } } of entries) packCounts[pack] = (packCounts[pack] ?? 0) + 1;
  const source = options.source === 'srd' ? official : options.source === 'campaign' ? custom : entries;
  const query = searchKey(options.query).trim();
  const terms = query.split(/\s+/).filter(Boolean);
  const results = source
    .filter(({ entry, searchable }) => (!options.pack || entry.pack === options.pack)
      && (options.category === 'all' || entry.category === options.category) && terms.every(term => searchable.includes(term)))
    .sort((a, b) => Number(b.name.startsWith(query)) - Number(a.name.startsWith(query))
      || collator.compare(a.entry.name, b.entry.name) || a.entry.category.localeCompare(b.entry.category) || a.entry.id.localeCompare(b.entry.id));
  const total = results.length;
  const page = Math.min(options.page, Math.max(0, Math.ceil(total / COMPENDIUM_PAGE_SIZE) - 1));
  return { entries: results.slice(page * COMPENDIUM_PAGE_SIZE, (page + 1) * COMPENDIUM_PAGE_SIZE).map(row => row.entry), total, page, packCounts };
}
