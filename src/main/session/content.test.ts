import { randomUUID } from 'node:crypto';
import { inventoryEntryProblems, loadSrdCompendium, resolveCreature } from 'rules-engine';
import { BackgroundSchema, CharacterSchema } from 'rules-engine/schemas';
import { describe, expect, it } from 'vitest';
import dwarfFighter from '../../../packages/rules-engine/tests/fixtures/dwarf-fighter-5.json';
import {
  applyPatch, ContentPayloadSchema, EditableContentPayloadSchema, ContentRecordSchema, IntentSchema, contentCatalogProblem, contentDefinitionProblem, diceProblem, type Intent, MAX_CONTENT_DICE, publishedContent,
  type ContentPayload, type SessionCharacter, type SessionState, SessionStateSchema,
} from '../../shared/protocol';
import { buildHomebrewFile, readHomebrewFile } from '../../shared/homebrew-file';
import { makeToken } from '../../shared/protocol/test-fixtures';
import { campaignCompendium, COMPENDIUM_LIST } from '../campaign-compendium';
import { characterSheet } from '../character-sheet';
import { browseCompendium } from '../compendium-browser';
import { npcDefenseView, presentMonsterBlock } from '../compendium';
import { npcRollPreviews } from './npc-rolls';
import { contentReferenceProblem } from './content';
import { sessionAssets } from '../assets/session-assets';
import { studioRevisionMigration, studioRevisionProblem, studioRevisionSummary } from '../compendium-studio/revision-change';
import { HostSession, type IntentOutcome, type SessionDeps } from './executor';

/** Catálogo de conteúdo de todos os tipos (nota 0232). */

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };

const applied = (o: IntentOutcome): boolean => o.result.status === 'applied';
const reason = (o: IntentOutcome): string | undefined => (o.result.status === 'rejected' ? o.result.message : undefined);

function table(overrides: Partial<SessionDeps> = {}) {
  const session = new HostSession({ id: randomUUID(), name: 'Mesa' }, GM, {
    rng: { roll: () => 1 },
    now: () => 1763769600000,
    newId: randomUUID,
    monsterExists: (id) => compendium.creatures.some((c) => c.id === id),
    assetExists: () => false,
    pruneSteps: (s) => s,
    itemProblems: (entry, state) => inventoryEntryProblems(entry, campaignCompendium(compendium, state?.content)),
    characterSheet: (c, state) => characterSheet(c, campaignCompendium(compendium, state?.content)).sheet ?? undefined,
    monsterHpMax: (id) => compendium.creatures.find((c) => c.id === id)?.hp.average,
    creature: (id, state) => campaignCompendium(compendium, state?.content).creatures.find((c) => c.id === id),
    item: (id, state) => campaignCompendium(compendium, state?.content).items.find((x) => x.id === id),
    spell: (id) => compendium.spells.find((s) => s.id === id),
    ...overrides,
  });
  session.connect(ANA);
  const records = () => Object.values(session.state.content ?? {});
  return { session, records };
}

const dwarf = compendium.species.find((s) => s.id === 'dwarf');
if (!dwarf) throw new Error('dwarf missing');
const mountainDwarf = { ...dwarf, id: 'homebrew_mountain_dwarf', name: 'Anão da montanha', speed: 40 };
const createSpecies: Intent = { kind: 'content.create', data: { content: { kind: 'species', definition: mountainDwarf } } };

describe('native definition artwork', () => {
  it('validates asset content, preserves artwork on ordinary updates and exposes it only after publication', () => {
    const image = 'a'.repeat(64), invalid = 'b'.repeat(64);
    const png = Buffer.from([137,80,78,71,13,10,26,10]);
    const { session, records } = table({ assetExists: hash => hash === image || hash === invalid, readAsset: hash => hash === image ? png : hash === invalid ? Buffer.from('invalid') : undefined });
    expect(applied(session.handle(GM.playerId, createSpecies))).toBe(true);
    const record=records()[0];
    if(!record)throw new Error('missing record');
    const update=(revision:number,artwork?:string|null):Intent=>({kind:'content.update',data:{id:record.id,expectedRevision:revision,content:{kind:'species',definition:mountainDwarf},...(artwork===undefined?{}:{artwork})}});
    expect(reason(session.handle(ANA.playerId,update(1,image)))).toBeDefined();
    expect(reason(session.handle(GM.playerId,update(1,invalid)))).toBeDefined();
    expect(applied(session.handle(GM.playerId,update(1,image)))).toBe(true);
    expect(records()[0]?.artwork).toBe(image);
    expect(sessionAssets(session.viewFor(ANA.playerId)).has(image)).toBe(false);
    expect(sessionAssets(session.state).has(image)).toBe(true);
    expect(reason(session.handle(GM.playerId,update(1,null)))).toBeDefined();
    expect(applied(session.handle(GM.playerId,update(2)))).toBe(true);
    expect(records()[0]?.artwork).toBe(image);
    expect(applied(session.handle(GM.playerId,{kind:'content.publish',data:{id:record.id,expectedRevision:3}}))).toBe(true);
    expect(sessionAssets(session.viewFor(ANA.playerId)).has(image)).toBe(true);
    expect(ContentRecordSchema.parse(records()[0]).artwork).toBe(image);
    expect(applied(session.handle(GM.playerId,update(3,null)))).toBe(true);
    expect(records()[0]?.artwork).toBeUndefined();
    expect(sessionAssets(session.viewFor(ANA.playerId)).has(image)).toBe(false);
  });
});

describe('campaign catalog editing and cloning', () => {
  it('keeps legacy spell definitions readable while rejecting new invalid target counts', () => {
    const spell = compendium.spells.find(s => s.id === 'fireball');
    if (!spell) throw new Error('Missing Fireball');
    const definition = { ...spell, id: 'homebrew_legacy_oversize',
      resolution: spell.resolution.map(part => part.kind === 'save' ? { ...part, count: { base: 21 } } : part) };
    const content = { kind: 'spell' as const, definition };
    const id = randomUUID();
    const old = { ...content, id, revision: 1, status: 'draft' as const };
    expect(ContentRecordSchema.safeParse(old).success).toBe(true);
    expect(SessionStateSchema.safeParse({ ...table().session.state, content: { [id]: old } }).success).toBe(true);
    expect(ContentPayloadSchema.safeParse(content).success).toBe(false);
    expect(IntentSchema.safeParse({ kind: 'content.create', data: { content } }).success).toBe(false);
    const corrected = { ...content, definition: { ...spell, id: definition.id } };
    expect(IntentSchema.safeParse({ kind: 'content.update', data: { id, expectedRevision: 1, content: corrected } }).success).toBe(true);
    expect(IntentSchema.safeParse({ kind: 'content.override', data: { expected: content, content: corrected } }).success).toBe(true);
  });

  it('accepts shipped native definitions as editing bases, without relaxing the homebrew create schema',()=>{
    const issues=Object.entries(COMPENDIUM_LIST).flatMap(([kind,key])=>compendium[key].flatMap(definition=>{
      const checked=EditableContentPayloadSchema.safeParse({kind,definition});
      return checked.success?[]:[{kind,id:definition.id,issue:checked.error.issues[0]?.message}];
    }));
    expect(issues).toEqual([]);
  });
  it.each(Object.entries(COMPENDIUM_LIST))('stores a same-identity local revision of native %s', (kind,key)=>{
    const initial=compendium[key][0];
    if(!initial)throw new Error('Empty native catalog: '+kind);
    const expected=EditableContentPayloadSchema.parse({kind,definition:initial});
    const content=EditableContentPayloadSchema.parse({kind,definition:{...initial,name:initial.name+' local'}});
    const {session,records}=table();
    const result=session.handle(GM.playerId,{kind:'content.override',data:{expected,content}});
    expect(result.result,reason(result)).toMatchObject({status:'applied'});
    expect(records()[0]).toMatchObject({origin:{kind:'srd'},definition:{id:initial.id,name:initial.name+' local'}});
    expect(campaignCompendium(compendium,session.state.content)[key].filter(row=>row.id===initial.id)).toMatchObject([{name:initial.name+' local'}]);
  });


  it('edits a shipped spell with the original identity, protects authority and rejects a stale first edit', () => {
    const spell=compendium.spells.find(row=>row.id==='fire_bolt');
    if(!spell)throw new Error('Missing Fire Bolt');
    const {session,records}=table();
    const base={kind:'spell',definition:spell} as const;
    const edit:Intent={kind:'content.override',data:{expected:base,content:{kind:'spell',definition:{...spell,range:'75 feet'}}}};
    expect(reason(session.handle(ANA.playerId,edit))).toBeDefined();
    expect(applied(session.handle(GM.playerId,edit))).toBe(true);
    const record=records()[0];
    if(!record)throw new Error('Missing campaign revision');
    expect(record).toMatchObject({origin:{kind:'srd'},status:'published',revision:1,definition:{id:'fire_bolt',range:'75 feet'}});
    expect(ContentRecordSchema.safeParse(record).success).toBe(true);
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
    expect(campaignCompendium(compendium,session.viewFor(ANA.playerId).content).spells.filter(row=>row.id==='fire_bolt')).toMatchObject([{range:'75 feet'}]);
    expect(spell.range).toBe('120 feet');
    expect(reason(session.handle(GM.playerId,edit))).toBeDefined();
    expect(applied(session.handle(GM.playerId,{kind:'content.update',data:{id:record.id,expectedRevision:1,content:{kind:'spell',definition:{...spell,range:'90 feet'}}}}))).toBe(true);
    expect(records()[0]).toMatchObject({origin:{kind:'srd'},definition:{range:'90 feet'},revision:2});
    expect(ContentPayloadSchema.safeParse(base).success).toBe(false);
    expect(reason(session.handle(GM.playerId,{kind:'content.override',data:{expected:{kind:'spell',definition:{...spell,id:'nonexistent'}},content:{kind:'spell',definition:{...spell,id:'nonexistent'}}}}))).toBeDefined();
    expect(applied(session.handle(GM.playerId,{kind:'content.clone',data:{kind:'spell',sourceId:'fire_bolt',id:'homebrew_fire_copy'}}))).toBe(true);
    expect(records().find(row=>row.status==='draft')).toMatchObject({definition:{id:'homebrew_fire_copy',range:'90 feet'}});
    expect(Object.values(session.viewFor(ANA.playerId).content??{})).toHaveLength(1);
  });
});

