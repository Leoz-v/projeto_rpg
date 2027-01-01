import { type Compendium, DAMAGE_NAME } from 'rules-engine';
import { consumableTypeOf, lootTypeOf, type ConsumableType, type ConsumableSubtype, type LootType, type CreatureType, type Item, type Rarity, type Size } from 'rules-engine/schemas';
import { CONSUMABLE_TYPE_LABEL, CONSUMABLE_SUBTYPE_LABEL } from '../shared/consumable-presentation';
import { LOOT_TYPE_LABEL } from '../shared/loot-presentation';
import {
  COMPENDIUM_PAGE_SIZE,
  type CompendiumCrBucket,
  type CompendiumEntry,
  type CompendiumItemKind,
  type CompendiumPackId,
  type CompendiumPage,
  type CompendiumQuery,
  type CompendiumSpellSchool,
} from '../shared/compendium-browser';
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

interface EntryMeta {
  spellLevel?: number;
  spellSchool?: CompendiumSpellSchool;
  spellClasses?: readonly string[];
  spellConcentration?: boolean;
  spellRitual?: boolean;
  creatureType?: CreatureType;
  creatureSizes?: readonly Size[];
  cr?: number;
  itemKind?: CompendiumItemKind;
  itemLootType?: LootType;
  itemConsumable?: boolean;
  itemConsumableType?: ConsumableType;
  itemConsumableSubtype?: ConsumableSubtype;
  lootSubtype?: string;
  itemRarities?: readonly Rarity[];
  itemAttunement?: boolean;
}

type BuiltEntry = { entry: CompendiumEntry; meta: EntryMeta };

function itemRarities(item: Item): Rarity[] {
  if (item.kind !== 'magic_item') return item.kind === 'gear' && item.rarity ? [item.rarity] : [];
  const set = new Set<Rarity>();
  if (item.rarity) set.add(item.rarity);
  for (const variant of item.variants) set.add(variant.rarity);
  return [...set];
}

function presentItem(item: Item, source: CompendiumEntry['source'], studioRevision?: string): BuiltEntry {
  const facts: string[] = [];
  if (item.kind === 'weapon') facts.push(`${item.damage.dice} ${DAMAGE_NAME[item.damage.type]}`);
  if (item.kind === 'magic_item' && item.attunement) facts.push('Requer sintonização');
  if (item.cost) facts.push(`${item.cost.amount.toLocaleString('pt-BR')} ${coins[item.cost.coin]}`);
  if (item.weight !== undefined) facts.push(`${item.weight.toLocaleString('pt-BR')} lb`);
  const rarities = itemRarities(item);
  const loot = lootTypeOf(item);
  const subtype = item.kind === 'gear' || item.kind === 'magic_item' ? item.lootSubtype : undefined;
  if (loot && subtype) facts.push(subtype);
  const consumable = !loot && (item.kind === 'gear' || item.kind === 'magic_item') && item.consumable;
  const consumableType = consumableTypeOf(item);
  const consumableSubtype = item.kind === 'gear' || item.kind === 'magic_item' ? item.consumableSubtype : undefined;
  if (consumableType && consumableSubtype) facts.push(CONSUMABLE_SUBTYPE_LABEL[consumableSubtype]);
  return {
    entry: {
      id: item.id, name: item.name, contentKind: 'item', category: 'items', source, kind: loot ? 'Saque · ' + LOOT_TYPE_LABEL[loot] : consumable ? ('Consumível' + (consumableType ? ' · ' + CONSUMABLE_TYPE_LABEL[consumableType] : '')) : itemKinds[item.kind], facts,
      pack: source === 'campaign' ? 'published-items' : item.kind === 'magic_item' ? 'magic-items' : 'equipment',
      ...(studioRevision ? { studioRevision } : {}),
      ...(item.description ? { description: item.description } : {}),
    },
    meta: {
      itemKind: item.kind,
      itemConsumable: consumable,
      ...(consumableType ? { itemConsumableType: consumableType } : {}),
      ...(consumableType && consumableSubtype ? { itemConsumableSubtype: consumableSubtype } : {}),
      ...(loot ? { itemLootType: loot, ...(subtype ? { lootSubtype: subtype } : {}) } : {}),
      itemRarities: rarities,
      itemAttunement: item.kind === 'magic_item' && Boolean(item.attunement),
    },
  };
}

