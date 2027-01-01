import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { CONSUMABLE_SUBTYPES, type ConsumableType, type ConsumableSubtype, type CreatureType, type LootType, type Rarity, type Size } from 'rules-engine/schemas';
import {
  COMPENDIUM_PAGE_SIZE,
  COMPENDIUM_QUERY_LIMIT,
  isCampaignPack,
  type CompendiumCrBucket,
  type CompendiumEntry,
  type CompendiumItemKind,
  type CompendiumPackId,
  type CompendiumPage,
  type CompendiumQuery,
  type CompendiumSort,
  type CompendiumSpellSchool,
} from '../../../shared/compendium-browser';
import { CONSUMABLE_TYPE_LABEL, CONSUMABLE_SUBTYPE_LABEL } from '../../../shared/consumable-presentation';
import { LOOT_TYPE_LABEL } from '../../../shared/loot-presentation';
import type { TableView } from '../../../shared/ipc';
import type { ActiveStudioPackage } from '../../../shared/protocol/studio-packages';
import { publishedContent } from '../../../shared/protocol';
import { ImportWindow } from './content/CompendiumImportHub';
import { CompendiumEntrySheet, type SheetTarget } from './content/CompendiumEntrySheet';
import { HomebrewWindow } from './content/HomebrewHub';
import { sendIntent } from '../store/table';
import { CompendiumResultRow } from './CompendiumSheetDrop';
import { EntryContextMenu, type ContextMenuState } from './EntryContextMenu';
import { Icon } from './Icon';
import { spellCastingDisplay } from '../spell-casting-fields';
import { GameIcon } from '../tidy/quadrone/components/GameIcon';
import { clearActiveMapDrag, startMapDrag } from './map-drag';

type IconName = ComponentProps<typeof Icon>['name'];

const CATEGORY_OPTIONS = [
  ['all', 'Todas as categorias'],
  ['items', 'Itens e equipamentos'],
  ['spells', 'Magias'],
  ['creatures', 'Criaturas'],
  ['character', 'Opções de personagem'],
  ['rules', 'Armadilhas, perigos e aflições'],
] as const satisfies readonly (readonly [CompendiumQuery['category'], string])[];

const SOURCE_OPTIONS = [
  ['all', 'Todas as fontes'],
  ['srd', 'SRD 5.2.1'],
  ['campaign', 'Campanha'],
  ['homebrew', 'Homebrew publicado'],
  ['studio', 'Livros e conteúdo importado'],
] as const satisfies readonly (readonly [CompendiumQuery['source'], string])[];

const SPELL_SCHOOL_OPTIONS: readonly (readonly [CompendiumSpellSchool, string])[] = [
  ['abjuration', 'Abjuração'],
  ['conjuration', 'Conjuração'],
  ['divination', 'Adivinhação'],
  ['enchantment', 'Encantamento'],
  ['evocation', 'Evocação'],
  ['illusion', 'Ilusão'],
  ['necromancy', 'Necromancia'],
  ['transmutation', 'Transmutação'],
];

const CREATURE_TYPE_OPTIONS: readonly (readonly [CreatureType, string])[] = [
  ['aberration', 'Aberração'],
  ['beast', 'Besta'],
  ['celestial', 'Celestial'],
  ['construct', 'Constructo'],
  ['dragon', 'Dragão'],
  ['elemental', 'Elemental'],
  ['fey', 'Fada'],
  ['fiend', 'Ínfero'],
  ['giant', 'Gigante'],
  ['humanoid', 'Humanoide'],
  ['monstrosity', 'Monstruosidade'],
  ['ooze', 'Limo'],
  ['plant', 'Planta'],
  ['undead', 'Morto-vivo'],
];

const SIZE_OPTIONS: readonly (readonly [Size, string])[] = [
  ['tiny', 'Miúdo'],
  ['small', 'Pequeno'],
  ['medium', 'Médio'],
  ['large', 'Grande'],
  ['huge', 'Enorme'],
  ['gargantuan', 'Imenso'],
];

const CR_OPTIONS: readonly (readonly [CompendiumCrBucket, string])[] = [
  ['0-0.5', 'ND 0 – 1/2'],
  ['1-4', 'ND 1 – 4'],
  ['5-10', 'ND 5 – 10'],
  ['11-16', 'ND 11 – 16'],
  ['17+', 'ND 17+'],
];

const ITEM_KIND_OPTIONS: readonly (readonly [CompendiumItemKind, string])[] = [
  ['weapon', 'Arma'],
  ['armor', 'Armadura ou escudo'],
  ['gear', 'Equipamento'],
  ['tool', 'Ferramenta'],
  ['magic_item', 'Item mágico'],
  ['loot', 'Saque'],
  ['consumable', 'Consumível'],
];