describe('content catalog: drafts, publication and players', () => {
  it('lets only the GM create drafts and never sends them to players', () => {
    const { session, records } = table();
    expect(reason(session.handle(ANA.playerId, createSpecies))).toBeDefined();
    const created = session.handle(GM.playerId, createSpecies);
    expect(applied(created)).toBe(true);
    expect(records()).toMatchObject([{ kind: 'species', status: 'draft', revision: 1, definition: { id: 'homebrew_mountain_dwarf' } }]);
    expect(session.viewFor(ANA.playerId).content).toEqual({});
    if (!created.change) throw new Error('missing change');
    expect(session.patchFor(created.change, ANA.playerId).ops).toEqual([]);
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });

  it('publishes into the campaign compendium, reaches players and recalculates sheets when edited', () => {
    const { session, records } = table();
    session.handle(GM.playerId, createSpecies);
    const draft = records()[0];
    if (!draft) throw new Error('missing draft');
    const publish = session.handle(GM.playerId, { kind: 'content.publish', data: { id: draft.id, expectedRevision: 1 } });
    expect(applied(publish)).toBe(true);
    if (!publish.change) throw new Error('missing change');
    expect(session.patchFor(publish.change, ANA.playerId).ops).toEqual([{ op: 'add', path: `/content/${draft.id}`, value: session.state.content?.[draft.id] }]);
    expect(publishedContent(session.viewFor(ANA.playerId).content)).toHaveLength(1);

    // Uma ficha feita com a espécie publicada, pelo motor, como qualquer espécie do SRD.
    session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Thorin' } });
    const characterId = Object.keys(session.state.characters)[0] ?? '';
    const fixture = dwarfFighter as unknown as { character: { baseScores: SessionCharacter['baseScores']; steps: unknown } };
    const steps = JSON.parse(JSON.stringify(fixture.character.steps).replace('"dwarf"', '"homebrew_mountain_dwarf"')) as unknown;
    expect(applied(session.handle(ANA.playerId, { kind: 'character.update', data: { characterId, baseScores: fixture.character.baseScores ?? undefined, steps: CharacterSchema.shape.steps.parse(steps) } }))).toBe(true);
    const walk = () => {
      const character = session.state.characters[characterId];
      return character ? session.deps.characterSheet(character)?.speed.walk.total : undefined;
    };
    expect(walk()).toBe(40);

    // Escolha do usuário (14/12/2026): a mecânica de um publicado muda e as fichas se recalculam.
    const update = session.handle(GM.playerId, { kind: 'content.update', data: { id: draft.id, expectedRevision: 1, content: { kind: 'species', definition: { ...mountainDwarf, speed: 45 } } } });
    expect(applied(update)).toBe(true);
    expect(session.state.content?.[draft.id]).toMatchObject({ status: 'published', revision: 2 });
    expect(walk()).toBe(45);
    if (!update.change) throw new Error('missing change');
    expect(session.patchFor(update.change, ANA.playerId).ops).toEqual([{ op: 'add', path: `/content/${draft.id}`, value: session.state.content?.[draft.id] }]);
  });

  it('rejects stale revisions, kind or id changes, SRD ids and removing published content', () => {
    const { session, records } = table();
    session.handle(GM.playerId, createSpecies);
    const draft = records()[0];
    if (!draft) throw new Error('missing draft');
    const update = (expectedRevision: number, definition: unknown, kind = 'species') => session.handle(GM.playerId, {
      kind: 'content.update', data: { id: draft.id, expectedRevision, content: { kind, definition } },
    } as Intent);
    expect(reason(update(5, mountainDwarf))).toBe('Conteúdo alterado ou removido');
    expect(reason(update(1, { ...mountainDwarf, id: 'homebrew_other' }))).toBe('Identificador e tipo do conteúdo são imutáveis');
    expect(applied(update(1, { ...mountainDwarf, name: 'Anão das colinas' }))).toBe(true);
    expect(reason(session.handle(GM.playerId, { kind: 'content.create', data: { content: { kind: 'species', definition: mountainDwarf } } }))).toBe('Identificador já existe na campanha');
    expect(reason(session.handle(GM.playerId, { kind: 'content.create', data: { content: { kind: 'species', definition: { ...dwarf } } } }))).toBe('Identificador já existe no SRD');
    expect(applied(session.handle(GM.playerId, { kind: 'content.publish', data: { id: draft.id, expectedRevision: 2 } }))).toBe(true);
    expect(reason(session.handle(GM.playerId, { kind: 'content.remove', data: { id: draft.id, expectedRevision: 2 } }))).toBe('Conteúdo publicado não pode ser excluído');
  });

  it('removes drafts, and checks references only on publication', () => {
    const { session, records } = table();
    const champion = compendium.subclasses[0];
    if (!champion) throw new Error('subclass missing');
    const orphan = { ...champion, id: 'homebrew_orphan_path', classId: 'homebrew_missing_class' };
    expect(applied(session.handle(GM.playerId, { kind: 'content.create', data: { content: { kind: 'subclass', definition: orphan } } }))).toBe(true);
    const draft = records()[0];
    if (!draft) throw new Error('missing draft');
    expect(reason(session.handle(GM.playerId, { kind: 'content.publish', data: { id: draft.id, expectedRevision: 1 } }))).toBe('Classe inexistente: homebrew_missing_class');
    expect(applied(session.handle(GM.playerId, { kind: 'content.remove', data: { id: draft.id, expectedRevision: 1 } }))).toBe(true);
    expect(records()).toEqual([]);
  });

  it('checks the base items, spells and creatures of published homebrew items', () => {
    const { session, records } = table();
    const sword = { id: 'homebrew_odd_sword', name: 'Espada', kind: 'magic_item', category: 'weapon', rarity: 'rare', activation: 'equipped',
      base: { kind: 'weapon', ids: ['chain_mail'] }, effects: [] };
    expect(applied(session.handle(GM.playerId, { kind: 'item_definition.create', data: { definition: sword } } as Intent))).toBe(true);
    const draft = records()[0];
    if (!draft) throw new Error('missing draft');
    expect(reason(session.handle(GM.playerId, { kind: 'item_definition.publish', data: { draftId: draft.id, expectedRevision: 1 } }))).toBe('Item base inexistente: chain_mail');
  });
});

describe('content references of grants (note 0235)', () => {
  it('requires the granted feats and spells to exist when publishing', () => {
    const { session, records } = table();
    const acolyte = compendium.backgrounds.find((b) => b.id === 'acolyte');
    if (!acolyte) throw new Error('acolyte missing');
    const orphan = { ...acolyte, id: 'homebrew_orphan', levels: [{ level: 1, grants: [{ kind: 'feat' as const, featId: 'homebrew_missing_feat' }] }] };
    session.handle(GM.playerId, { kind: 'content.create', data: { content: { kind: 'background', definition: orphan } } });
    const draft = records()[0];
    if (!draft) throw new Error('missing draft');
    expect(reason(session.handle(GM.playerId, { kind: 'content.publish', data: { id: draft.id, expectedRevision: 1 } }))).toBe('Talento inexistente: homebrew_missing_feat');

    const spellFeat = { id: 'homebrew_spell_feat', name: 'Magia', category: 'origin' as const, repeatable: false, grants: [{ kind: 'effect' as const, effect: { type: 'grant_spell' as const, spellId: 'homebrew_missing_spell', ability: 'int' as const, uses: 'at_will' as const } }] };
    session.handle(GM.playerId, { kind: 'content.create', data: { content: { kind: 'feat', definition: spellFeat } } });
    const feat = records().find((r) => r.kind === 'feat');
    if (!feat) throw new Error('missing feat');
    expect(reason(session.handle(GM.playerId, { kind: 'content.publish', data: { id: feat.id, expectedRevision: 1 } }))).toBe('Magia inexistente: homebrew_missing_spell');

    // Um antecedente que concede um talento publicado da campanha passa.
    const own = { id: 'homebrew_own_feat', name: 'Próprio', category: 'origin' as const, repeatable: false, grants: [] };
    session.handle(GM.playerId, { kind: 'content.create', data: { content: { kind: 'feat', definition: own } } });
    const ownRecord = records().find((r) => r.definition.id === 'homebrew_own_feat');
    if (!ownRecord) throw new Error('missing own feat');
    expect(applied(session.handle(GM.playerId, { kind: 'content.publish', data: { id: ownRecord.id, expectedRevision: 1 } }))).toBe(true);
    expect(applied(session.handle(GM.playerId, { kind: 'content.update', data: { id: draft.id, expectedRevision: 1, content: { kind: 'background', definition: { ...orphan, levels: [{ level: 1, grants: [{ kind: 'feat', featId: 'homebrew_own_feat' }] }] } } } }))).toBe(true);
    expect(applied(session.handle(GM.playerId, { kind: 'content.publish', data: { id: draft.id, expectedRevision: 2 } }))).toBe(true);
  });
});

describe('class editor (note 0237)', () => {
  const fighter = compendium.classes.find((c) => c.id === 'fighter');
  if (!fighter) throw new Error('fighter missing');
  const warrior = { ...fighter, id: 'homebrew_warrior', name: 'Guerreiro', hitDie: 10 as const };

  it('builds characters with a published class and recalculates them when the class changes', () => {
    const { session, records } = table();
    session.handle(GM.playerId, { kind: 'content.create', data: { content: { kind: 'class', definition: warrior } } });
    const draft = records()[0];
    if (!draft) throw new Error('missing draft');
    expect(applied(session.handle(GM.playerId, { kind: 'content.publish', data: { id: draft.id, expectedRevision: 1 } }))).toBe(true);

    session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Bruna' } });
    const characterId = Object.keys(session.state.characters)[0] ?? '';
    const fixture = dwarfFighter as unknown as { character: { baseScores: SessionCharacter['baseScores']; steps: unknown[] } };
    const steps = JSON.parse(JSON.stringify(fixture.character.steps.slice(0, 3)).replaceAll('"fighter"', '"homebrew_warrior"')) as unknown;
    expect(applied(session.handle(ANA.playerId, { kind: 'character.update', data: { characterId, baseScores: fixture.character.baseScores ?? undefined, steps: CharacterSchema.shape.steps.parse(steps) } }))).toBe(true);
    const hp = () => {
      const character = session.state.characters[characterId];
      return character ? session.deps.characterSheet(character)?.hpMax.total : undefined;
    };
    const before = hp();
    expect(before).toBeDefined();
    expect(applied(session.handle(GM.playerId, { kind: 'content.update', data: { id: draft.id, expectedRevision: 1, content: { kind: 'class', definition: { ...warrior, hitDie: 12 } } } }))).toBe(true);
    expect(hp()).toBe((before ?? 0) + 2);
  });

  it('checks the spell lists and the starting grants of a class', () => {
    const compendiumNow = campaignCompendium(compendium, {});
    const spellChoice = (lists: string[]) => ({ kind: 'choice' as const, id: 'cantrips', count: 2, options: { pick: 'spell' as const, lists, minLevel: 0, maxLevel: 0 } });
    const withLists = (lists: string[]) => ({ ...warrior, levels: [{ level: 1, grants: [spellChoice(lists)] }] });
    expect(contentReferenceProblem(compendiumNow, { kind: 'class', definition: withLists(['wizard']) })).toBeUndefined();
    // Uma lista só da classe nova: as magias homebrew dela entram depois.
    expect(contentReferenceProblem(compendiumNow, { kind: 'class', definition: withLists(['homebrew_warrior']) })).toBeUndefined();
    expect(contentReferenceProblem(compendiumNow, { kind: 'class', definition: withLists(['homebrew_nowhere']) })).toBe('Lista de magias inexistente: homebrew_nowhere');
    expect(contentReferenceProblem(compendiumNow, { kind: 'feat', definition: { id: 'homebrew_x', name: 'X', category: 'origin', repeatable: false, grants: [spellChoice(['homebrew_warrior'])] } }))
      .toBe('Lista de magias inexistente: homebrew_warrior');
    expect(contentReferenceProblem(compendiumNow, { kind: 'class', definition: { ...warrior, startingGrants: [{ kind: 'feat', featId: 'homebrew_missing' }] } }))
      .toBe('Talento inexistente: homebrew_missing');
  });

  it('accepts the references of every SRD entry, so a published copy of the SRD is valid', () => {
    const lists = { species: 'species', background: 'backgrounds', feat: 'feats', class: 'classes', subclass: 'subclasses', spell: 'spells', creature: 'creatures',
      trap: 'traps', hazard: 'hazards', affliction: 'afflictions' } as const;
    for (const [kind, list] of Object.entries(lists)) {
      for (const entry of compendium[list]) {
        expect(contentReferenceProblem(compendium, { kind, definition: entry } as never), `${kind}:${entry.id}`).toBeUndefined();
      }
    }
  });
});