type Lists = Pick<Compendium, 'items' | 'species' | 'backgrounds' | 'feats' | 'classes' | 'subclasses' | 'spells' | 'creatures' | 'traps' | 'hazards' | 'afflictions'>;

/** Apresenta as listas do compêndio; o conteúdo da campanha vai para os pacotes da campanha (nota 0232). */
function presentLists(lists: Lists, source: CompendiumEntry['source'], classNames: ReadonlyMap<string, string>,
  revisionOf?: (definition: object) => string | undefined): BuiltEntry[] {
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
    ...lists.items.map(item => presentItem(item, source, revisionOf?.(item))),
    ...lists.spells.map(spell => ({
      entry: {
        ...base, contentKind: 'spell' as const, spellLevel: spell.level, spellSchool: spell.school, spellRitual: spell.ritual, spellConcentration: spell.concentration, category: 'spells' as const, pack: campaign ? 'campaign-spells' as const : 'spells' as const,
        ...present(spell, 'Magia', [spell.level === 0 ? 'Truque' : `${spell.level}º círculo`, spell.castingTime, spell.range, spell.duration]),
      },
      meta: {
        spellLevel: spell.level,
        spellSchool: spell.school,
        spellClasses: spell.classes,
        spellConcentration: spell.concentration,
        spellRitual: spell.ritual,
      },
    })),
    ...lists.creatures.map(creature => ({
      entry: {
        ...base, contentKind: 'creature' as const, creatureSize: creature.size[0] ?? 'medium', cr: creature.cr, category: 'creatures' as const, pack: campaign ? 'campaign-bestiary' as const : 'bestiary' as const,
        ...present(creature, 'Criatura', [`ND ${creature.cr}`, `CA ${creature.ac}`, `PV ${creature.hp.average}`, `${creature.xp.toLocaleString('pt-BR')} XP`]),
        notes: [...creature.traits, ...creature.actions].flatMap(part => part.description ? [{ title: part.name, text: part.description }] : []),
      },
      meta: {
        creatureType: creature.type,
        creatureSizes: creature.size,
        cr: creature.cr,
      },
    })),
    ...lists.species.map(entry => ({ entry: { contentKind: 'species' as const, ...character, pack: origins, ...present(entry, 'Espécie', [`Deslocamento: ${entry.speed} ft`]) }, meta: {} })),
    ...lists.backgrounds.map(entry => ({ entry: { contentKind: 'background' as const, ...character, pack: origins, ...present(entry, 'Antecedente') }, meta: {} })),
    ...lists.classes.map(entry => ({ entry: { contentKind: 'class' as const, ...character, pack: progression, ...present(entry, 'Classe', [`Dado de Vida: d${entry.hitDie}`]) }, meta: {} })),
    ...lists.subclasses.map(entry => ({ entry: { contentKind: 'subclass' as const, ...character, pack: progression, ...present(entry, 'Subclasse', [classNames.get(entry.classId) ?? entry.classId]) }, meta: {} })),
    ...lists.feats.map(entry => ({ entry: { contentKind: 'feat' as const, ...character, pack: progression, ...present(entry, 'Talento') }, meta: {} })),
    ...lists.traps.map(entry => ({ entry: { contentKind: 'trap' as const, ...rules, ...present(entry, 'Armadilha', [`Níveis ${entry.levels}`]) }, meta: {} })),
    ...lists.hazards.map(entry => ({ entry: { contentKind: 'hazard' as const, ...rules, ...present(entry, 'Perigo') }, meta: {} })),
    ...lists.afflictions.map(entry => ({ entry: { contentKind: 'affliction' as const, ...rules, ...present(entry, entry.kind === 'curse' ? 'Maldição' : 'Contágio') }, meta: {} })),
  ];
}

function matchesCrBucket(cr: number | undefined, bucket: CompendiumCrBucket): boolean {
  if (cr === undefined) return false;
  switch (bucket) {
    case '0-0.5': return cr <= 0.5;
    case '1-4': return cr >= 1 && cr <= 4;
    case '5-10': return cr >= 5 && cr <= 10;
    case '11-16': return cr >= 11 && cr <= 16;
    case '17+': return cr >= 17;
  }
}