const RARITY_OPTIONS: readonly (readonly [Rarity, string])[] = [
  ['common', 'Comum'],
  ['uncommon', 'Incomum'],
  ['rare', 'Raro'],
  ['very_rare', 'Muito raro'],
  ['legendary', 'Lendário'],
  ['artifact', 'Artefato'],
];

const PACKS = {
  equipment: { title: 'Equipamentos', description: 'Armas, armaduras e provisões.', icon: 'shield-halved' },
  'magic-items': { title: 'Itens mágicos', description: 'Relíquias e consumíveis.', icon: 'crown' },
  spells: { title: 'Magias', description: 'Truques e magias.', icon: 'hat-wizard' },
  bestiary: { title: 'Bestiário', description: 'Criaturas e estatísticas.', icon: 'chess-pawn' },
  origins: { title: 'Origens', description: 'Espécies e antecedentes.', icon: 'users' },
  progression: { title: 'Classes e talentos', description: 'Progressão de personagem.', icon: 'address-book' },
  hazards: { title: 'Perigos e aflições', description: 'Armadilhas, maldições e contágios.', icon: 'compass' },
  'published-items': { title: 'Itens publicados', description: 'Conteúdo publicado e pacotes ativos.', icon: 'feather-pointed' },
  'campaign-spells': { title: 'Magias publicadas', description: 'Conteúdo publicado e pacotes ativos.', icon: 'hat-wizard' },
  'campaign-bestiary': { title: 'Criaturas publicadas', description: 'Conteúdo publicado e pacotes ativos.', icon: 'chess-pawn' },
  'campaign-origins': { title: 'Origens publicadas', description: 'Espécies e antecedentes da campanha.', icon: 'users' },
  'campaign-progression': { title: 'Classes e talentos publicados', description: 'Progressão homebrew da campanha.', icon: 'address-book' },
  'campaign-hazards': { title: 'Perigos publicados', description: 'Armadilhas, maldições e contágios da campanha.', icon: 'compass' },
} as const satisfies Record<CompendiumPackId, { title: string; description: string; icon: IconName }>;

const PACK_GROUPS = [
  { id: 'campaign', label: 'Campanha', packs: ['published-items', 'campaign-spells', 'campaign-bestiary', 'campaign-origins', 'campaign-progression', 'campaign-hazards'] },
  { id: 'srd', label: 'SRD 5.2.1', packs: ['bestiary', 'spells', 'equipment', 'magic-items', 'origins', 'progression', 'hazards'] },
] as const satisfies readonly { id: string; label: string; packs: readonly CompendiumPackId[] }[];

function categoryIcon(entry: CompendiumEntry): IconName {
  switch (entry.category) {
    case 'creatures': return 'chess-pawn';
    case 'spells': return 'hat-wizard';
    case 'items': return entry.pack === 'magic-items' ? 'crown' : 'shield-halved';
    case 'character': return entry.contentKind === 'class' || entry.contentKind === 'subclass' ? 'address-book' : 'users';
    case 'rules': return 'compass';
  }
}

function effectiveCategory(category: CompendiumQuery['category'], pack?: CompendiumPackId): CompendiumQuery['category'] {
  if (!pack) return category;
  if (pack === 'spells' || pack === 'campaign-spells') return 'spells';
  if (pack === 'bestiary' || pack === 'campaign-bestiary') return 'creatures';
  if (pack === 'equipment' || pack === 'magic-items' || pack === 'published-items') return 'items';
  if (pack === 'origins' || pack === 'campaign-origins' || pack === 'progression' || pack === 'campaign-progression') return 'character';
  return 'rules';
}