describe('subclass editor (note 0238)', () => {
  const champion = compendium.subclasses.find((s) => s.id === 'champion');
  const fighter = compendium.classes.find((c) => c.id === 'fighter');
  if (!champion || !fighter) throw new Error('champion missing');

  it('publishes a subclass of a published homebrew class and builds characters with it', () => {
    const { session, records } = table();
    const warrior = { ...fighter, id: 'homebrew_warrior', name: 'Guerreiro' };
    const brute = { ...champion, id: 'homebrew_brute', name: 'Bruto', classId: 'homebrew_warrior' };
    session.handle(GM.playerId, { kind: 'content.create', data: { content: { kind: 'subclass', definition: brute } } });
    session.handle(GM.playerId, { kind: 'content.create', data: { content: { kind: 'class', definition: warrior } } });
    const id = (definitionId: string) => records().find((r) => r.definition.id === definitionId)?.id ?? '';
    // A classe ainda é rascunho: a subclasse espera por ela.
    expect(reason(session.handle(GM.playerId, { kind: 'content.publish', data: { id: id('homebrew_brute'), expectedRevision: 1 } }))).toBe('Classe inexistente: homebrew_warrior');
    expect(applied(session.handle(GM.playerId, { kind: 'content.publish', data: { id: id('homebrew_warrior'), expectedRevision: 1 } }))).toBe(true);
    expect(applied(session.handle(GM.playerId, { kind: 'content.publish', data: { id: id('homebrew_brute'), expectedRevision: 1 } }))).toBe(true);

    session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Bruna' } });
    const characterId = Object.keys(session.state.characters)[0] ?? '';
    const fixture = dwarfFighter as unknown as { character: { baseScores: SessionCharacter['baseScores']; steps: unknown[] } };
    const steps = JSON.parse(JSON.stringify(fixture.character.steps.slice(0, 5)).replaceAll('"fighter"', '"homebrew_warrior"').replace('"champion"', '"homebrew_brute"')) as unknown;
    expect(applied(session.handle(ANA.playerId, { kind: 'character.update', data: { characterId, baseScores: fixture.character.baseScores ?? undefined, steps: CharacterSchema.shape.steps.parse(steps) } }))).toBe(true);
    const character = session.state.characters[characterId];
    if (!character) throw new Error('missing character');
    const built = characterSheet(character, campaignCompendium(compendium, session.state.content));
    expect(built.sheet?.classes).toMatchObject([{ classId: 'homebrew_warrior', level: 3, subclassId: 'homebrew_brute' }]);
    // Improved Critical, copiado do Champion, chega aos ataques (o desarmado existe sempre).
    expect(built.sheet?.attacks.length).toBeGreaterThan(0);
    expect(built.sheet?.attacks.every((attack) => attack.critRange === 19)).toBe(true);
  });
});

describe('spell editor (note 0239)', () => {
  const fireball = compendium.spells.find((s) => s.id === 'fireball');
  const familiar = compendium.spells.find((s) => s.summon?.options.length);
  if (!fireball || !familiar) throw new Error('spells missing');

  it('checks the classes and summoned creatures of a spell', () => {
    const srd = campaignCompendium(compendium, {});
    expect(contentReferenceProblem(srd, { kind: 'spell', definition: { ...fireball, id: 'homebrew_burst', classes: ['wizard', 'homebrew_nowhere'] } }))
      .toBe('Classe inexistente: homebrew_nowhere');
    const summon = familiar.summon;
    if (!summon) throw new Error('summon missing');
    expect(contentReferenceProblem(srd, { kind: 'spell', definition: { ...familiar, id: 'homebrew_pet', summon: { ...summon, options: [{ monsterId: 'homebrew_ghost', count: 1 }] } } }))
      .toBe('Criatura inexistente: homebrew_ghost');
  });

  it('puts a published spell on the class spell list of the campaign', () => {
    const { session, records } = table();
    const burst = { ...fireball, id: 'homebrew_burst', name: 'Explosão', classes: ['wizard'] };
    session.handle(GM.playerId, { kind: 'content.create', data: { content: { kind: 'spell', definition: burst } } });
    const draft = records()[0];
    if (!draft) throw new Error('missing draft');
    expect(applied(session.handle(GM.playerId, { kind: 'content.publish', data: { id: draft.id, expectedRevision: 1 } }))).toBe(true);
    const campaign = campaignCompendium(compendium, session.state.content);
    expect(campaign.spells.filter((s) => s.level === 3 && s.classes.includes('wizard')).map((s) => s.id)).toContain('homebrew_burst');
  });
});

describe('creature editor (note 0240)', () => {
  const mage = compendium.creatures.find((c) => c.actions.some((a) => a.kind === 'spellcasting'));
  const guard = compendium.creatures.find((c) => c.gear.some((g) => g.itemId));
  if (!mage || !guard) throw new Error('creatures missing');

  it('checks the spells, gear and other forms of a creature', () => {
    const srd = campaignCompendium(compendium, {});
    const actions = mage.actions.map((a) => (a.kind === 'spellcasting' ? { ...a, spells: [{ ...a.spells[0], spellId: 'homebrew_missing_spell' }] } : a));
    expect(contentReferenceProblem(srd, { kind: 'creature', definition: { ...mage, id: 'homebrew_mage', actions } as never })).toBe('Magia inexistente: homebrew_missing_spell');
    expect(contentReferenceProblem(srd, { kind: 'creature', definition: { ...guard, id: 'homebrew_guard', gear: [{ name: 'Lâmina', itemId: 'homebrew_blade' }] } }))
      .toBe('Item inexistente: homebrew_blade');
    const trait = { id: 'shift', name: 'Forma', description: 'Muda.', effects: [], becomes: { monsterId: 'homebrew_other' } };
    expect(contentReferenceProblem(srd, { kind: 'creature', definition: { ...guard, id: 'homebrew_guard', traits: [trait] } })).toBe('Criatura inexistente: homebrew_other');
  });

  it('previews the stat block of a creature being edited', () => {
    const block = presentMonsterBlock({ ...mage, id: 'homebrew_mage', name: 'Maga', ac: 17 }, compendium.spells);
    expect(block.creature).toMatchObject({ name: 'Maga', ac: 17 });
    expect(block.spells.length).toBeGreaterThan(0);
  });

  it('publishes into the campaign compendium, where tokens come from', () => {
    const { session, records } = table();
    session.handle(GM.playerId, { kind: 'content.create', data: { content: { kind: 'creature', definition: { ...guard, id: 'homebrew_guard', name: 'Vigia' } } } });
    const draft = records()[0];
    if (!draft) throw new Error('missing draft');
    expect(applied(session.handle(GM.playerId, { kind: 'content.publish', data: { id: draft.id, expectedRevision: 1 } }))).toBe(true);
    const campaign = campaignCompendium(compendium, session.state.content);
    expect(resolveCreature(campaign.creatures, campaign.spells, 'homebrew_guard')?.name).toBe('Vigia');
  });
});

describe('affliction references (note 0243)', () => {
  it('checks the cursing creature and action, immune species, ending spells and ointment', () => {
    const srd = campaignCompendium(compendium, {});
    const curse = compendium.afflictions.find((a) => a.source);
    const rot = compendium.afflictions.find((a) => a.ointment);
    if (!curse?.source || !rot) throw new Error('afflictions missing');
    const check = (definition: object) => contentReferenceProblem(srd, { kind: 'affliction', definition: { ...curse, id: 'homebrew_curse', ...definition } });
    expect(check({ source: { ...curse.source, monsters: ['homebrew_ghost'] } })).toBe('Criatura inexistente: homebrew_ghost');
    expect(check({ source: { ...curse.source, actionId: 'homebrew_touch' } })).toMatch(/^Ação inexistente em .+: homebrew_touch$/);
    expect(check({ immuneSpecies: ['homebrew_elf'] })).toBe('Espécie inexistente: homebrew_elf');
    expect(check({ endedBy: ['homebrew_cure'] })).toBe('Magia inexistente: homebrew_cure');
    expect(contentReferenceProblem(srd, { kind: 'affliction', definition: { ...rot, id: 'homebrew_rot', ointment: { tool: 'homebrew_salve', doses: 3 } } })).toBe('Item inexistente: homebrew_salve');
  });
});

describe('content catalog limits', () => {
  it('bounds dice in any field and the catalog as a whole', () => {
    expect(diceProblem(`${MAX_CONTENT_DICE}d6`)).toBeUndefined();
    expect(diceProblem(`${MAX_CONTENT_DICE + 1}d6`)).toBeDefined();
    expect(diceProblem('1d4+2000')).toBeDefined();
    expect(diceProblem('Um texto com 999d6 no meio')).toBeUndefined();
    const id = randomUUID();
    const record = ContentRecordSchema.parse({ id, kind: 'species', status: 'draft', revision: 1, definition: mountainDwarf });
    expect(contentCatalogProblem({ [id]: record })).toBeUndefined();
    expect(contentCatalogProblem({ [randomUUID()]: record })).toBe('Catálogo de conteúdo inconsistente');
    const twin = { ...record, id: randomUUID() };
    expect(contentCatalogProblem({ [id]: record, [twin.id]: twin })).toBe('Identificador repetido: homebrew_mountain_dwarf');
    expect(ContentRecordSchema.safeParse({ ...record, extra: true }).success).toBe(false);
    expect(ContentRecordSchema.safeParse({ ...record, kind: 'spell' }).success).toBe(false);
  });

  it('accepts every SRD entry under the homebrew limits, so a copy of the SRD is always valid', () => {
    for (const list of Object.values(COMPENDIUM_LIST)) {
      for (const entry of compendium[list]) {
        expect(contentDefinitionProblem({ ...entry, id: `homebrew_${entry.id}` }), `${list}:${entry.id}`).toBeUndefined();
      }
    }
  });
});

describe('homebrew file between campaigns (note 0247)', () => {
  it('brings a class and its subclass to another table as drafts that publish in order', () => {
    const fighter = compendium.classes.find((c) => c.id === 'fighter');
    const champion = compendium.subclasses.find((s) => s.classId === 'fighter');
    if (!fighter || !champion) throw new Error('SRD entries missing');
    const source = table();
    const cls: Intent = { kind: 'content.create', data: { content: { kind: 'class', definition: { ...fighter, id: 'homebrew_knight', name: 'Cavaleiro' } } } };
    const sub: Intent = { kind: 'content.create', data: { content: { kind: 'subclass', definition: { ...champion, id: 'homebrew_banneret', name: 'Porta-estandarte', classId: 'homebrew_knight' } } } };
    expect(applied(source.session.handle(GM.playerId, cls))).toBe(true);
    expect(applied(source.session.handle(GM.playerId, sub))).toBe(true);

    const read = readHomebrewFile(buildHomebrewFile(source.records(), '0.7.0', new Date()), 'homebrew.json');
    expect(read.invalid).toEqual([]);
    const target = table();
    for (const content of read.entries) expect(applied(target.session.handle(GM.playerId, { kind: 'content.create', data: { content } }))).toBe(true);
    expect(target.records().map((r) => [r.kind, r.status])).toEqual([['class', 'draft'], ['subclass', 'draft']]);

    // A subclasse espera a classe ser publicada, como qualquer rascunho.
    const publish = (kind: string) => {
      const record = target.records().find((r) => r.kind === kind);
      if (!record) throw new Error('record missing');
      return target.session.handle(GM.playerId, { kind: 'content.publish', data: { id: record.id, expectedRevision: record.revision } });
    };
    expect(reason(publish('subclass'))).toBe('Classe inexistente: homebrew_knight');
    expect(applied(publish('class'))).toBe(true);
    expect(applied(publish('subclass'))).toBe(true);

    // Importar de novo o mesmo arquivo esbarra nos identificadores que já existem.
    const again = read.entries[0];
    if (!again) throw new Error('entry missing');
    expect(reason(target.session.handle(GM.playerId, { kind: 'content.create', data: { content: again } }))).toBe('Identificador já existe na campanha');
  });
});