const searchKey = (text: string): string => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('pt-BR');
const collator = new Intl.Collator('pt-BR', { sensitivity: 'base' });
type IndexedEntry = { entry: CompendiumEntry; meta: EntryMeta; name: string; searchable: string };
const index = ({ entry, meta }: BuiltEntry): IndexedEntry => ({
  entry, meta, name: searchKey(entry.name),
  searchable: searchKey(`${entry.name} ${entry.kind} ${entry.id.replaceAll('_', ' ')} ${meta.lootSubtype ?? ''}`),
});
const srdIndex = new WeakMap<Compendium, IndexedEntry[]>();
const campaignIndex = new WeakMap<Compendium, IndexedEntry[]>();

/** Apenas conteúdo publicado entra no índice da campanha. Rascunhos nunca chegam a esta consulta. */
export function browseCompendium(srd: Compendium, catalog: ContentCatalog | undefined, options: CompendiumQuery,
  packages: readonly ContentPayload[] = [], revisionOf?: (definition: object) => string | undefined): CompendiumPage {
  // Os blocos exclusivos de uma ficha servem ao motor, nunca ao índice da biblioteca.
  if (catalog && Object.values(catalog).some(record => record.npcId)) {
    catalog = Object.fromEntries(Object.entries(catalog).filter(([, record]) => !record.npcId));
  }
  const campaign = campaignCompendium(srd, catalog, packages);
  const published = new Map(Object.values(catalog??{}).filter(row=>row.status==='published').map(row=>[row.kind+':'+row.definition.id,row]));
  const hasSrdEdits = [...published.values()].some(row=>row.origin?.kind==='srd');
  let activeRevisions: Map<string,string|undefined>|undefined;
  const decorate = ({entry,meta}:BuiltEntry):BuiltEntry => {
    const key=(entry.contentKind??'')+':'+entry.id;
    const record=published.get(key);
    const origin=record?.origin;
    activeRevisions??=new Map(packages.map(row=>[row.kind+':'+row.definition.id,revisionOf?.(row.definition)]));
    const revision=activeRevisions.get(key)??(origin?.kind==='studio'?origin.revision:entry.studioRevision);
    const imported=!!revision||activeRevisions.has(key)||entry.id.startsWith('homebrew_cst_');
    return {meta,entry:{...entry,...(imported?{imported:true}:{}),...(revision?{studioRevision:revision}:{}),
      ...(origin||record&&activeRevisions.has(key)?{campaignEdited:true}:{}),...(origin?.kind==='studio'?{sourceTitle:origin.title}:{}),
    }};
  };
  const split = (official:boolean):Lists => ({
    items: official?campaign.items.slice(0,srd.items.length):campaign.items.slice(srd.items.length),
    species: official?campaign.species.slice(0,srd.species.length):campaign.species.slice(srd.species.length),
    backgrounds: official?campaign.backgrounds.slice(0,srd.backgrounds.length):campaign.backgrounds.slice(srd.backgrounds.length),
    feats: official?campaign.feats.slice(0,srd.feats.length):campaign.feats.slice(srd.feats.length),
    classes: official?campaign.classes.slice(0,srd.classes.length):campaign.classes.slice(srd.classes.length),
    subclasses: official?campaign.subclasses.slice(0,srd.subclasses.length):campaign.subclasses.slice(srd.subclasses.length),
    spells: official?campaign.spells.slice(0,srd.spells.length):campaign.spells.slice(srd.spells.length),
    creatures: official?campaign.creatures.slice(0,srd.creatures.length):campaign.creatures.slice(srd.creatures.length),
    traps: official?campaign.traps.slice(0,srd.traps.length):campaign.traps.slice(srd.traps.length),
    hazards: official?campaign.hazards.slice(0,srd.hazards.length):campaign.hazards.slice(srd.hazards.length),
    afflictions: official?campaign.afflictions.slice(0,srd.afflictions.length):campaign.afflictions.slice(srd.afflictions.length),
  });
  const classNames=new Map(campaign.classes.map(entry=>[entry.id,entry.name]));
  const officialKey=hasSrdEdits?campaign:srd;
  let official=srdIndex.get(officialKey);
  if(!official){
    official=presentLists(hasSrdEdits?split(true):srd,'srd',classNames).map(decorate).map(index);
    srdIndex.set(officialKey,official);
  }
  let custom=campaignIndex.get(campaign);
  if(!custom){
    custom=presentLists(split(false),'campaign',classNames,revisionOf).map(decorate).map(index);
    campaignIndex.set(campaign,custom);
  }
  const entries = [...official, ...custom];
  const packCounts: Partial<Record<CompendiumPackId, number>> = {};
  for (const { entry: { pack } } of entries) packCounts[pack] = (packCounts[pack] ?? 0) + 1;
  const source = options.source === 'srd' ? official : options.source === 'all' ? entries : options.source === 'campaign' ? [...official.filter(row=>row.entry.campaignEdited),...custom] : custom;
  const query = searchKey(options.query).trim();
  const terms = query.split(/\s+/).filter(Boolean);
  const sort = options.sort ?? 'name_asc';

  const results = source
    .filter(({ entry, meta, searchable }) => (!options.pack || entry.pack === options.pack)
      && (options.source !== 'studio' || (entry.imported === true &&
        (!options.studioRevision || entry.studioRevision === options.studioRevision)))
      && (options.source !== 'homebrew' || !entry.imported)
      && (options.category === 'all' || entry.category === options.category)
      && (options.spellLevel === undefined || meta.spellLevel === options.spellLevel)
      && (options.spellSchool === undefined || meta.spellSchool === options.spellSchool)
      && (options.spellClass === undefined || Boolean(meta.spellClasses?.includes(options.spellClass)))
      && (options.spellConcentration === undefined || meta.spellConcentration === options.spellConcentration)
      && (options.spellRitual === undefined || meta.spellRitual === options.spellRitual)
      && (options.creatureType === undefined || meta.creatureType === options.creatureType)
      && (options.creatureSize === undefined || Boolean(meta.creatureSizes?.includes(options.creatureSize)))
      && (options.crBucket === undefined || matchesCrBucket(meta.cr, options.crBucket))
      && (options.itemKind === undefined || (options.itemKind === 'loot' ? meta.itemLootType !== undefined : options.itemKind === 'consumable' ? meta.itemConsumable === true : meta.itemKind === options.itemKind))
      && (options.itemLootType === undefined || meta.itemLootType === options.itemLootType)
      && (options.itemConsumableType === undefined || meta.itemConsumableType === options.itemConsumableType)
      && (options.itemConsumableSubtype === undefined || meta.itemConsumableSubtype === options.itemConsumableSubtype)
      && (options.itemRarity === undefined || Boolean(meta.itemRarities?.includes(options.itemRarity)))
      && (options.itemAttunement === undefined || meta.itemAttunement === options.itemAttunement)
      && terms.every(term => searchable.includes(term)))
    .sort((a, b) => {
      if (query) {
        const prefix = Number(b.name.startsWith(query)) - Number(a.name.startsWith(query));
        if (prefix !== 0) return prefix;
      }
      if (sort === 'cr_asc' || sort === 'cr_desc') {
        const ca = a.meta.cr ?? (sort === 'cr_asc' ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY);
        const cb = b.meta.cr ?? (sort === 'cr_asc' ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY);
        if (ca !== cb) return sort === 'cr_asc' ? ca - cb : cb - ca;
      } else if (sort === 'level_asc' || sort === 'level_desc') {
        const la = a.meta.spellLevel ?? (sort === 'level_asc' ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY);
        const lb = b.meta.spellLevel ?? (sort === 'level_asc' ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY);
        if (la !== lb) return sort === 'level_asc' ? la - lb : lb - la;
      } else if (sort === 'name_desc') {
        const desc = collator.compare(b.entry.name, a.entry.name);
        if (desc !== 0) return desc;
      }
      return collator.compare(a.entry.name, b.entry.name) || a.entry.category.localeCompare(b.entry.category) || a.entry.id.localeCompare(b.entry.id);
    });
  const total = results.length;
  const page = Math.min(options.page, Math.max(0, Math.ceil(total / COMPENDIUM_PAGE_SIZE) - 1));
  return { entries: results.slice(page * COMPENDIUM_PAGE_SIZE, (page + 1) * COMPENDIUM_PAGE_SIZE).map(row => row.entry), total, page, packCounts };
}
