import { describe, expect, it } from 'vitest';
import { loadSrdCompendium } from 'rules-engine';
import { COMPENDIUM_PAGE_SIZE, CompendiumQuerySchema, type CompendiumQuery } from '../shared/compendium-browser';
import { ContentCatalogSchema, ContentPayloadSchema } from '../shared/protocol';
import { browseCompendium } from './compendium-browser';

const srd = loadSrdCompendium();
const all: CompendiumQuery = { query: '', category: 'all', source: 'all', page: 0 };
const id = '123e4567-e89b-42d3-a456-426614174000';
const publication = (name: string, revision: number) => ContentCatalogSchema.parse({
  [id]: { id, kind: 'item', status: 'published', revision, definition: { id: 'homebrew_flask', name, kind: 'gear', description: 'Souvenir.' } },
});

describe('browseCompendium', () => {
  it('filters active revisions before paging and attributes an override to its published source', () => {
    const catalog = publication('Frasco editado', 1);
    const first = 'a'.repeat(64);
    const second = 'b'.repeat(64);
    const entries = Array.from({ length: 31 }, (_, i) => ContentPayloadSchema.parse({
      kind: 'item', definition: { id: i === 0 ? 'homebrew_flask' : 'homebrew_book_' + String(i), name: 'Frasco ' + String(i), kind: 'gear' },
    }));
    const revisions = new WeakMap<object, string>();
    entries.forEach((entry, i) => { revisions.set(entry.definition, i < 28 ? first : second); });
    const browse = (query: CompendiumQuery) => browseCompendium(srd, catalog, query, entries, def => revisions.get(def));
    expect(browse({ ...all, source: 'homebrew' }).entries).toEqual([]);
    expect(browse({...all,source:'studio',query:'Frasco editado'}).entries).toMatchObject([{name:'Frasco editado',imported:true,campaignEdited:true,studioRevision:first}]);
    expect(browse({ ...all, source: 'campaign' }).total).toBe(31);
    const books = { ...all, source: 'studio', category: 'items', query: 'frasco' } as const;
    expect(browse(books).total).toBe(31);
    const page = browse({ ...books, studioRevision: first, page: 1 });
    expect(page.total).toBe(28);
    expect(page.entries).toHaveLength(4);
    expect(page.entries.every(entry => entry.studioRevision === first)).toBe(true);
    expect(browse({ ...books, studioRevision: second }).total).toBe(3);
    expect(browse({ ...books, studioRevision: 'c'.repeat(64) }).total).toBe(0);
    expect(CompendiumQuerySchema.safeParse({ ...all, studioRevision: first }).success).toBe(false);
    expect(CompendiumQuerySchema.safeParse({ ...books, studioRevision: 'bad' }).success).toBe(false);
  });

  it('keeps edited SRD entries in their original pack and excludes imported publications from Homebrew',()=>{
    const fire=srd.spells.find(row=>row.id==='fire_bolt');
    if(!fire)throw new Error('Missing Fire Bolt');
    const catalog=ContentCatalogSchema.parse({[id]:{id,kind:'spell',status:'published',revision:1,origin:{kind:'srd'},definition:{...fire,name:'Fire Bolt Local',range:'75 feet'}}});
    const query={...all,query:'fire bolt',category:'spells'} as const;
    expect(browseCompendium(srd,catalog,query).entries).toMatchObject([{id:fire.id,name:'Fire Bolt Local',source:'srd',campaignEdited:true,pack:'spells'}]);
    expect(browseCompendium(srd,catalog,{...query,source:'srd'}).total).toBe(1);
    expect(browseCompendium(srd,catalog,{...query,source:'campaign'}).total).toBe(1);
    expect(browseCompendium(srd,catalog,{...query,source:'homebrew'}).total).toBe(0);
    expect(browseCompendium(srd,undefined,query).entries).toMatchObject([{name:'Fire Bolt'}]);
    const imported=ContentCatalogSchema.parse({[id]:{id,kind:'spell',status:'published',revision:1,definition:{...fire,id:'homebrew_cst_legacy',name:'Imported example'}}});
    expect(browseCompendium(srd,imported,{...all,source:'studio',query:'Imported example'}).entries).toMatchObject([{imported:true,name:'Imported example'}]);
    expect(browseCompendium(srd,imported,{...all,source:'homebrew',query:'Imported example'}).total).toBe(0);
  });

  it('filters declared loot classification and mundane rarity without reclassifying ordinary equipment', () => {
    const catalog = ContentCatalogSchema.parse({
      [id]: { id, kind: 'item', status: 'published', revision: 1, definition: { id: 'homebrew_flask', name: 'Frasco de jade', kind: 'gear', lootType: 'gem', lootSubtype: 'Lapidação antiga', rarity: 'rare' } },
    });
    const magic = ContentPayloadSchema.parse({ kind: 'item', definition: { id: 'homebrew_magic_art', name: 'Medalha', kind: 'magic_item', category: 'wondrous', lootType: 'art', rarity: 'uncommon' } });
    expect(browseCompendium(srd, catalog, { ...all, category: 'items', itemKind: 'loot', itemLootType: 'gem', itemRarity: 'rare', query: 'lapidacao' }, [magic]).entries)
      .toMatchObject([{ id: 'homebrew_flask', kind: 'Saque · Gema', facts: ['Lapidação antiga'] }]);
    expect(browseCompendium(srd, catalog, { ...all, category: 'items', itemKind: 'magic_item', itemLootType: 'art' }, [magic]).entries)
      .toMatchObject([{ id: 'homebrew_magic_art', kind: 'Saque · Objeto de arte' }]);
    expect(browseCompendium(srd, undefined, { ...all, category: 'items', itemKind: 'loot', itemLootType: 'junk' }).total).toBe(100);
    expect(browseCompendium(srd, undefined, { ...all, category: 'items', itemKind: 'loot', query: 'rope' }).entries.some(entry => entry.id === 'rope')).toBe(false);
  });

  it('combines consumable categories and subtypes for source and campaign entries', () => {
    const published = ContentCatalogSchema.parse({ [id]: { id, kind:'item', status:'published', revision:1, definition:{ id:'homebrew_arrow', name:'Flecha especial', kind:'gear', consumable:true, consumableType:'ammo', consumableSubtype:'arrow' } } });
    const query = { ...all, category:'items', itemKind:'consumable', itemConsumableType:'ammo', itemConsumableSubtype:'arrow' } as const;
    expect(browseCompendium(srd,published,query).entries).toEqual(expect.arrayContaining([expect.objectContaining({id:'arrows'}),expect.objectContaining({id:'homebrew_arrow',kind:'Consumível · Munição',facts:['Flecha']})]));
    expect(browseCompendium(srd,published,{...query,source:'homebrew'}).total).toBe(1);
    expect(browseCompendium(srd,published,{...query,itemConsumableSubtype:'contact'}).total).toBe(0);
    expect(browseCompendium(srd,published,{...all,category:'items',itemKind:'consumable',itemConsumableType:'food',query:'rations'}).entries).toMatchObject([{id:'rations',kind:'Consumível · Provisão / Comida'}]);
    expect(browseCompendium(srd,published,{...all,category:'items',itemKind:'consumable',itemConsumableType:'potion',query:'potion of healing'}).entries).toMatchObject([{id:'potion_of_healing'}]);
  });
  it('combines accent-insensitive queries, source and category', () => {
    const published = publication('Frasco do Dragão', 1);
    const query = { ...all, query: 'DRAGAO frasco', category: 'items', source: 'campaign' } as const;
    expect(browseCompendium(srd, published, query).entries).toMatchObject([
      { id: 'homebrew_flask', name: 'Frasco do Dragão', source: 'campaign', description: 'Souvenir.' },
    ]);
    expect(browseCompendium(srd, published, { ...query, source: 'srd' }).total).toBe(0);
    expect(browseCompendium(srd, published, { ...query, category: 'spells' }).total).toBe(0);
    expect(browseCompendium(srd, undefined, query).total).toBe(0);
  });

  it('reflects the published revision without mutating the SRD or leaking to another campaign', () => {
    const query = { ...all, query: 'frasco', source: 'campaign' } as const;
    expect(browseCompendium(srd, publication('Frasco antigo', 1), query).entries[0]?.name).toBe('Frasco antigo');
    expect(browseCompendium(srd, publication('Frasco novo', 2), query).entries[0]?.name).toBe('Frasco novo');
    expect(browseCompendium(srd, undefined, query).entries).toEqual([]);
    expect(srd.items.some(item => item.id === 'homebrew_flask')).toBe(false);
  });

  it('paginates without repeating entries and clamps the page if the result count shrinks', () => {
    const first = browseCompendium(srd, undefined, all);
    const next = browseCompendium(srd, undefined, { ...all, page: 1 });
    const key = (entry: typeof first.entries[number]): string => `${entry.category}:${entry.kind}:${entry.id}`;
    expect(first.entries).toHaveLength(COMPENDIUM_PAGE_SIZE);
    expect(next.total).toBe(first.total);
    expect(next.entries.some(row => first.entries.some(entry => key(row) === key(entry)))).toBe(false);
    const filtered = browseCompendium(srd, undefined, { ...all, page: 99, category: 'spells', query: 'fireball' });
    expect(filtered.page).toBe(0);
    expect(filtered.entries[0]).toMatchObject({ id: 'fireball', source: 'srd', spellSchool: 'evocation', spellRitual: false, spellConcentration: false });
    expect(filtered.entries[0]?.facts).toContain('3º círculo');
  });

  it('assigns each entry to an official pack or the campaign pack, independent of search filters', () => {
    const published = publication('Frasco novo', 1);
    const pack = browseCompendium(srd, published, { ...all, pack: 'published-items' });
    expect(pack.entries).toMatchObject([{ id: 'homebrew_flask', pack: 'published-items', source: 'campaign' }]);
    expect(pack.packCounts['published-items']).toBe(1);
    expect(pack.packCounts.bestiary).toBe(srd.creatures.length);
    expect(pack.packCounts.spells).toBe(srd.spells.length);
    expect(browseCompendium(srd, published, { ...all, pack: 'bestiary', query: 'fireball' }).total).toBe(0);
    const global = browseCompendium(srd, published, { ...all, query: 'fireball' });
    expect(global.entries[0]).toMatchObject({ id: 'fireball', pack: 'spells', spellLevel: 3 });
    expect(global.packCounts).toEqual(pack.packCounts);
    expect(CompendiumQuerySchema.safeParse({ ...all, pack: 'drafts' }).success).toBe(false);
  });

  it('browses the official types and rejects malformed IPC queries', () => {
    expect(browseCompendium(srd, undefined, { ...all, query: 'Goblin Warrior', category: 'creatures' }).entries[0])
      .toMatchObject({ id: 'goblin_warrior', source: 'srd' });
    expect(browseCompendium(srd, undefined, { ...all, query: 'alert', category: 'character' }).entries)
      .toMatchObject([{ id: 'alert', kind: 'Talento' }]);
    expect(CompendiumQuerySchema.safeParse({ ...all, page: -1 }).success).toBe(false);
    expect(CompendiumQuerySchema.safeParse({ ...all, source: 'drafts' }).success).toBe(false);
    expect(CompendiumQuerySchema.safeParse({ ...all, query: 'x'.repeat(101) }).success).toBe(false);
  });

  it('puts published spells, creatures and character options in the campaign packs (note 0232)', () => {
    const fireball = srd.spells.find(spell => spell.id === 'fireball');
    const dwarf = srd.species.find(entry => entry.id === 'dwarf');
    if (!fireball || !dwarf) throw new Error('SRD entry missing');
    const spellId = '223e4567-e89b-42d3-a456-426614174000';
    const speciesId = '323e4567-e89b-42d3-a456-426614174000';
    const catalog = ContentCatalogSchema.parse({
      [spellId]: { id: spellId, kind: 'spell', status: 'published', revision: 1, definition: { ...fireball, id: 'homebrew_frostball', name: 'Bola de gelo' } },
      [speciesId]: { id: speciesId, kind: 'species', status: 'draft', revision: 1, definition: { ...dwarf, id: 'homebrew_dwarf', name: 'Anão rascunho' } },
    });
    const page = browseCompendium(srd, catalog, { ...all, source: 'campaign' });
    expect(page.entries).toMatchObject([{ id: 'homebrew_frostball', pack: 'campaign-spells', category: 'spells', source: 'campaign', spellLevel: 3 }]);
    expect(page.packCounts['campaign-spells']).toBe(1);
    expect(page.packCounts['campaign-origins']).toBeUndefined();
    expect(page.packCounts.spells).toBe(srd.spells.length);
  });

  it('applies contextual spell, creature and item filters and sorting', () => {
    const spells = browseCompendium(srd, undefined, {
      ...all, category: 'spells', spellLevel: 3, spellSchool: 'evocation', spellClass: 'wizard',
    });
    expect(spells.entries.some(entry => entry.id === 'fireball')).toBe(true);
    expect(spells.entries.every(entry => entry.spellLevel === 3)).toBe(true);

    const rituals = browseCompendium(srd, undefined, { ...all, category: 'spells', spellRitual: true, sort: 'level_asc' });
    expect(rituals.total).toBeGreaterThan(0);
    expect(rituals.entries.every(entry => entry.spellRitual === true)).toBe(true);
    expect(rituals.entries[0]?.spellLevel).toBeLessThanOrEqual(rituals.entries.at(-1)?.spellLevel ?? 9);

    const creatures = browseCompendium(srd, undefined, {
      ...all, category: 'creatures', creatureType: 'dragon', crBucket: '17+', sort: 'cr_desc',
    });
    expect(creatures.total).toBeGreaterThan(0);
    expect((creatures.entries[0]?.cr ?? 0)).toBeGreaterThanOrEqual(17);

    const magicAttuned = browseCompendium(srd, undefined, {
      ...all, category: 'items', itemKind: 'magic_item', itemAttunement: true,
    });
    expect(magicAttuned.total).toBeGreaterThan(0);
    expect(magicAttuned.entries.every(entry => entry.facts.includes('Requer sintonização'))).toBe(true);
  });
});