describe('published item mechanics (note 0248)', () => {
  it('edits a published item and adjusts the copies in inventories', () => {
    const ring = compendium.items.find((i) => i.id === 'ring_of_protection');
    if (!ring || ring.kind !== 'magic_item') throw new Error('ring missing');
    const { session, records } = table();
    const definition = { ...ring, id: 'homebrew_ring', name: 'Anel da casa' };
    session.handle(GM.playerId, { kind: 'content.create', data: { content: { kind: 'item', definition } } });
    const draft = records()[0];
    if (!draft) throw new Error('draft missing');
    expect(applied(session.handle(GM.playerId, { kind: 'content.publish', data: { id: draft.id, expectedRevision: 1 } }))).toBe(true);

    session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Thorin' } });
    const characterId = Object.keys(session.state.characters)[0] ?? '';
    expect(applied(session.handle(ANA.playerId, { kind: 'inventory.add', data: { characterId, itemId: 'homebrew_ring' } }))).toBe(true);
    const copy = () => session.state.characters[characterId]?.inventory.items.find((e) => e.itemId === 'homebrew_ring');
    const instanceId = copy()?.instanceId ?? '';
    expect(applied(session.handle(ANA.playerId, { kind: 'inventory.update', data: { characterId, instanceId, equipped: true, attuned: true } }))).toBe(true);
    expect(copy()).toMatchObject({ attuned: true });

    // Outro tipo de item: recusado, e a cópia fica como estava.
    const sword = compendium.items.find((i) => i.id === 'longsword');
    const asWeapon = session.handle(GM.playerId, { kind: 'content.update', data: { id: draft.id, expectedRevision: 1, content: { kind: 'item', definition: { ...sword, id: 'homebrew_ring', name: 'Anel da casa' } as typeof definition } } });
    expect(reason(asWeapon)).toContain('tipo');

    // Sem sintonização: a cópia deixa de estar sintonizada, mas segue equipada.
    const plain = { ...definition, attunement: undefined, activation: 'equipped' as const };
    const update = session.handle(GM.playerId, { kind: 'content.update', data: { id: draft.id, expectedRevision: 1, content: { kind: 'item', definition: plain } } });
    expect(applied(update)).toBe(true);
    expect(session.state.content?.[draft.id]).toMatchObject({ status: 'published', revision: 2 });
    expect(copy()).toMatchObject({ instanceId, equipped: true, attuned: false });
    if (!update.change) throw new Error('missing change');
    expect(session.patchFor(update.change, ANA.playerId).ops.map((op) => op.path)).toEqual([`/content/${draft.id}`, `/characters/${characterId}/inventory`]);
    expect(SessionStateSchema.safeParse(session.state).error?.issues.slice(0, 2)).toBeUndefined();
  });
});


describe('NPC sheet creature variants', () => {
  function setup() {
    const { session, records } = table();
    const source = compendium.creatures.find(c => c.id === 'goblin_warrior');
    if (!source) throw new Error('Missing creature');
    expect(applied(session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Arena', width: 20, height: 20 } }))).toBe(true);
    const mapId = Object.keys(session.state.maps)[0];
    if (!mapId) throw new Error('Missing map');
    for (const [i, name] of ['Goblin A', 'Goblin B'].entries()) {
      expect(applied(session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name, position: { x: i * 150, y: 0 }, size: 'small', monsterId: source.id, ownerIds: [ANA.playerId] } }))).toBe(true);
    }
    const [first, second] = Object.values(session.state.tokens);
    if (!first || !second) throw new Error('Missing tokens');
    const intent = IntentSchema.parse({ kind: 'monster.edit_variant', data: {
      tokenId: first.id, expectedMonsterId: source.id, expectedRevision: null,
      definition: { ...source, name: 'Chefe', ac: 19, initiative: 4, abilities: { ...source.abilities, wis: 18 } },
    } });
    if (intent.kind !== 'monster.edit_variant') throw new Error('Wrong intent');
    return { session, records, source, first, second, intent };
  }

  it('publishes a variant and rebinds only the selected token, without losing its state', () => {
    const { session, records, source, first, second, intent } = setup();
    expect(applied(session.handle(GM.playerId, intent))).toBe(true);
    const variant = records()[0];
    if (!variant) throw new Error('Missing variant');
    expect(variant).toMatchObject({ kind: 'creature', status: 'published', revision: 1, definition: { name: 'Chefe', ac: 19, initiative: 4, abilities: { wis: 18 } } });
    expect(session.state.tokens[first.id]).toEqual({ ...first, name: 'Chefe', monsterId: variant.definition.id });
    expect(session.state.tokens[second.id]).toEqual(second);
    expect(source.ac).not.toBe(19);
    expect(variant.npcId).toBe(first.id);
    const page = browseCompendium(compendium, session.state.content, { query: 'Chefe', category: 'all', source: 'all', page: 0 });
    expect(page.entries.some(e => e.id === variant.definition.id)).toBe(false);
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
    expect(applied(session.handle(GM.playerId, intent))).toBe(false);
    expect(records()).toHaveLength(1);
  });

  it('keeps local naming and edits off the map, then removes the private block with its sheet', () => {
    const { session, records, first, second, source, intent } = setup();
    expect(applied(session.handle(GM.playerId, { kind: 'token.remove', data: { tokenId: first.id } }))).toBe(true);
    const change = session.handle(GM.playerId, { ...intent, data: { ...intent.data, definition: { ...source, ac: 17 } } });
    expect(applied(change)).toBe(true);
    expect(session.state.storedNpcs?.[first.id]).toMatchObject({ name: first.name, monsterId: records()[0]?.definition.id });
    expect(session.state.tokens[first.id]).toBeUndefined();
    expect(session.state.tokens[second.id]).toEqual(second);
    const before = session.viewFor(ANA.playerId);
    expect(publishedContent(before.content)).toHaveLength(1);
    const removed = session.handle(GM.playerId, { kind: 'sheet.remove', data: { id: first.id } });
    if (!removed.change) throw new Error('Sheet not removed');
    expect(records()).toHaveLength(0);
    expect(applyPatch(before, session.patchFor(removed.change, ANA.playerId).ops)).toEqual(session.viewFor(ANA.playerId));
  });

  it('projects a private campaign variant only while the player can read that NPC', () => {
    const { session, first, intent } = setup();
    session.handle(GM.playerId, intent);
    let view = session.viewFor(ANA.playerId);
    expect(publishedContent(view.content)).toHaveLength(1);
    for (const readerIds of [[], [ANA.playerId], []]) {
      const outcome = session.handle(GM.playerId, { kind: 'sheet.access', data: {
        id: first.id, type: 'npc', ownerId: GM.playerId, readerIds, editorIds: [], folder: null,
      } });
      if (!outcome.change) throw new Error('Access update failed');
      view = applyPatch(view, session.patchFor(outcome.change, ANA.playerId).ops);
      expect(view).toEqual(session.viewFor(ANA.playerId));
      expect(publishedContent(view.content)).toHaveLength(readerIds.length);
    }
  });

  it('publishes explicit saving throw proficiency without inferring legacy totals', () => {
    const { session, records, source, first, second, intent } = setup();
    const definition = { ...intent.data.definition, cr: 5 as const, saves: { con: 0 }, saveProficiencies: { dex: true, con: false } };
    expect(applied(session.handle(GM.playerId, { ...intent, data: { ...intent.data, definition } }))).toBe(true);
    expect(records()[0]).toMatchObject({ kind: 'creature', definition: { saveProficiencies: { dex: true, con: false }, saves: { con: 0 } } });
    expect(session.state.tokens[second.id]?.monsterId).toBe(source.id);
    expect(source.saveProficiencies).toBeUndefined();
    const rolled = session.handle(ANA.playerId, { kind: 'roll.npc_d20', data: { tokenId: first.id, target: { kind: 'save', ability: 'dex' }, visibility: 'public' } });
    expect(applied(rolled), reason(rolled)).toBe(true);
    expect(session.state.chat.at(-1)).toMatchObject({ kind: 'npc_d20_roll', modifier: 5, parts: [{ label: 'Modificador do atributo', value: 2 }, { label: 'Proficiência', value: 3 }] });
    expect(applied(session.handle(ANA.playerId, { kind: 'roll.npc_d20', data: { tokenId: first.id, target: { kind: 'save', ability: 'con' }, visibility: 'public' } }))).toBe(true);
    expect(session.state.chat.at(-1)).toMatchObject({ kind: 'npc_d20_roll', modifier: 0 });
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });

  it('publishes declared skill training and uses the configured ability on Host rolls', () => {
    const { session, records, source, first, second, intent } = setup();
    const definition = { ...intent.data.definition, cr: 5 as const, skills: { acrobatics: 0 },
      skillProficiencies: { stealth: 2 as const, acrobatics: 1 as const }, skillAbilities: { stealth: 'wis' as const } };
    expect(applied(session.handle(GM.playerId, { ...intent, data: { ...intent.data, definition } }))).toBe(true);
    expect(records()[0]).toMatchObject({ kind: 'creature', definition: { skillProficiencies: { stealth: 2, acrobatics: 1 }, skillAbilities: { stealth: 'wis' } } });
    expect(session.state.tokens[second.id]?.monsterId).toBe(source.id);
    expect(source.skillProficiencies).toBeUndefined();
    for (const [skill, modifier] of [['stealth', 10], ['acrobatics', 0]] as const) {
      const rolled = session.handle(ANA.playerId, { kind: 'roll.npc_d20', data: { tokenId: first.id, target: { kind: 'skill', skill }, visibility: 'public' } });
      expect(applied(rolled), reason(rolled)).toBe(true);
      expect(session.state.chat.at(-1)).toMatchObject({ kind: 'npc_d20_roll', modifier });
    }
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });

  it('validates declared NPC tools and rolls combined training without stacking bonuses', () => {
    const { session, records, first, second, intent } = setup();
    const training = [{ toolId: 'thieves_tools', proficiency: 1 as const, ability: 'wis' as const }];
    const definition = { ...intent.data.definition, cr: 5 as const, skillProficiencies: { stealth: 2 as const }, toolTraining: training };
    expect(applied(session.handle(GM.playerId, { ...intent, data: { ...intent.data, definition: { ...definition, toolTraining: [{ toolId: 'longsword', proficiency: 1 }] } } }))).toBe(false);
    expect(records()).toHaveLength(0);
    expect(applied(session.handle(GM.playerId, { ...intent, data: { ...intent.data, definition } }))).toBe(true);
    expect(records()[0]).toMatchObject({ definition: { toolTraining: training } });
    const roll = (tokenId: string, ability?: 'dex', skill?: 'stealth', disadvantage = false) => session.handle(ANA.playerId, {
      kind: 'roll.npc_d20', data: { tokenId, target: { kind: 'tool', toolId: 'thieves_tools', ...(ability ? { ability } : {}), ...(skill ? { skill } : {}) }, visibility: 'gm', disadvantage },
    });
    expect(applied(roll(first.id))).toBe(true);
    expect(session.state.chat.at(-1)).toMatchObject({ kind: 'npc_d20_roll', label: "Thieves' Tools", modifier: 7, mode: 'normal', visibility: 'gm' });
    expect(applied(roll(first.id, 'dex', 'stealth'))).toBe(true);
    expect(session.state.chat.at(-1)).toMatchObject({ modifier: 8, mode: 'advantage' });
    expect(applied(roll(first.id, 'dex', 'stealth', true))).toBe(true);
    expect(session.state.chat.at(-1)).toMatchObject({ modifier: 8, mode: 'normal' });
    expect(applied(roll(second.id))).toBe(false);
    expect(applied(session.handle(GM.playerId, { kind: 'npc.inventory', data: { tokenId: second.id, expectedRevision: 0, action: { kind: 'add', itemId: 'thieves_tools', quantity: 1 } } }))).toBe(true);
    expect(applied(roll(second.id))).toBe(true);
    expect(session.state.chat.at(-1)).toMatchObject({ modifier: 2, mode: 'normal' });
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });

  it('excludes unidentified NPC tools from the sheet, previews and rolls unless another source grants access', () => {
    const { session, first, intent } = setup();
    const tokenId = first.id;
    const toolId = 'thieves_tools';
    const addTool = (expectedRevision: number) => session.handle(GM.playerId, {
      kind: 'npc.inventory', data: { tokenId, expectedRevision, action: { kind: 'add', itemId: toolId, quantity: 1 } },
    });
    const roll = () => session.handle(ANA.playerId, {
      kind: 'roll.npc_d20', data: { tokenId, target: { kind: 'tool', toolId }, visibility: 'public' },
    });
    const toolEntry = () => npcDefenseView(campaignCompendium(compendium, session.state.content), session.token(tokenId))
      ?.resolved?.block.toolEntries?.find(row => row.id === toolId);
    const preview = () => npcRollPreviews(session, session.token(tokenId))
      .find(row => row.target.kind === 'tool' && row.target.toolId === toolId);

    expect(applied(addTool(0))).toBe(true);
    expect(toolEntry()?.held).toBe(true);
    expect(preview()).toBeDefined();
    const identification = { identified: false, name: 'Estojo lacrado', description: 'Uma caixa fechada.' };
    const conceal = (revision: number) => {
      const copy = session.token(tokenId).npcInventory?.inventory.items.find(row => !row.identification);
      if (!copy) throw new Error('Missing tool');
      return session.handle(GM.playerId, {
        kind: 'inventory.identification', data: {
          holder: { kind: 'npc', id: tokenId, revision }, instanceId: copy.instanceId,
          expectedIdentification: null, identification,
        },
      });
    };
    expect(applied(conceal(1))).toBe(true);
    expect(toolEntry()).toBeUndefined();
    expect(preview()).toBeUndefined();
    expect(roll().result).toMatchObject({ status: 'rejected', code: 'rule_violation' });
    expect(session.state.chat).toHaveLength(0);

    expect(applied(addTool(2))).toBe(true);
    expect(toolEntry()?.held).toBe(true);
    expect(applied(roll())).toBe(true);
    expect(applied(conceal(3))).toBe(true);
    expect(toolEntry()).toBeUndefined();

    const definition = { ...intent.data.definition, toolTraining: [{ toolId, proficiency: 1 as const }] };
    expect(applied(session.handle(GM.playerId, { ...intent, data: { ...intent.data, definition } }))).toBe(true);
    expect(toolEntry()).toMatchObject({ held: false, proficiency: 1 });
    expect(applied(roll())).toBe(true);
  });

  it('uses the published tool-specific bonus for NPC rolls, never for unrelated skills', () => {
    const { session, records, first, intent } = setup();
    const base = compendium.items.find(item => item.kind === 'tool' && item.id === 'thieves_tools');
    if (!base || base.kind !== 'tool') throw new Error('missing tool');
    const item = { ...base, id: 'homebrew_precision_tools', name: 'Ferramentas de precisão', checkBonus: 4 };
    expect(applied(session.handle(GM.playerId, { kind: 'content.create', data: { content: { kind: 'item', definition: item } } }))).toBe(true);
    const draft = records()[0];
    if (!draft) throw new Error('missing draft');
    expect(applied(session.handle(GM.playerId, { kind: 'content.publish', data: { id: draft.id, expectedRevision: draft.revision } }))).toBe(true);
    const definition = { ...intent.data.definition, cr: 5, toolTraining: [{ toolId: item.id, proficiency: 1 as const }] };
    expect(applied(session.handle(GM.playerId, { ...intent, data: { ...intent.data, definition } }))).toBe(true);
    expect(applied(session.handle(ANA.playerId, { kind: 'roll.npc_d20', data: { tokenId: first.id, target: { kind: 'tool', toolId: item.id }, visibility: 'public' } }))).toBe(true);
    expect(session.state.chat.at(-1)).toMatchObject({ kind: 'npc_d20_roll', label: item.name, modifier: 9 });
    expect(applied(session.handle(ANA.playerId, { kind: 'roll.npc_d20', data: { tokenId: first.id, target: { kind: 'ability', ability: 'dex' }, visibility: 'public' } }))).toBe(true);
    expect(session.state.chat.at(-1)).toMatchObject({ kind: 'npc_d20_roll', modifier: 2 });
  });

  it('rejects owners, missing references and combat without committing a variant', () => {
    const { session, records, first, intent } = setup();
    expect(applied(session.handle(ANA.playerId, intent))).toBe(false);
    const bad: Intent = { ...intent, data: { ...intent.data, definition: { ...intent.data.definition, gear: [{ name: 'Missing', itemId: 'homebrew_missing' }] } } };
    expect(applied(session.handle(GM.playerId, bad))).toBe(false);
    expect(records()).toHaveLength(0);
    expect(session.state.tokens[first.id]).toEqual(first);
    expect(applied(session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [first.id] } }))).toBe(true);
    expect(applied(session.handle(GM.playerId, intent))).toBe(false);
    expect(records()).toHaveLength(0);
  });

  it('rejects an outdated published revision before creating another variant', () => {
    const { session, records, first, intent } = setup();
    expect(applied(session.handle(GM.playerId, intent))).toBe(true);
    const record = records()[0];
    if (!record || record.kind !== 'creature') throw new Error('Missing creature');
    const next: Intent = { kind: 'monster.edit_variant', data: {
      tokenId: first.id, expectedMonsterId: record.definition.id, expectedRevision: 1,
      definition: { ...record.definition, ac: 20 },
    } };
    expect(applied(session.handle(GM.playerId, { kind: 'content.update', data: { id: record.id, expectedRevision: 1, content: { kind: 'creature', definition: { ...record.definition, ac: 17 } } } }))).toBe(false);
    expect(applied(session.handle(GM.playerId, next))).toBe(true);
    expect(records()[0]?.revision).toBe(2);
    expect(applied(session.handle(GM.playerId, next))).toBe(false);
    expect(records()).toHaveLength(1);
  });
});
describe('importação atômica de rascunhos', () => {
  const other = { ...mountainDwarf, id: 'homebrew_other_species', name: 'Outra espécie' };
  const entries = [{ kind: 'species', definition: mountainDwarf }, { kind: 'species', definition: other }] as const;
  const batch = IntentSchema.parse({ kind: 'content.import_batch', data: { entries } });

  it('cria duas entradas em uma revisão, não expõe rascunhos e repete sem duplicar', () => {
    const { session, records } = table();
    expect(reason(session.handle(ANA.playerId, batch))).toBeDefined();
    expect(records()).toHaveLength(0);
    const created = session.handle(GM.playerId, batch);
    expect(applied(created)).toBe(true);
    expect(records()).toHaveLength(2);
    expect(records().every(record => record.status === 'draft')).toBe(true);
    expect(session.viewFor(ANA.playerId).content).toEqual({});
    expect(applied(session.handle(GM.playerId, batch))).toBe(true);
    expect(records()).toHaveLength(2);
  });

  it('não cria nenhuma entrada se uma identidade conflita com edição existente', () => {
    const { session, records } = table();
    session.handle(GM.playerId, { kind: 'content.create', data: { content: { kind: 'species', definition: { ...mountainDwarf, speed: 35 } } } });
    expect(reason(session.handle(GM.playerId, batch))).toContain('Conteúdo existente diferente');
    expect(records()).toHaveLength(1);
    expect(records()[0]?.definition).toMatchObject({ speed: 35 });
  });

  it('recusa referências ausentes sem criar as outras entradas', () => {
    const { session, records } = table();
    const orphan = { kind: 'subclass', definition: { id: 'homebrew_orphan_batch', name: 'Órfã', classId: 'homebrew_missing_class', levels: [] } };
    const request = IntentSchema.parse({ kind: 'content.import_batch', data: { entries: [entries[0], orphan] } });
    expect(reason(session.handle(GM.playerId, request))).toContain('Classe inexistente');
    expect(records()).toHaveLength(0);
  });
});