function PackDirectory({ counts, onOpen }: { counts: CompendiumPage['packCounts']; onOpen: (pack: CompendiumPackId) => void }) {
  return (
    <div className="compendium-shelf stack">
      {PACK_GROUPS.map(group => (
        <section key={group.id} aria-label={group.label}>
          <h3>{group.label}</h3>
          <ul className="compendium-packs">
            {group.packs.filter(id => id === 'published-items' || !isCampaignPack(id) || (counts[id] ?? 0) > 0).map(id => {
              const pack = PACKS[id];
              const count = counts[id] ?? 0;
              return (
                <li key={id}>
                  <button
                    type="button"
                    className="secondary compendium-pack"
                    data-source={group.id}
                    aria-label={`Abrir pacote: ${pack.title}`}
                    onClick={() => { onOpen(id); }}
                  >
                    <span className="compendium-pack-icon"><Icon name={pack.icon} /></span>
                    <span className="compendium-pack-label">
                      <strong>{pack.title}</strong>
                      <small>{pack.description}</small>
                      <small>{count.toLocaleString('pt-BR')} {count === 1 ? 'entrada' : 'entradas'}</small>
                    </span>
                    <Icon name="arrow-right" />
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

type Result = { key: string; data: CompendiumPage } | { key: string; error: string };

function Library({
  active,
  revision,
  canPlaceCreatures,
  books,
  onOpenSheet,
}: {
  active: boolean;
  revision: string;
  canPlaceCreatures: boolean;
  books: ActiveStudioPackage[];
  onOpenSheet: (entry: CompendiumEntry) => void;
}) {
  const [query, setQuery] = useState('');
  const [directory, setDirectory] = useState(true);
  const [pack, setPack] = useState<CompendiumPackId>();
  const searchInput = useRef<HTMLInputElement>(null);
  const shelfHeading = useRef<HTMLButtonElement>(null);
  const pendingFocus = useRef<'search' | 'shelf' | null>(null);
  const [category, setCategory] = useState<CompendiumQuery['category']>('all');
  const [source, setSource] = useState<CompendiumQuery['source']>('all');
  const [book, setBook] = useState('');
  const [sort, setSort] = useState<CompendiumSort>('name_asc');
  const [filtersOpen, setFiltersOpen] = useState(false);

  // Filtros contextuais de Magias, Criaturas e Itens
  const [spellLevel, setSpellLevel] = useState<number | ''>('');
  const [spellSchool, setSpellSchool] = useState<CompendiumSpellSchool | ''>('');
  const [spellClass, setSpellClass] = useState('');
  const [spellConcentration, setSpellConcentration] = useState(false);
  const [spellRitual, setSpellRitual] = useState(false);
  const [creatureType, setCreatureType] = useState<CreatureType | ''>('');
  const [creatureSize, setCreatureSize] = useState<Size | ''>('');
  const [crBucket, setCrBucket] = useState<CompendiumCrBucket | ''>('');
  const [itemKind, setItemKind] = useState<CompendiumItemKind | ''>('');
  const [itemLootType, setItemLootType] = useState<LootType | ''>('');
  const [itemConsumableType, setItemConsumableType] = useState<ConsumableType | ''>('');
  const [itemConsumableSubtype, setItemConsumableSubtype] = useState<ConsumableSubtype | ''>('');
  const [itemRarity, setItemRarity] = useState<Rarity | ''>('');
  const [itemAttunement, setItemAttunement] = useState(false);

  const [classOptions, setClassOptions] = useState<{ id: string; name: string }[]>([]);
  const [copying, setCopying] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  async function copy(entry: CompendiumEntry) {
    const kind = entry.contentKind;
    if (kind !== 'creature' && kind !== 'item' && kind !== 'spell') return;
    setCopying(true);
    const error = await sendIntent({ kind: 'sheet.copy', data: { kind, sourceId: entry.id } });
    setNotice(error ?? entry.name + ' adicionado às fichas da campanha.');
    setCopying(false);
  }
  const [menu, setMenu] = useState<ContextMenuState | null>(null);

  const titles = new Map(books.map(pkg => [pkg.revision, pkg.title + ' · ' + pkg.version]));
  const [page, setPage] = useState(0);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<Result>();

  const activeCat = effectiveCategory(category, pack);

  useEffect(() => {
    if (!active || activeCat !== 'spells') return;
    let live = true;
    void window.vtt.contentTemplates('class').then(response => {
      if (live && response.ok) setClassOptions(response.value);
    });
    return () => { live = false; };
  }, [active, activeCat, revision]);

  const effectiveSort: CompendiumSort =
    (sort === 'cr_asc' || sort === 'cr_desc') && activeCat !== 'creatures'
      ? 'name_asc'
      : (sort === 'level_asc' || sort === 'level_desc') && activeCat !== 'spells'
        ? 'name_asc'
        : sort;

  const queryPayload: CompendiumQuery = {
    query,
    category,
    source,
    page,
    ...(pack ? { pack } : {}),
    ...(book ? { studioRevision: book } : {}),
    ...(effectiveSort !== 'name_asc' ? { sort: effectiveSort } : {}),
    ...(activeCat === 'spells' && spellLevel !== '' ? { spellLevel } : {}),
    ...(activeCat === 'spells' && spellSchool !== '' ? { spellSchool } : {}),
    ...(activeCat === 'spells' && spellClass ? { spellClass } : {}),
    ...(activeCat === 'spells' && spellConcentration ? { spellConcentration: true } : {}),
    ...(activeCat === 'spells' && spellRitual ? { spellRitual: true } : {}),
    ...(activeCat === 'creatures' && creatureType !== '' ? { creatureType } : {}),
    ...(activeCat === 'creatures' && creatureSize !== '' ? { creatureSize } : {}),
    ...(activeCat === 'creatures' && crBucket !== '' ? { crBucket } : {}),
    ...(activeCat === 'items' && itemKind !== '' ? { itemKind } : {}),
    ...(activeCat === 'items' && itemLootType !== '' ? { itemLootType } : {}),
    ...(activeCat === 'items' && itemConsumableType !== '' ? { itemConsumableType } : {}),
    ...(activeCat === 'items' && itemConsumableSubtype !== '' ? { itemConsumableSubtype } : {}),
    ...(activeCat === 'items' && itemRarity !== '' ? { itemRarity } : {}),
    ...(activeCat === 'items' && itemAttunement ? { itemAttunement: true } : {}),
  };

  const key = JSON.stringify([queryPayload, revision, retry]);

  useEffect(() => {
    if (!active) return;
    let live = true;
    const timer = setTimeout(() => {
      void window.vtt.browseCompendium(queryPayload).then(response => {
        if (!live) return;
        setResult(response.ok ? { key, data: response.value } : { key, error: response.error.message });
      }).catch((cause: unknown) => {
        if (live) setResult({ key, error: cause instanceof Error ? cause.message : 'Não foi possível abrir o compêndio.' });
      });
    }, query ? 120 : 0);
    return () => { live = false; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, key]);

  useEffect(() => {
    if (!active || !pendingFocus.current) return;
    const target = pendingFocus.current === 'search' ? searchInput.current : shelfHeading.current;
    pendingFocus.current = null;
    target?.focus();
  }, [active, directory, pack]);

  function clearAdvancedFilters() {
    setSpellLevel('');
    setSpellSchool('');
    setSpellClass('');
    setSpellConcentration(false);
    setSpellRitual(false);
    setCreatureType('');
    setCreatureSize('');
    setCrBucket('');
    setItemKind('');
    setItemRarity('');
    setItemLootType('');
    setItemConsumableType('');
    setItemConsumableSubtype('');
    setItemAttunement(false);
    setSort('name_asc');
  }

  function browse(next?: CompendiumPackId, selectedBook = '') {
    pendingFocus.current = 'search';
    setPack(next);
    setQuery('');
    setCategory('all');
    setSource(selectedBook ? 'studio' : 'all');
    setBook(selectedBook);
    clearAdvancedFilters();
    setPage(0);
    setDirectory(false);
  }

  function back() {
    pendingFocus.current = 'shelf';
    setPack(undefined);
    setQuery('');
    setCategory('all');
    setSource('all');
    setBook('');
    clearAdvancedFilters();
    setFiltersOpen(false);
    setPage(0);
    setDirectory(true);
  }

  function resetAllFilters() {
    setQuery('');
    if (!pack) {
      setCategory('all');
      setSource('all');
      setBook('');
    }
    clearAdvancedFilters();
    setPage(0);
    searchInput.current?.focus();
  }

  const advancedFilterCount =
    (activeCat === 'spells'
      ? Number(spellLevel !== '') + Number(spellSchool !== '') + Number(Boolean(spellClass)) + Number(spellConcentration) + Number(spellRitual)
      : activeCat === 'creatures'
        ? Number(creatureType !== '') + Number(creatureSize !== '') + Number(crBucket !== '')
        : activeCat === 'items'
          ? Number(itemKind !== '') + Number(itemLootType !== '') + Number(itemConsumableType !== '') + Number(itemConsumableSubtype !== '') + Number(itemRarity !== '') + Number(itemAttunement)
          : 0);

  const supportsAdvancedFilters = activeCat === 'spells' || activeCat === 'creatures' || activeCat === 'items';
  const current = result?.key === key ? result : undefined;
  const data = current && 'data' in current ? current.data : undefined;
  const error = current && 'error' in current ? current.error : undefined;
  const totalPages = Math.ceil((data?.total ?? 0) / COMPENDIUM_PAGE_SIZE);
  const hasFilters = !directory && (query.trim().length > 0 || (!pack && (category !== 'all' || source !== 'all' || book !== '')) || advancedFilterCount > 0 || effectiveSort !== 'name_asc');
  const emptyText = pack !== undefined && isCampaignPack(pack) && !query.trim() && advancedFilterCount === 0
    ? (pack === 'published-items' ? 'Nenhum item foi publicado nesta campanha.' : 'Nada foi publicado neste pacote da campanha.')
    : 'Nenhuma entrada encontrada.';

  return (
    <section className="compendium-library stack" aria-label="Biblioteca do compêndio">
      {!directory && (
        <div className="compendium-location">
          <div className="compendium-location-top">
            <button type="button" className="secondary small" onClick={back}>
              <Icon name="angles-left" /> Pacotes
            </button>
            {data && (
              <span className="compendium-count-pill" role="status">
                {data.total.toLocaleString('pt-BR')} {data.total === 1 ? 'entrada' : 'entradas'}
              </span>
            )}
          </div>
          <div>
            <h3>{pack ? PACKS[pack].title : titles.get(book) ?? 'Toda a biblioteca'}</h3>
            {pack && <p className="hint">{isCampaignPack(pack) ? 'Campanha' : 'SRD 5.2.1'} · {PACKS[pack].description}</p>}
          </div>
        </div>
      )}

      <div className="stack">
        <label className="compendium-search-field">
          <span className="sr-only">Buscar no compêndio</span>
          <div className="compendium-search-box">
            <Icon name="search" className="compendium-search-icon" />
            <input
              ref={searchInput}
              type="search"
              maxLength={COMPENDIUM_QUERY_LIMIT}
              placeholder={pack ? 'Buscar neste pacote…' : 'Buscar magias, itens, monstros…'}
              value={query}
              onChange={event => {
                setQuery(event.target.value);
                setPage(0);
                if (directory && event.target.value.trim()) setDirectory(false);
              }}
            />
            {query && (
              <button
                type="button"
                className="compendium-search-clear"
                aria-label="Limpar busca"
                onClick={() => {
                  setQuery('');
                  setPage(0);
                  searchInput.current?.focus();
                }}
              >
                <Icon name="xmark" />
              </button>
            )}
          </div>
        </label>

        {!directory && (
          <>
            {!pack && (
              <div className="compendium-filters-bar">
                <label>
                  Categoria
                  <select
                    value={category}
                    onChange={event => {
                      const next = CATEGORY_OPTIONS.find(([value]) => value === event.target.value)?.[0] ?? 'all';
                      setCategory(next);
                      clearAdvancedFilters();
                      setPage(0);
                    }}
                  >
                    {CATEGORY_OPTIONS.map(([value, label]) => <option value={value} key={value}>{label}</option>)}
                  </select>
                </label>
                <label>
                  Fonte
                  <select
                    value={book || source}
                    onChange={event => {
                      const selected = event.target.value;
                      setBook(titles.has(selected) ? selected : '');
                      setSource(titles.has(selected) ? 'studio' : SOURCE_OPTIONS.find(([value]) => value === selected)?.[0] ?? 'all');
                      setPage(0);
                    }}
                  >
                    {SOURCE_OPTIONS.map(([value, label]) => <option value={value} key={value}>{label}</option>)}
                    {book && !titles.has(book) && <option value={book} disabled>Revisão inativa</option>}
                    {books.length > 0 && (
                      <optgroup label="Livros ativos">
                        {books.map(pkg => (
                          <option key={pkg.revision} value={pkg.revision}>
                            {titles.get(pkg.revision)} · {pkg.revision.slice(0, 8)}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </label>
              </div>
            )}

            <div className="compendium-sort-row">
              <label>
                <span className="sr-only">Ordenar por</span>
                <select
                  aria-label="Ordenar por"
                  value={effectiveSort}
                  onChange={event => {
                    setSort(event.target.value as CompendiumSort);
                    setPage(0);
                  }}
                >
                  <option value="name_asc">Nome (A–Z)</option>
                  <option value="name_desc">Nome (Z–A)</option>
                  {activeCat === 'spells' && <option value="level_asc">Círculo (menor → maior)</option>}
                  {activeCat === 'spells' && <option value="level_desc">Círculo (maior → menor)</option>}
                  {activeCat === 'creatures' && <option value="cr_asc">ND (menor → maior)</option>}
                  {activeCat === 'creatures' && <option value="cr_desc">ND (maior → menor)</option>}
                </select>
              </label>

              {supportsAdvancedFilters && (
                <button
                  type="button"
                  className="secondary small compendium-filter-toggle"
                  aria-expanded={filtersOpen}
                  onClick={() => { setFiltersOpen(open => !open); }}
                >
                  <span>Filtros</span>
                  {advancedFilterCount > 0 && <span className="compendium-tab-count">{advancedFilterCount}</span>}
                </button>
              )}
            </div>

            {supportsAdvancedFilters && filtersOpen && (
              <div className="compendium-advanced-filters" role="region" aria-label="Filtros avançados">
                {activeCat === 'spells' && (
                  <>
                    <div className="compendium-filters-bar">
                      <label>
                        Círculo
                        <select
                          value={spellLevel === '' ? '' : String(spellLevel)}
                          onChange={event => {
                            setSpellLevel(event.target.value === '' ? '' : Number(event.target.value));
                            setPage(0);
                          }}
                        >
                          <option value="">Todos</option>
                          <option value="0">Truque</option>
                          {Array.from({ length: 9 }, (_, i) => (
                            <option key={i + 1} value={String(i + 1)}>{i + 1}º círculo</option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Escola
                        <select
                          value={spellSchool}
                          onChange={event => {
                            setSpellSchool(event.target.value as CompendiumSpellSchool | '');
                            setPage(0);
                          }}
                        >
                          <option value="">Todas</option>
                          {SPELL_SCHOOL_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                        </select>
                      </label>
                    </div>
                    {classOptions.length > 0 && (
                      <label className="stack">
                        Classe
                        <select
                          value={spellClass}
                          onChange={event => {
                            setSpellClass(event.target.value);
                            setPage(0);
                          }}
                        >
                          <option value="">Todas as classes</option>
                          {classOptions.map(cls => <option key={cls.id} value={cls.id}>{cls.name}</option>)}
                        </select>
                      </label>
                    )}
                    <div className="compendium-filter-checks">
                      <label>
                        <input
                          type="checkbox"
                          checked={spellConcentration}
                          onChange={event => { setSpellConcentration(event.target.checked); setPage(0); }}
                        />
                        <span>Concentração</span>
                      </label>
                      <label>
                        <input
                          type="checkbox"
                          checked={spellRitual}
                          onChange={event => { setSpellRitual(event.target.checked); setPage(0); }}
                        />
                        <span>Ritual</span>
                      </label>
                    </div>
                  </>
                )}

                {activeCat === 'creatures' && (
                  <>
                    <div className="compendium-filters-bar">
                      <label>
                        Desafio (ND)
                        <select
                          value={crBucket}
                          onChange={event => {
                            setCrBucket(event.target.value as CompendiumCrBucket | '');
                            setPage(0);
                          }}
                        >
                          <option value="">Todos</option>
                          {CR_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                        </select>
                      </label>
                      <label>
                        Tamanho
                        <select
                          value={creatureSize}
                          onChange={event => {
                            setCreatureSize(event.target.value as Size | '');
                            setPage(0);
                          }}
                        >
                          <option value="">Todos</option>
                          {SIZE_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                        </select>
                      </label>
                    </div>
                    <label className="stack">
                      Tipo de criatura
                      <select
                        value={creatureType}
                        onChange={event => {
                          setCreatureType(event.target.value as CreatureType | '');
                          setPage(0);
                        }}
                      >
                        <option value="">Todos os tipos</option>
                        {CREATURE_TYPE_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                      </select>
                    </label>
                  </>
                )}

                {activeCat === 'items' && (
                  <>
                    <div className="compendium-filters-bar">
                      <label>
                        Tipo de item
                        <select
                          value={itemKind}
                          onChange={event => {
                            setItemKind(event.target.value as CompendiumItemKind | '');
                            setPage(0);
                          }}
                        >
                          <option value="">Todos</option>
                          {ITEM_KIND_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                        </select>
                      </label>
                      <label>
                        Tipo de saque
                        <select aria-label="Tipo de saque" value={itemLootType} onChange={event => { setItemLootType(event.target.value as LootType | ''); setPage(0); }}>
                          <option value="">Todas</option>
                          {Object.entries(LOOT_TYPE_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                        </select>
                      </label>
                      <label>
                        Tipo de consumível
                        <select aria-label="Tipo de consumível" value={itemConsumableType} onChange={event => { setItemConsumableType(event.target.value as ConsumableType | ''); setItemConsumableSubtype(''); setPage(0); }}>
                          <option value="">Todos</option>
                          {Object.entries(CONSUMABLE_TYPE_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                        </select>
                      </label>
                      {itemConsumableType && CONSUMABLE_SUBTYPES[itemConsumableType]?.length ? <label>
                        Subtipo de consumível
                        <select aria-label="Subtipo de consumível" value={itemConsumableSubtype} onChange={event => { setItemConsumableSubtype(event.target.value as ConsumableSubtype | ''); setPage(0); }}>
                          <option value="">Todos</option>
                          {CONSUMABLE_SUBTYPES[itemConsumableType].map(value => <option key={value} value={value}>{CONSUMABLE_SUBTYPE_LABEL[value]}</option>)}
                        </select>
                      </label> : null}
                      <label>
                        Raridade
                        <select
                          value={itemRarity}
                          onChange={event => {
                            setItemRarity(event.target.value as Rarity | '');
                            setPage(0);
                          }}
                        >
                          <option value="">Todas</option>
                          {RARITY_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                        </select>
                      </label>
                    </div>
                    <div className="compendium-filter-checks">
                      <label>
                        <input
                          type="checkbox"
                          checked={itemAttunement}
                          onChange={event => { setItemAttunement(event.target.checked); setPage(0); }}
                        />
                        <span>Requer sintonização</span>
                      </label>
                    </div>
                  </>
                )}

                {advancedFilterCount > 0 && (
                  <button
                    type="button"
                    className="link"
                    style={{ justifySelf: 'start', fontSize: '0.82rem' }}
                    onClick={() => { clearAdvancedFilters(); setPage(0); }}
                  >
                    Limpar filtros avançados
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {directory && (
        <div className="compendium-shelf-actions">
          <button ref={shelfHeading} type="button" className="secondary" onClick={() => { browse(); }}>
            <span><Icon name="list" /> Ver todas as entradas</span>
            {data && <span className="compendium-count-pill">{data.total.toLocaleString('pt-BR')}</span>}
          </button>
        </div>
      )}

      {directory && books.length > 0 && (
        <section aria-label="Livros ativos" className="compendium-shelf">
          <h3>Livros ativos</h3>
          <ul className="compendium-packs">
            {books.map(pkg => (
              <li key={pkg.revision}>
                <button
                  type="button"
                  className="secondary compendium-pack"
                  data-source="campaign"
                  onClick={() => { browse(undefined, pkg.revision); }}
                >
                  <span className="compendium-pack-icon"><Icon name="book-open" /></span>
                  <span className="compendium-pack-label">
                    <strong>{pkg.title}</strong>
                    <small>Versão {pkg.version} · {pkg.records} regras</small>
                  </span>
                  <Icon name="arrow-right" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!directory && book && !titles.has(book) && (
        <p role="status" className="hint">
          Esta revisão deixou de estar ativa. Escolha outra fonte para continuar.
        </p>
      )}

      {notice && <p className="hint" role="status">{notice}</p>}
      {directory && data && <PackDirectory counts={data.packCounts} onOpen={browse} />}

      {!current && (
        <div className="compendium-skeletons" role="status" aria-label="Carregando compêndio">
          <span className="sr-only">Carregando compêndio…</span>
          <div className="compendium-skeleton-row" />
          <div className="compendium-skeleton-row" />
          <div className="compendium-skeleton-row" />
        </div>
      )}

      {error && (
        <div className="compendium-empty-card">
          <p className="error" role="alert">{error}</p>
          <button type="button" className="secondary small" onClick={() => { setRetry(value => value + 1); }}>
            Tentar novamente
          </button>
        </div>
      )}

      {!directory && data && data.total === 0 && (
        <div className="compendium-empty-card" role="status">
          <strong>{emptyText}</strong>
          <p>{hasFilters ? 'Tente outro termo ou limpe os filtros para ver mais resultados.' : 'Abra outro pacote ou pesquise em toda a biblioteca.'}</p>
          <div className="row content-transfer-actions">
            {hasFilters && (
              <button type="button" className="secondary small" onClick={resetAllFilters}>
                Limpar filtros
              </button>
            )}
            <button type="button" className="secondary small" onClick={back}>
              Voltar aos pacotes
            </button>
          </div>
        </div>
      )}

      {!directory && data && data.entries.length > 0 && (
        <>
          <p className="compendium-drag-hint">
            <Icon name="grip-vertical" />
            <span>
              Clique duas vezes ou com o botão direito para abrir a ficha.
              {data.entries.some(entry => entry.category === 'items' || entry.category === 'spells')
                ? ' Arraste para uma ficha aberta.'
                : canPlaceCreatures && data.entries.some(entry => entry.creatureSize)
                  ? ' Arraste uma criatura para o mapa ou uma ficha de encontro salva.'
                  : ''}
            </span>
          </p>

          <ul className="compendium-results unlist" aria-label="Entradas do compêndio">
            {data.entries.map(entry => {
              const origin = entry.source === 'srd' ? 'srd' : entry.studioRevision || entry.imported ? 'book' : 'homebrew';
              const badgeText = (origin === 'srd' ? 'SRD' : origin === 'book' ? (entry.studioRevision?'Livro':'Importado') : 'Homebrew')+(entry.campaignEdited?' · Editado':'');
              const thumb = entry.tokenImage ?? entry.image;
              const school = SPELL_SCHOOL_OPTIONS.find(([key]) => key === entry.spellSchool)?.[1];
              const quickFacts = entry.category === 'spells' && school
                ? [entry.facts[0], school, spellCastingDisplay('castingTime',entry.facts[1]), entry.spellRitual ? 'Ritual' : undefined, entry.spellConcentration ? 'Concentração' : undefined].filter(Boolean).join(' · ')
                : entry.facts.slice(0, 2).join(' · ');

              return (
                <CompendiumResultRow
                  entry={entry}
                  key={`${entry.source}:${entry.category}:${entry.kind}:${entry.id}`}
                  canDragToMap={canPlaceCreatures}
                  copyAction={canPlaceCreatures && ['item', 'spell', 'creature'].includes(entry.contentKind ?? '') &&
                    <button type="button" className="secondary sheet-copy" title="Copiar para Fichas" disabled={copying}
                      aria-label={'Copiar ' + entry.name + ' para Fichas'} onClick={() => void copy(entry)}><Icon name="plus" /></button>}
                  onOpenDetail={onOpenSheet}
                  onContextMenu={(event, target) => {
                    setMenu({
                      x: event.clientX,
                      y: event.clientY,
                      label: `Ações: ${target.name}`,
                      items: [
                        { id: 'detail', label: 'Detalhes', icon: 'book-open', onSelect: () => { onOpenSheet(target); } },
                      ],
                    });
                  }}
                  onMapDragStart={(event, target) => {
                    if (target.creatureSize) {
                      startMapDrag(event.dataTransfer, {
                        kind: 'monster',
                        source: 'compendium',
                        monsterId: target.id,
                        name: target.name,
                        size: target.creatureSize,
                      });
                    }
                  }}
                  onMapDragEnd={clearActiveMapDrag}
                >
                  <span className={`compendium-card-token${entry.category === 'creatures' ? ' round' : ''}`} aria-hidden="true">
                    {thumb ? (
                      <img src={thumb} alt="" draggable={false} />
                    ) : (
                      entry.spellSchool ? <GameIcon name={entry.spellSchool} className="compendium-spell-school" /> : <Icon name={categoryIcon(entry)} />
                    )}
                  </span>
                  <span className="compendium-entry-label">
                    <strong>{entry.name}</strong>
                    <small>{entry.category === 'spells' && school ? quickFacts : quickFacts ? `${entry.kind} · ${quickFacts}` : entry.kind}</small>
                  </span>
                  <span className="compendium-source-badge" data-origin={origin}>{badgeText}</span>
                </CompendiumResultRow>
              );
            })}
          </ul>
        </>
      )}

      {!directory && data && totalPages > 1 && (
        <div className="compendium-pages" role="group" aria-label="Páginas do compêndio">
          <button
            type="button"
            aria-label="Página anterior"
            className="secondary small"
            disabled={data.page === 0}
            onClick={() => { setPage(data.page - 1); }}
          >
            Anterior
          </button>
          <span className="hint">Página {data.page + 1} de {totalPages}</span>
          <button
            type="button"
            aria-label="Próxima página"
            className="secondary small"
            disabled={data.page + 1 >= totalPages}
            onClick={() => { setPage(data.page + 1); }}
          >
            Próxima
          </button>
        </div>
      )}

      <EntryContextMenu state={menu} onClose={() => { setMenu(null); }} />
    </section>
  );
}

export function CompendiumPanel({ view, active }: { view: TableView; active: boolean }) {
  const [openWindow, setOpenWindow] = useState<'homebrew' | 'import' | null>(null);
  const [openSheet, setOpenSheet] = useState<SheetTarget | null>(null);
  const gm = view.info.role === 'gm';
  const books = view.state.compendiumPackages ?? [];
  const draftCount = gm ? Object.values(view.state.content ?? {}).filter(record => record.status === 'draft').length : 0;
  const revision = publishedContent(view.state.content).map(entry => `${entry.id}:${entry.revision}`).sort().join(',') + ':' + JSON.stringify(books);

  return (
    <div className="compendium-panel stack">
      {gm && (
        <div className="compendium-gm-bar" role="group" aria-label="Gestão do compêndio">
          <button type="button" aria-label="Homebrew" aria-haspopup="dialog" onClick={() => { setOpenWindow('homebrew'); }}>
            <Icon name="feather-pointed" />
            <span>Homebrew</span>
            {draftCount > 0 && <span className="compendium-tab-count" aria-hidden="true">{draftCount}</span>}
          </button>
          <button type="button" aria-label="Importar" aria-haspopup="dialog" onClick={() => { setOpenWindow('import'); }}>
            <Icon name="download" />
            <span>Importar</span>
            {books.length > 0 && <span className="compendium-tab-count active-books" aria-hidden="true">{books.length}</span>}
          </button>
        </div>
      )}

      <Library
        active={active}
        revision={revision}
        canPlaceCreatures={gm}
        books={books}
        onOpenSheet={entry => { setOpenSheet({ origin: 'compendium', entry }); }}
      />

      {openSheet && (
        <CompendiumEntrySheet
          key={openSheet.origin === 'compendium' ? `${openSheet.entry.source}:${openSheet.entry.id}` : `studio:${openSheet.detail.id}`}
          view={view}
          target={openSheet}
          onClose={() => { setOpenSheet(null); }}
        />
      )}

      {gm && (
        <>
          <HomebrewWindow
            view={view}
            open={openWindow === 'homebrew'}
            onClose={() => { setOpenWindow(null); }}
            onOpenImport={() => { setOpenWindow('import'); }}
          />
          <ImportWindow
            view={view}
            open={openWindow === 'import'}
            onClose={() => { setOpenWindow(null); }}
            onOpenHomebrew={() => { setOpenWindow('homebrew'); }}
          />
        </>
      )}
    </div>
  );
}