describe('publicação atômica de dependências cíclicas', () => {
  it('valida o catálogo inteiro, rejeita revisão antiga e publica em grupo', () => {
    const { session, records } = table();
    const payloads = [
      { kind: 'class', definition: { id: 'homebrew_cycle_class', name: 'Classe de teste', hitDie: 8, primaryAbilities: ['wis'],
        levels: [{ level: 1, grants: [{ kind: 'effect', effect: { type: 'grant_spell', spellId: 'homebrew_cycle_spell', ability: 'wis', uses: 'at_will' } }] }] } },
      { kind: 'spell', definition: { id: 'homebrew_cycle_spell', name: 'Magia de teste', level: 0, school: 'evocation',
        castingTime: '1 ação', range: 'Self', components: { verbal: true, somatic: false }, duration: 'Instantaneous', concentration: false,
        ritual: false, classes: ['homebrew_cycle_class'], description: 'Teste', resolution: [] } },
    ];
    expect(applied(session.handle(GM.playerId, IntentSchema.parse({ kind: 'content.import_batch', data: { entries: payloads } })))).toBe(true);
    const drafts = records().map(record => ({ id: record.id, expectedRevision: record.revision }));
    const first = drafts[0];
    if (!first) throw new Error('missing draft');
    expect(reason(session.handle(GM.playerId, { kind: 'content.publish', data: first }))).toBeDefined();
    const stale = drafts.map(entry => ({ ...entry, expectedRevision: 99 }));
    expect(reason(session.handle(GM.playerId, { kind: 'content.publish_batch', data: { entries: stale } }))).toBeDefined();
    expect(records().every(record => record.status === 'draft')).toBe(true);
    expect(reason(session.handle(ANA.playerId, { kind: 'content.publish_batch', data: { entries: drafts } }))).toBeDefined();
    expect(applied(session.handle(GM.playerId, { kind: 'content.publish_batch', data: { entries: drafts } }))).toBe(true);
    expect(publishedContent(session.viewFor(ANA.playerId).content)).toHaveLength(2);
  });
});

describe('pacotes de campanha ativos', () => {
  it('keeps an edited imported spell in the campaign across a package update and disable',()=>{
    const old='a'.repeat(64),next='b'.repeat(64);
    const pkg=(revision:string)=>({revision,namespace:'fixture:imported',title:'Imported Book',version:revision.slice(0,1),records:1,bytes:200,shards:[revision]});
    const spell=compendium.spells.find(row=>row.id==='fire_bolt');
    if(!spell)throw new Error('Missing Fire Bolt');
    const original={kind:'spell',definition:{...spell,id:'homebrew_cst_'+'c'.repeat(64),range:'60 feet'}} as const;
    const newer={...original,definition:{...original.definition,range:'120 feet'}};
    const entries=(state:Pick<SessionState,'compendiumPackages'>)=> (state.compendiumPackages??[]).flatMap(row=>row.revision===old?[original]:[newer]);
    const image='d'.repeat(64);
    const {session,records}=table({packageEntries:entries,packageArtwork:state=>state.compendiumPackages?.length?{image}:undefined,compendium:state=>campaignCompendium(compendium,state.content,entries(state))});
    expect(applied(session.handle(GM.playerId,{kind:'content.enable_package',data:{package:pkg(old)}}))).toBe(true);
    expect(applied(session.handle(GM.playerId,{kind:'content.override',data:{expected:original,content:{...original,definition:{...original.definition,range:'75 feet'}}}}))).toBe(true);
    expect(records()[0]).toMatchObject({origin:{kind:'studio',namespace:pkg(old).namespace,title:pkg(old).title,revision:old},definition:{range:'75 feet'},artwork:image});
    expect(applied(session.handle(GM.playerId,{kind:'content.enable_package',data:{package:pkg(next),expectedRevision:old}}))).toBe(true);
    expect(session.deps.compendium?.(session.state).spells.find(row=>row.id===original.definition.id)?.range).toBe('75 feet');
    expect(applied(session.handle(GM.playerId,{kind:'content.disable_package',data:{revision:next}}))).toBe(true);
    expect(session.deps.compendium?.(session.state).spells.find(row=>row.id===original.definition.id)?.range).toBe('75 feet');
    expect(records()[0]?.artwork).toBe(image);
    expect(applied(session.handle(GM.playerId,{kind:'content.clone',data:{kind:'spell',sourceId:original.definition.id,id:'homebrew_imported_copy'}}))).toBe(true);
    expect(records().find(row=>row.status==='draft')).toMatchObject({artwork:image,definition:{id:'homebrew_imported_copy',range:'75 feet'}});
  });
  it('ativa sem homebrew, rejeita jogadores e impede desativar uma regra usada por rascunho', () => {
    const revision = 'a'.repeat(64);
    const pkg = { revision, namespace: 'fixture:module', title: 'Fixture', version: '1', records: 1, bytes: 200, shards: ['b'.repeat(64)] };
    const spell = ContentPayloadSchema.parse({ kind: 'spell', definition: {
      id: 'homebrew_cst_fixture_spell', name: 'Fixture spell', level: 0, school: 'evocation',
      castingTime: '1 action', range: 'Self', components: { verbal: true, somatic: false },
      duration: 'Instantaneous', concentration: false, ritual: false, classes: [], description: 'Test', resolution: [],
    } });
    const entries = (state: Pick<SessionState, 'compendiumPackages'>) => state.compendiumPackages?.some(entry => entry.revision === revision) ? [spell] : [];
    const { session, records } = table({
      packageEntries: entries,
      compendium: state => campaignCompendium(compendium, state.content, entries(state)),
    });
    const enable: Intent = { kind: 'content.enable_package', data: { package: pkg } };
    expect(reason(session.handle(ANA.playerId, enable))).toBeDefined();
    expect(applied(session.handle(GM.playerId, enable))).toBe(true);
    expect(records()).toHaveLength(0);
    expect(session.viewFor(ANA.playerId).compendiumPackages).toEqual([pkg]);
    expect(applied(session.handle(GM.playerId, enable))).toBe(true);
    const payload = ContentPayloadSchema.parse({ kind: 'feat', definition: {
      id: 'homebrew_fixture_grant', name: 'Fixture grant', category: 'origin', grants: [
        { kind: 'effect', effect: { type: 'grant_spell', spellId: spell.definition.id, ability: 'wis', uses: 'at_will' } },
      ],
    } });
    expect(applied(session.handle(GM.playerId, { kind: 'content.create', data: { content: payload } }))).toBe(true);
    const disable: Intent = { kind: 'content.disable_package', data: { revision } };
    expect(reason(session.handle(GM.playerId, disable))).toContain('em uso');
    const draft = records()[0];
    if (!draft) throw new Error('missing draft');
    session.handle(GM.playerId, { kind: 'content.remove', data: { id: draft.id, expectedRevision: draft.revision } });
    expect(applied(session.handle(GM.playerId, disable))).toBe(true);
    expect(session.viewFor(ANA.playerId).compendiumPackages).toEqual([]);
  });
});

describe('troca explícita de revisão do compêndio', () => {
  const oldRevision = 'a'.repeat(64);
  const newRevision = 'b'.repeat(64);
  const alternateRevision = 'c'.repeat(64);
  const makeSpell = (id: string, description = 'Test') => ContentPayloadSchema.parse({ kind: 'spell', definition: {
    id, name: id, level: 0, school: 'evocation', castingTime: '1 action', range: 'Self',
    components: { verbal: true, somatic: false }, duration: 'Instantaneous', concentration: false,
    ritual: false, classes: [], description, resolution: [],
  } });
  const shared = makeSpell('homebrew_cst_shared');
  const altered = makeSpell('homebrew_cst_altered');
  const removed = makeSpell('homebrew_cst_removed');
  const added = makeSpell('homebrew_cst_added');
  const newAltered = makeSpell('homebrew_cst_altered', 'New text');
  const old = [shared, altered, removed];
  const next = [shared, newAltered, added];
  const pkg = (revision: string, records = 3) => ({ revision, namespace: 'fixture:revisions', title: 'Fixture',
    version: revision.slice(0, 1), records, bytes: 200, shards: [revision] });
  function setup() {
    const entries = (state: Pick<SessionState, 'compendiumPackages'>) => (state.compendiumPackages ?? []).flatMap(entry =>
      entry.revision === oldRevision ? old : entry.revision === newRevision ? next : [shared]);
    const fixture = table({ packageEntries: entries, compendium: state => campaignCompendium(compendium, state.content, entries(state)) });
    expect(applied(fixture.session.handle(GM.playerId, { kind: 'content.enable_package', data: { package: pkg(oldRevision) } }))).toBe(true);
    return fixture;
  }
  const update: Intent = { kind: 'content.enable_package', data: { package: pkg(newRevision), expectedRevision: oldRevision } };
  const draftWithSpell = (spellId: string) => ContentPayloadSchema.parse({ kind: 'feat', definition: {
    id: 'homebrew_test_revision_feat', name: 'Dependency', category: 'origin', grants: [
      { kind: 'effect', effect: { type: 'grant_spell', spellId, ability: 'wis', uses: 'at_will' } },
    ],
  } });

  it('conta diferenças e troca atomicamente só com a revisão ativa esperada', () => {
    expect(studioRevisionSummary(old, next)).toEqual({ added: 1, changed: 1, removed: 1, unchanged: 1 });
    const { session, records } = setup();
    expect(reason(session.handle(GM.playerId, { kind: 'content.enable_package', data: { package: pkg(newRevision) } }))).toContain('revisão ativa mudou');
    expect(reason(session.handle(ANA.playerId, update))).toBeDefined();
    expect(applied(session.handle(GM.playerId, { kind: 'content.create', data: { content: draftWithSpell(shared.definition.id) } }))).toBe(true);
    const original = records();
    const outcome = session.handle(GM.playerId, update);
    expect(applied(outcome)).toBe(true);
    expect(outcome.change?.ops).toEqual([{ op: 'add', path: '/compendiumPackages', value: [pkg(newRevision)] }]);
    expect(session.viewFor(ANA.playerId).compendiumPackages).toEqual([pkg(newRevision)]);
    expect(records()).toEqual(original);
    expect(reason(session.handle(GM.playerId, update))).toContain('revisão ativa mudou');
    expect(applied(session.handle(GM.playerId, { kind: 'content.enable_package', data: { package: pkg(oldRevision), expectedRevision: newRevision } }))).toBe(true);
  });

  it.each([altered.definition.id, removed.definition.id])('protege a entrada em uso %s sem alterar o estado', id => {
    const { session } = setup();
    expect(applied(session.handle(GM.playerId, { kind: 'content.create', data: { content: draftWithSpell(id) } }))).toBe(true);
    const original = session.state;
    expect(reason(session.handle(GM.playerId, update))).toContain('em uso');
    expect(session.state).toEqual(original);
    expect(session.viewFor(ANA.playerId).compendiumPackages).toEqual([pkg(oldRevision)]);
  });


  it('protege dependências transitivas da regra usada e blocos de magia montados', () => {
    const { session } = setup();
    const grant = ContentPayloadSchema.parse({ kind: 'feat', definition: {
      id: 'homebrew_cst_dependent_feat', name: 'Dependent feat', category: 'origin', grants: [
        { kind: 'effect', effect: { type: 'grant_spell', spellId: altered.definition.id, ability: 'wis', uses: 'at_will' } },
      ],
    } });
    const draft = ContentPayloadSchema.parse({ kind: 'feat', definition: {
      id: 'homebrew_user_nested_feat', name: 'Nested feat', category: 'origin',
      grants: [{ kind: 'feat', featId: grant.definition.id }],
    } });
    expect(applied(session.handle(GM.playerId, { kind: 'content.create', data: { content: draft } }))).toBe(true);
    expect(studioRevisionProblem(session.state, [...old, grant], [...next, grant])).toContain(grant.definition.id);
    // A referência montada aparece como ID composto em estado vivo, não como o ID da magia.
    const blockId = 'spell_block:' + altered.definition.id + ':-:1:0:10:0';
    const token = makeToken({ monsterId: blockId });
    const state = { ...session.state, tokens: { [token.id]: token } };
    expect(studioRevisionProblem(state, old, next)).toContain(altered.definition.id);
  });

  it('não aceita trocar uma revisão por outra origem ou quando a confirmação expirou', () => {
    const { session } = setup();
    const wrong: Intent = { kind: 'content.enable_package', data: { package: { ...pkg(newRevision), namespace: 'other' }, expectedRevision: oldRevision } };
    expect(reason(session.handle(GM.playerId, wrong))).toContain('revisão ativa mudou');
    expect(applied(session.handle(GM.playerId, { kind: 'content.enable_package', data: { package: pkg(alternateRevision, 1), expectedRevision: oldRevision } }))).toBe(true);
    expect(reason(session.handle(GM.playerId, update))).toContain('revisão ativa mudou');
  });
});

describe('travas de dependência externa do compêndio', () => {
  const targetId = 'homebrew_cst_' + 'a'.repeat(64);
  const provider = { revision: '1'.repeat(64), namespace: 'module:provider', title: 'Provider', version: '1', records: 1, bytes: 200, shards: ['a'.repeat(64)] };
  const upgrade = { ...provider, revision: '2'.repeat(64), version: '2', shards: ['b'.repeat(64)] };
  const consumer = { revision: '3'.repeat(64), namespace: 'module:consumer', title: 'Consumer', version: '1', records: 1, bytes: 200, shards: ['c'.repeat(64)],
    dependencies: [{ namespace: provider.namespace, revision: provider.revision, kind: 'spell' as const, id: targetId }] };
  const spell = ContentPayloadSchema.parse({ kind: 'spell', definition: {
    id: targetId, name: 'Provider spell', level: 0, school: 'evocation', castingTime: '1 action', range: 'Self',
    components: { verbal: true, somatic: false }, duration: 'Instantaneous', concentration: false, ritual: false,
    classes: [], description: 'Test', resolution: [],
  } });
  const grant = ContentPayloadSchema.parse({ kind: 'feat', definition: {
    id: 'homebrew_cst_' + 'b'.repeat(64), name: 'Consumer feat', category: 'origin', grants: [
      { kind: 'effect', effect: { type: 'grant_spell', spellId: targetId, ability: 'wis', uses: 'at_will' } },
    ],
  } });
  const enable = (pkg: typeof provider | typeof consumer): Intent => ({ kind: 'content.enable_package', data: { package: pkg } });
  function setup() {
    const entries = (state: Pick<SessionState, 'compendiumPackages'>) => (state.compendiumPackages ?? []).flatMap(pkg =>
      pkg.namespace === provider.namespace ? [spell] : [grant]);
    return table({ packageEntries: entries, compendium: state => campaignCompendium(compendium, state.content, entries(state)) });
  }

  it('exige a revisão provedora e impede sua troca ou remoção enquanto houver dependente ativo', () => {
    const { session } = setup();
    expect(reason(session.handle(GM.playerId, enable(consumer)))).toContain('dependência externa');
    expect(applied(session.handle(GM.playerId, enable(provider)))).toBe(true);
    expect(reason(session.handle(GM.playerId, enable({ ...consumer, dependencies: [] })))).toContain('sem trava');
    expect(reason(session.handle(GM.playerId, enable({ ...consumer, dependencies: [{ namespace: provider.namespace, revision: provider.revision, kind: 'spell', id: 'homebrew_cst_' + 'd'.repeat(64) }] })))).toContain('não encontrado');
    expect(applied(session.handle(GM.playerId, enable(consumer)))).toBe(true);
    expect(session.viewFor(ANA.playerId).compendiumPackages).toEqual([provider, consumer]);
    const before = session.state;
    expect(reason(session.handle(GM.playerId, { kind: 'content.disable_package', data: { revision: provider.revision } }))).toContain('depende desta revisão');
    expect(reason(session.handle(GM.playerId, { kind: 'content.enable_package', data: { package: upgrade, expectedRevision: provider.revision } }))).toContain('dependência externa');
    expect(session.state).toEqual(before);
    expect(applied(session.handle(GM.playerId, { kind: 'content.disable_package', data: { revision: consumer.revision } }))).toBe(true);
    expect(applied(session.handle(GM.playerId, { kind: 'content.enable_package', data: { package: upgrade, expectedRevision: provider.revision } }))).toBe(true);
    expect(reason(session.handle(GM.playerId, enable(consumer)))).toContain('dependência externa');
  });
});

describe('migração de itens em uso de revisões do compêndio', () => {
  const ring = compendium.items.find(item => item.id === 'ring_of_protection');
  if (!ring || ring.kind !== 'magic_item') throw new Error('Missing ring');
  const ids = ['homebrew_cst_' + 'a'.repeat(64), 'homebrew_cst_' + 'b'.repeat(64)];
  const old = ids.map((id, index) => ContentPayloadSchema.parse({ kind: 'item', definition: { ...ring, id, name: 'Ring ' + String(index) } }));
  const next = ids.map((id, index) => ContentPayloadSchema.parse({ kind: 'item', definition: { ...ring, id, name: 'Ring ' + String(index),
    attunement: undefined, activation: 'equipped' } }));
  const oldRevision = 'a'.repeat(64), newRevision = 'b'.repeat(64);
  const pkg = (revision: string) => ({ revision, namespace: 'module:items', title: 'Items', version: revision.slice(0, 1),
    records: ids.length, bytes: 200, shards: [revision] });
  function setup(replacement = next) {
    const entries = (state: Pick<SessionState, 'compendiumPackages'> | undefined) => (state?.compendiumPackages ?? []).flatMap(pkg =>
      pkg.revision === oldRevision ? old : replacement);
    const resolve = (state: Pick<SessionState, 'compendiumPackages' | 'content'> | undefined) => campaignCompendium(compendium, state?.content, entries(state));
    const { session } = table({ packageEntries: entries, compendium: resolve, item: (id, state) => resolve(state).items.find(item => item.id === id),
      itemProblems: (entry, state) => inventoryEntryProblems(entry, resolve(state)) });
    expect(applied(session.handle(GM.playerId, { kind: 'content.enable_package', data: { package: pkg(oldRevision) } }))).toBe(true);
    expect(applied(session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Ana' } }))).toBe(true);
    const characterId = Object.keys(session.state.characters)[0] ?? '';
    const copies = () => session.state.characters[characterId]?.inventory.items ?? [];
    for (const id of ids) {
      expect(applied(session.handle(ANA.playerId, { kind: 'inventory.add', data: { characterId, itemId: id } }))).toBe(true);
      const instanceId = copies().find(entry => entry.itemId === id)?.instanceId ?? '';
      expect(applied(session.handle(ANA.playerId, { kind: 'inventory.update', data: { characterId, instanceId, equipped: true, attuned: true } }))).toBe(true);
    }
    const preview = () => studioRevisionMigration(session.state, old, replacement, resolve({ ...session.state, compendiumPackages: [pkg(newRevision)] }));
    const upgrade = (migrationDigest?: string): Intent => ({ kind: 'content.enable_package', data: {
      package: pkg(newRevision), expectedRevision: oldRevision, ...(migrationDigest ? { migrationDigest } : {}),
    } });
    return { session, characterId, copies, preview, upgrade };
  }

  it('perde sintonização de dois itens na mesma ficha apenas após confirmar o plano atualizado', () => {
    const { session, characterId, copies, preview, upgrade } = setup();
    const initial = copies().map(entry => ({ ...entry }));
    const plan = preview();
    expect(plan.problem).toBeUndefined();
    expect(plan.ops).toHaveLength(1);
    expect(plan.migration?.items).toHaveLength(2);
    expect(plan.migration?.items.every(item => item.copies === 1 && item.changes.some(change => change.includes('sintonização')))).toBe(true);
    expect(reason(session.handle(GM.playerId, upgrade()))).toContain('confirmada');
    expect(copies()).toEqual(initial);
    const instanceId = initial[0]?.instanceId ?? '';
    expect(applied(session.handle(ANA.playerId, { kind: 'inventory.update', data: { characterId, instanceId, equipped: false } }))).toBe(true);
    const afterPlayerEdit = session.state;
    expect(reason(session.handle(GM.playerId, upgrade(plan.migration?.digest)))).toContain('prévia novamente');
    expect(session.state).toEqual(afterPlayerEdit);
    const fresh = preview();
    expect(fresh.migration?.digest).not.toBe(plan.migration?.digest);
    const outcome = session.handle(GM.playerId, upgrade(fresh.migration?.digest));
    expect(applied(outcome)).toBe(true);
    expect(copies()).toMatchObject(initial.map((entry, index) => ({ instanceId: entry.instanceId, itemId: entry.itemId, quantity: entry.quantity,
      equipped: index !== 0, attuned: false })));
    expect(outcome.change?.ops.map(op => op.path)).toEqual(['/compendiumPackages', '/characters/' + characterId + '/inventory']);
    expect(session.viewFor(ANA.playerId).compendiumPackages).toEqual([pkg(newRevision)]);
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });

  it('recusa substituir o tipo de um item em uso e não altera nenhuma cópia', () => {
    const weapon = compendium.items.find(item => item.id === 'longsword');
    if (!weapon || !ids[0]) throw new Error('Missing item');
    const incompatible = [ContentPayloadSchema.parse({ kind: 'item', definition: { ...weapon, id: ids[0] } }), ...next.slice(1)];
    const { session, preview, upgrade } = setup(incompatible);
    const before = session.state;
    expect(preview().problem).toContain('tipo');
    expect(reason(session.handle(GM.playerId, upgrade('f'.repeat(64))))).toContain('tipo');
    expect(session.state).toEqual(before);
  });
});

describe('migração de criaturas em uso de revisões do compêndio', () => {
  const source = compendium.creatures.find(creature => creature.id === 'goblin_warrior');
  if (!source) throw new Error('Missing goblin');
  const id = 'homebrew_cst_' + 'c'.repeat(64);
  const trait = { id: 'daily_trait', name: 'Daily trait', description: 'Two uses', limit: { per: 'day' as const, count: 2 }, effects: [] };
  const oldCreature = { ...source, id, name: 'Imported creature', size: ['small' as const], traits: [...source.traits, trait] };
  const old = ContentPayloadSchema.parse({ kind: 'creature', definition: oldCreature });
  const nextCreature = { ...oldCreature, name: 'Corrected creature', ac: 19, size: ['small' as const, 'medium' as const], hp: { average: 30, formula: '6d6+9' },
    traits: [...source.traits, { ...trait, limit: { per: 'day' as const, count: 1 } }] };
  const next = ContentPayloadSchema.parse({ kind: 'creature', definition: nextCreature });
  const oldRevision = 'a'.repeat(64), newRevision = 'b'.repeat(64);
  const pkg = (revision: string) => ({ revision, namespace: 'module:creatures', title: 'Creatures', version: revision.slice(0, 1), records: 1, bytes: 200, shards: [revision] });
  function setup(replacement = next) {
    const entries = (state: Pick<SessionState, 'compendiumPackages'> | undefined) => (state?.compendiumPackages ?? []).map(pkg => pkg.revision === oldRevision ? old : replacement);
    const resolve = (state: Pick<SessionState, 'content' | 'compendiumPackages'> | undefined) => campaignCompendium(compendium, state?.content, entries(state));
    const lookup = (key: string, state: Pick<SessionState, 'content' | 'compendiumPackages'> | undefined) => resolve(state).creatures.find(creature => creature.id === key);
    const { session } = table({ compendium: resolve, packageEntries: entries, creature: lookup,
      monsterExists: (key, state) => lookup(key, state) !== undefined, monsterHpMax: (key, state) => lookup(key, state)?.hp.average });
    expect(applied(session.handle(GM.playerId, { kind: 'content.enable_package', data: { package: pkg(oldRevision) } }))).toBe(true);
    expect(applied(session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Arena', width: 20, height: 20 } }))).toBe(true);
    const mapId = Object.keys(session.state.maps)[0] ?? '';
    expect(applied(session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Carl', position: { x: 0, y: 0 }, size: 'small',
      monsterId: id, ownerIds: [ANA.playerId], hpMax: 27 } }))).toBe(true);
    const tokenId = Object.keys(session.state.tokens)[0] ?? '';
    const spend = () => session.handle(ANA.playerId, { kind: 'monster.use', data: { tokenId, featureId: trait.id, change: 'spend' } });
    expect(applied(spend())).toBe(true);
    expect(applied(session.handle(GM.playerId, { kind: 'encounter.create', data: { name: 'Patrol', description: '', mapId, tokenIds: [] } }))).toBe(true);
    const encounter = Object.values(session.state.encounters ?? {})[0];
    if (!encounter) throw new Error('Missing encounter');
    expect(applied(session.handle(GM.playerId, { kind: 'encounter.blueprint.save', data: { encounterId: encounter.id, expectedRevision: encounter.revision,
      blueprint: { variants: [{ name: 'Normal', enemies: [{ monsterId: id, min: 1, positions: [{ x: 0, y: 0 }], equipment: [] }], loot: [] }] } } }))).toBe(true);
    const preview = () => studioRevisionMigration(session.state, [old], [replacement], resolve({ ...session.state, compendiumPackages: [pkg(newRevision)] }));
    const upgrade = (migrationDigest?: string): Intent => ({ kind: 'content.enable_package', data: { package: pkg(newRevision),
      expectedRevision: oldRevision, ...(migrationDigest ? { migrationDigest } : {}) } });
    return { session, tokenId, spend, preview, upgrade };
  }

  it('preserva a instância, a reserva de usos e o modelo de encontro, usando as novas estatísticas', () => {
    const { session, tokenId, spend, preview, upgrade } = setup();
    const initial = preview();
    expect(initial.problem).toBeUndefined();
    expect(initial.migration?.creatures).toMatchObject([{ id, tokens: 1, encounters: 1 }]);
    expect(reason(session.handle(GM.playerId, upgrade()))).toContain('confirmada');
    expect(applied(spend())).toBe(true);
    const snapshot = session.state;
    expect(reason(session.handle(GM.playerId, upgrade(initial.migration?.digest)))).toContain('prévia novamente');
    expect(session.state).toEqual(snapshot);
    const confirmed = preview();
    expect(applied(session.handle(GM.playerId, upgrade(confirmed.migration?.digest)))).toBe(true);
    expect(session.state.tokens[tokenId]).toEqual(snapshot.tokens[tokenId]);
    expect(session.state.tokens[tokenId]).toMatchObject({ hp: { max: 27 }, size: 'small', uses: { spent: { daily_trait: 2 } } });
    expect(session.state.encounters).toEqual(snapshot.encounters);
    expect(session.blockOf(session.state.tokens[tokenId] ?? makeToken())?.ac).toBe(19);
    expect(reason(spend())).toContain('sem usos');
    expect(session.viewFor(ANA.playerId).compendiumPackages).toEqual([pkg(newRevision)]);
  });

  it('recusa tamanho incompatível e mudança da identidade de um uso gasto, sem alterar estado', () => {
    const incompatible = [
      ContentPayloadSchema.parse({ kind: 'creature', definition: { ...nextCreature, size: ['large'] } }),
      ContentPayloadSchema.parse({ kind: 'creature', definition: { ...nextCreature, traits: source.traits } }),
    ];
    for (const replacement of incompatible) {
      const { session, preview, upgrade } = setup(replacement);
      const snapshot = session.state;
      expect(preview().problem).toMatch(/tamanho em uso|recurso gasto/);
      expect(reason(session.handle(GM.playerId, upgrade('f'.repeat(64))))).toMatch(/tamanho em uso|recurso gasto/);
      expect(session.state).toEqual(snapshot);
    }
  });
});

describe('migração de regras de personagem em revisões do compêndio', () => {
  const fighter = compendium.classes.find(entry => entry.id === 'fighter');
  if (!fighter) throw new Error('Missing class');
  const classId = 'homebrew_cst_' + 'd'.repeat(64);
  const spellId = 'homebrew_cst_' + 'e'.repeat(64);
  const speciesId = 'homebrew_cst_' + 'f'.repeat(64);
  const imported = ContentPayloadSchema.parse({ kind: 'class', definition: { ...fighter, id: classId, name: 'Imported fighter' } });
  const updated = ContentPayloadSchema.parse({ kind: 'class', definition: { ...fighter, id: classId, name: 'Imported fighter', hitDie: 12 } });
  const spell = (level: number, description: string) => ContentPayloadSchema.parse({ kind: 'spell', definition: {
    id: spellId, name: 'Imported cantrip', level, school: 'evocation', castingTime: '1 action', range: 'Self',
    components: { verbal: true, somatic: false }, duration: 'Instantaneous', concentration: false, ritual: false,
    classes: [], description, resolution: [],
  } });
  const species = ContentPayloadSchema.parse({ kind: 'species', definition: { ...dwarf, id: speciesId,
    levels: dwarf.levels.map((row, index) => index === 0 ? { ...row, grants: [...row.grants,
      { kind: 'effect', effect: { type: 'grant_spell', spellId, ability: 'wis', uses: 'at_will' } }] } : row),
  } });
  const oldRevision = '1'.repeat(64), newRevision = '2'.repeat(64);
  function setup(old: ContentPayload[], next: ContentPayload[], rule: 'class' | 'species') {
    const pkg = (revision: string) => ({ revision, namespace: 'module:builds', title: 'Builds', version: revision.slice(0, 1), records: old.length, bytes: 200, shards: [revision] });
    const entries = (state: Pick<SessionState, 'compendiumPackages'> | undefined) => (state?.compendiumPackages ?? []).flatMap(pkg => pkg.revision === oldRevision ? old : next);
    const resolve = (state: Pick<SessionState, 'content' | 'compendiumPackages'> | undefined) => campaignCompendium(compendium, state?.content, entries(state));
    const { session } = table({ packageEntries: entries, compendium: resolve,
      characterSheet: (character, state) => characterSheet(character, resolve(state)).sheet ?? undefined });
    expect(applied(session.handle(GM.playerId, { kind: 'content.enable_package', data: { package: pkg(oldRevision) } }))).toBe(true);
    expect(applied(session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Adventurer' } }))).toBe(true);
    const characterId = Object.keys(session.state.characters)[0] ?? '';
    const fixture = CharacterSchema.parse(dwarfFighter.character);
    const steps = CharacterSchema.shape.steps.parse(JSON.parse(JSON.stringify(fixture.steps.slice(0, 3))
      .replaceAll(rule === 'class' ? '"fighter"' : '"dwarf"', JSON.stringify(rule === 'class' ? classId : speciesId))));
    expect(applied(session.handle(ANA.playerId, { kind: 'character.update', data: { characterId, baseScores: fixture.baseScores, steps } }))).toBe(true);
    const record = () => {
      const character = session.state.characters[characterId];
      if (!character) throw new Error('Missing character');
      return character;
    };
    const sheet = () => characterSheet(record(), resolve(session.state)).sheet;
    const preview = () => studioRevisionMigration(session.state, old, next, resolve({ ...session.state, compendiumPackages: [pkg(newRevision)] }), resolve(session.state));
    const upgrade = (migrationDigest?: string): Intent => ({ kind: 'content.enable_package', data: { package: pkg(newRevision),
      expectedRevision: oldRevision, ...(migrationDigest ? { migrationDigest } : {}) } });
    return { session, characterId, record, sheet, preview, upgrade };
  }

  it('recalcula uma classe compatível sem refazer escolhas e rejeita a confirmação obsoleta', () => {
    const { session, characterId, record, sheet, preview, upgrade } = setup([imported], [updated], 'class');
    const before = sheet()?.hpMax.total;
    const plan = preview();
    expect(plan.problem).toBeUndefined();
    expect(plan.migration?.characters).toMatchObject([{ id: characterId, rules: 1 }]);
    expect(reason(session.handle(GM.playerId, upgrade()))).toContain('confirmada');
    expect(applied(session.handle(ANA.playerId, { kind: 'inventory.add', data: { characterId, itemId: 'rope' } }))).toBe(true);
    const edited = record();
    expect(reason(session.handle(GM.playerId, upgrade(plan.migration?.digest)))).toContain('prévia novamente');
    const fresh = preview();
    expect(applied(session.handle(GM.playerId, upgrade(fresh.migration?.digest)))).toBe(true);
    expect(record()).toEqual(edited);
    expect(sheet()?.complete).toBe(true);
    expect(sheet()?.hpMax.total).toBe((before ?? 0) + 2);
  });

  it('atualiza magia concedida por uma espécie sem perder seu vínculo', () => {
    const { session, record, sheet, preview, upgrade } = setup([species, spell(0, 'old')], [species, spell(0, 'new')], 'species');
    expect(sheet()?.spellcasting.castable).toEqual(expect.arrayContaining([expect.objectContaining({ spellId, level: 0 })]));
    const snapshot = record();
    const plan = preview();
    expect(plan.problem).toBeUndefined();
    expect(plan.migration?.characters[0]?.rules).toBe(2);
    expect(applied(session.handle(GM.playerId, upgrade(plan.migration?.digest)))).toBe(true);
    expect(record()).toEqual(snapshot);
    expect(sheet()?.spellcasting.castable).toEqual(expect.arrayContaining([expect.objectContaining({ spellId, level: 0 })]));
  });

  it('recusa a mudança de círculo de uma magia conhecida e conserva a ficha', () => {
    const { session, preview, upgrade } = setup([species, spell(0, 'old')], [species, spell(1, 'new')], 'species');
    const snapshot = session.state;
    expect(preview().problem).toMatch(/círculo|validação|escolhas/);
    expect(reason(session.handle(GM.playerId, upgrade('a'.repeat(64))))).toMatch(/círculo|validação|escolhas/);
    expect(session.state).toEqual(snapshot);
  });
});


describe('native equipment advancement', () => {
  it('awards only attained and selected packages, validates references, preserves the claim and locks alternatives', () => {
    const { session, records } = table();
    const soldier = compendium.backgrounds.find(row => row.id === 'soldier');
    if (!soldier) throw new Error('Soldier missing');
    const choice = { kind: 'choice' as const, id: 'equipment_package', count: 1, options: { pick: 'option' as const, options: [
      { id: 'tools', name: 'Ferramentas', grants: [{ kind: 'equipment' as const, id: 'tools_pack', name: 'Kit', items: [{ itemId: 'rope', quantity: 2 }], currency: { gp: 5 } }], levels: [] },
      { id: 'cash', name: 'Moedas', grants: [{ kind: 'equipment' as const, id: 'cash_pack', name: 'Moedas', items: [], currency: { gp: 25 } }], levels: [] },
    ] } };
    const definition = BackgroundSchema.parse({ ...soldier, id: 'homebrew_equipment_soldier', name: 'Soldado equipado', levels: [
      ...soldier.levels.map(row => row.level === 1 ? { ...row, grants: [...row.grants, choice] } : row),
      { level: 6, grants: [{ kind: 'equipment', id: 'future_pack', name: 'Futuro', items: [{ itemId: 'torch', quantity: 1 }] }] },
    ] });
    expect(contentReferenceProblem(compendium, { kind: 'background', definition })).toBeUndefined();
    const invalid = BackgroundSchema.parse({ ...definition, levels: [{ level: 1, grants: [{ kind: 'equipment', id: 'bad', name: 'Erro', items: [{ itemId: 'nonexistent_equipment', quantity: 1 }] }] }] });
    expect(contentReferenceProblem(compendium, { kind: 'background', definition: invalid })).toContain('nonexistent_equipment');
    expect(applied(session.handle(GM.playerId, { kind: 'content.create', data: { content: { kind: 'background', definition } } }))).toBe(true);
    const draft = records()[0];
    if (!draft) throw new Error('Missing draft');
    expect(applied(session.handle(GM.playerId, { kind: 'content.publish', data: { id: draft.id, expectedRevision: draft.revision } }))).toBe(true);
    expect(applied(session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Thorin' } }))).toBe(true);
    const characterId = Object.keys(session.state.characters)[0] ?? '';
    const fixture = CharacterSchema.parse(dwarfFighter.character);
    const build = (pick: string) => fixture.steps.map(step => step.kind === 'background' ? {
      ...step, backgroundId: definition.id, selections: [...step.selections.map(selection => ({ ...selection, source: { ...selection.source, id: definition.id } })), { source: { kind: 'background' as const, id: definition.id }, choiceId: 'equipment_package', picks: [pick] }],
    } : step);
    const update = (pick: string) => session.handle(ANA.playerId, { kind: 'character.update', data: { characterId, baseScores: fixture.baseScores, steps: build(pick) } });
    expect(applied(update('tools'))).toBe(true);
    const record = () => { const row = session.state.characters[characterId]; if (!row) throw new Error('Missing character'); return row; };
    const sheet = () => session.deps.characterSheet(record());
    expect(sheet()?.complete).toBe(true);
    const offers = sheet()?.equipmentGrants ?? [];
    expect(offers.map(offer => offer.grant.id)).toEqual(['tools_pack']);
    const offer = offers[0];
    if (!offer) throw new Error('Missing equipment offer');
    expect(record().inventory.items).toEqual([]);
    const claim = { kind: 'character.equipment_claim' as const, data: { characterId, key: offer.key, expected: offer.grant, choices: offer.choices } };
    expect(applied(session.handle(ANA.playerId, claim))).toBe(false);
    expect(applied(session.handle(GM.playerId, { ...claim, data: { ...claim.data, expected: { ...offer.grant, name: 'Alterado' } } }))).toBe(false);
    expect(applied(session.handle(GM.playerId, claim))).toBe(true);
    expect(record().inventory.items).toMatchObject([{ itemId: 'rope', quantity: 2, equipped: false, attuned: false }]);
    expect(record().inventory.currency.gp).toBe(5);
    expect(record().equipmentClaims).toHaveLength(1);
    expect(applied(session.handle(GM.playerId, claim))).toBe(false);
    expect(applied(update('cash'))).toBe(true);
    const alternative = sheet()?.equipmentGrants?.[0];
    if (!alternative) throw new Error('Missing alternative');
    expect(alternative.grant.id).toBe('cash_pack');
    expect(reason(session.handle(GM.playerId, { kind: 'character.equipment_claim', data: { characterId, key: alternative.key, expected: alternative.grant, choices: alternative.choices } }))).toContain('alternativa incompatível');
    expect(record().inventory.currency.gp).toBe(5);
    expect(applied(update('tools'))).toBe(true);
    expect(applied(session.handle(GM.playerId, claim))).toBe(false);
    expect(applied(session.handle(ANA.playerId, { kind: 'character.update', data: { characterId, steps: [...build('tools'), { kind: 'class_level', classId: 'fighter', selections: [] }] } }))).toBe(true);
    expect(sheet()?.equipmentGrants?.map(row => row.grant.id)).toEqual(['tools_pack', 'future_pack']);
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });
});
