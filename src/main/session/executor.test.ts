import { sessionAssets } from '../assets/session-assets';
import { randomUUID } from 'node:crypto';
import { saveOf } from './attacks';
import { npcRollPreviews } from './npc-rolls';
import { tokenEquipmentRollEffects } from './token-block';
import { abilityModifier, creatureD20, loadSrdCompendium, seededRng } from 'rules-engine';
import { describe, expect, it, vi } from 'vitest';
import { itemDrafts, publishedItems, applyPatch, DraftItemDefinitionSchema, type Intent, IntentSchema, MAX_COINS, MAX_COMBATANTS, ChatEntrySchema, SessionStateSchema } from '../../shared/protocol';
import { CharacterSchema } from 'rules-engine/schemas';
import { characterSheet } from '../character-sheet';
import { campaignCompendium } from '../campaign-compendium';
import { inventoryEntryProblems } from 'rules-engine';
import { HostSession, type IntentOutcome, type SessionDeps } from './executor';
import dwarfFighter from '../../../packages/rules-engine/tests/fixtures/dwarf-fighter-5.json';
import gnomeRanger from '../../../packages/rules-engine/tests/fixtures/gnome-ranger-6.json';
import elfWizard from '../../../packages/rules-engine/tests/fixtures/elf-wizard-7.json';
import goliathWarlock from '../../../packages/rules-engine/tests/fixtures/goliath-warlock-5.json';
import orcBarbarian from '../../../packages/rules-engine/tests/fixtures/orc-barbarian-5.json';
import dragonbornPaladin from '../../../packages/rules-engine/tests/fixtures/dragonborn-paladin-6.json';
import type { SessionCharacter } from '../../shared/protocol';
import { cryptoRng } from './rng';
import { redactEntry } from './visibility';

const compendium = loadSrdCompendium();
const CAMPAIGN = { id: randomUUID(), name: 'A Mina Perdida' };
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };
const BRUNO = { playerId: randomUUID(), displayName: 'Bruno' };
const KNOWN_IMAGE = 'a'.repeat(64);
const UNKNOWN_IMAGE = 'b'.repeat(64);

it('rolls only current description markers for the owner, with no resource spend', () => {
  const spell = compendium.spells.find(entry => entry.id === 'fire_bolt');
  if (!spell) throw new Error('Missing fixture spell');
  const marker = '[[/gr 1d6+2]]{Resultado reservado}';
  let description = 'Descrição. ' + marker;
  const roll = vi.fn(() => 3);
  const session = setup({ rng: { roll }, spell: id => id === spell.id ? { ...spell, description } : undefined });
  session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Elara' } });
  const characterId = Object.keys(session.state.characters)[0];
  if (!characterId) throw new Error('Missing fixture character');
  const fixture = CharacterSchema.parse(elfWizard.character);
  session.handle(ANA.playerId, { kind: 'character.update', data: { characterId, baseScores: fixture.baseScores, steps: fixture.steps } });
  const intent = { kind: 'dice.inline_roll', data: { characterId, source: { kind: 'spell', spellId: spell.id }, marker } } as const;
  const before = session.state.characters[characterId];
  expect(rejection(session.handle(BRUNO.playerId, intent))).toBe('not_allowed');
  expect(roll).not.toHaveBeenCalled();
  expect(applied(session.handle(ANA.playerId, intent))).toBe(true);
  expect(roll).toHaveBeenCalledExactlyOnceWith(6);
  expect(session.state.characters[characterId]).toEqual(before);
  const entry = session.state.chat.at(-1);
  if (!entry) throw new Error('Missing roll');
  expect(entry).toMatchObject({ kind: 'roll', formula: '1d6+2', visibility: 'gm', total: 5, label: 'Resultado reservado', rolls: [{ sides: 6, value: 3 }] });
  expect(redactEntry(entry, { playerId: BRUNO.playerId, role: 'player' }, {})).toMatchObject({ kind: 'hidden_roll' });
  description = 'Descrição revisada: [[/r 1d8]]';
  expect(rejection(session.handle(ANA.playerId, intent))).toBe('rule_violation');
  expect(roll).toHaveBeenCalledTimes(1);
  expect(session.state.chat).toHaveLength(1);
});

it('resolves an inline feature roll from the actual feature and its source', () => {
  const marker = '[[/r 1d4]]{Dado da característica}';
  const session = setup({ characterSheet: character => {
    const sheet = characterSheet(character, compendium).sheet;
    return sheet ? { ...sheet, features: sheet.features.map(entry => ({
      ...entry, feature: { ...entry.feature, description: marker },
    })) } : undefined;
  } });
  session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Elara' } });
  const characterId = Object.keys(session.state.characters)[0];
  if (!characterId) throw new Error('Missing fixture character');
  const fixture = CharacterSchema.parse(elfWizard.character);
  session.handle(ANA.playerId, { kind: 'character.update', data: { characterId, baseScores: fixture.baseScores, steps: fixture.steps } });
  const { sheet } = session.sheetOf(ANA.playerId, 'player', characterId);
  const first = sheet.features.find(entry => sheet.features.filter(candidate => candidate.feature.id === entry.feature.id
    && candidate.source.id === entry.source.id && candidate.source.kind === entry.source.kind).length === 1);
  if (!first) throw new Error('Missing fixture feature');
  const source = { kind: 'feature', featureId: first.feature.id, sourceKind: first.source.kind, sourceId: first.source.id } as const;
  expect(applied(session.handle(ANA.playerId, { kind: 'dice.inline_roll', data: { characterId, source, marker } }))).toBe(true);
  expect(session.state.chat.at(-1)).toMatchObject({ kind: 'roll', formula: '1d4', visibility: 'public', label: 'Dado da característica' });
});

it('rolls inventory description dice without using the item and invalidates a removed copy', () => {
  const character = CharacterSchema.parse(elfWizard.character);
  const item = compendium.items.find(entry => entry.id === 'rope');
  if (!item) throw new Error('Missing fixture item');
  const marker = '[[/r 1d6+1]]{Ensaio da corda}';
  let description = marker;
  const roll = vi.fn(() => 4);
  const session = setup({ rng: { roll }, item: id => id === item.id ? { ...item, description } : undefined });
  expect(applied(session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Elara' } }))).toBe(true);
  const characterId = Object.keys(session.state.characters)[0];
  if (!characterId) throw new Error('Missing fixture character');
  expect(applied(session.handle(ANA.playerId, { kind: 'character.update', data: {
    characterId, baseScores: character.baseScores, steps: character.steps,
  } }))).toBe(true);
  expect(applied(session.handle(ANA.playerId, { kind: 'inventory.add', data: { characterId, itemId: item.id, quantity: 2 } }))).toBe(true);
  const entry = session.state.characters[characterId]?.inventory.items.find(row => row.itemId === item.id);
  if (!entry) throw new Error('Missing inventory copy');
  const source = { kind: 'inventory', instanceId: entry.instanceId, itemId: item.id } as const;
  const data = { characterId, source, marker };
  expect(rejection(session.handle(BRUNO.playerId, { kind: 'dice.inline_roll', data }))).toBe('not_allowed');
  expect(rejection(session.handle(ANA.playerId, { kind: 'dice.inline_roll', data: {
    ...data, source: { ...source, itemId: 'longsword' },
  } }))).toBe('rule_violation');
  expect(roll).not.toHaveBeenCalled();
  expect(applied(session.handle(ANA.playerId, { kind: 'dice.inline_roll', data }))).toBe(true);
  expect(roll).toHaveBeenCalledExactlyOnceWith(6);
  expect(session.state.chat.at(-1)).toMatchObject({ kind: 'roll', formula: '1d6+1', total: 5, label: 'Ensaio da corda' });
  expect(session.state.characters[characterId]?.inventory.items.find(row => row.instanceId === entry.instanceId)).toEqual(entry);
  description = 'Descrição revista';
  expect(rejection(session.handle(ANA.playerId, { kind: 'dice.inline_roll', data }))).toBe('rule_violation');
  description = marker;
  expect(applied(session.handle(ANA.playerId, { kind: 'inventory.remove', data: { characterId, instanceId: entry.instanceId } }))).toBe(true);
  expect(rejection(session.handle(ANA.playerId, { kind: 'dice.inline_roll', data }))).toBe('rule_violation');
  expect(roll).toHaveBeenCalledTimes(1);
});

function setup(overrides: Partial<SessionDeps> = {}): HostSession {
  const session = new HostSession(CAMPAIGN, GM, {
    rng: seededRng(42),
    now: () => 1763769600000,
    newId: randomUUID,
    monsterExists: (id) => id === 'goblin',
    pruneSteps: (steps) => steps,
    itemProblems: (entry) => (entry.itemId === 'rope' || entry.itemId === 'ring_of_protection' ? [] : ['Item desconhecido']),
    characterSheet: (c, _state, requestedToolCheck) => characterSheet(c, compendium, requestedToolCheck).sheet ?? undefined,
    monsterHpMax: (id) => (id === 'goblin' ? 7 : undefined),
    creature: (id) => compendium.creatures.find((c) => c.id === id),
    item: () => undefined,
    spell: (id) => compendium.spells.find((s) => s.id === id),
    assetExists: (sha) => sha === KNOWN_IMAGE,
    ...overrides,
  });
  session.connect(ANA);
  session.connect(BRUNO);
  return session;
}

const applied = (o: IntentOutcome): boolean => o.result.status === 'applied';
const rejection = (o: IntentOutcome): string | undefined => (o.result.status === 'rejected' ? o.result.code : undefined);

/** Mapa 10×10 com um token da Ana na origem. */
function withMap(session: HostSession): { mapId: string; tokenId: string } {
  session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Caverna', width: 10, height: 10 } });
  const mapId = Object.keys(session.state.maps)[0] ?? '';
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Ana', position: { x: 0, y: 0 }, size: 'medium', ownerIds: [ANA.playerId] } });
  const tokenId = Object.keys(session.state.tokens)[0] ?? '';
  return { mapId, tokenId };
}

describe('campaign sheets', () => {
  it('transfers a PC, updates both linked tokens and keeps readers out of edits', () => {
    const session = setup();
    const { mapId } = withMap(session);
    session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Lia' } });
    const id = Object.keys(session.state.characters)[0] ?? '';
    for (const x of [100, 200]) session.handle(GM.playerId, { kind: 'token.create', data: {
      name: 'Lia', characterId: id, mapId, position: { x, y: 0 }, size: 'medium', ownerIds: [ANA.playerId],
    } });
    const access = (ownerId: string, editorIds: string[], readerIds: string[]): Intent => ({
      kind: 'sheet.access', data: { type: 'character', id, ownerId, editorIds, readerIds, folder: 'Grupo' },
    });
    const rename: Intent = { kind: 'character.update', data: { characterId: id, name: 'Lua' } };
    const both = access(GM.playerId, [ANA.playerId, BRUNO.playerId], []);
    expect(rejection(session.handle(ANA.playerId, both))).toBe('not_allowed');
    expect(rejection(session.handle(GM.playerId, access(GM.playerId, [randomUUID()], [])))).toBe('rule_violation');
    expect(applied(session.handle(GM.playerId, both))).toBe(true);
    expect(applied(session.handle(BRUNO.playerId, rename))).toBe(true);
    expect(rejection(session.handle(ANA.playerId, { kind: 'character.remove', data: { characterId: id } }))).toBe('not_allowed');
    const before = session.viewFor(ANA.playerId);
    const change = session.handle(GM.playerId, access(BRUNO.playerId, [], [ANA.playerId])).change;
    if (!change) throw new Error('Transfer failed');
    expect(applyPatch(before, session.patchFor(change, ANA.playerId).ops)).toEqual(session.viewFor(ANA.playerId));
    expect(session.viewFor(ANA.playerId).characters[id]?.biography).toEqual({});
    expect(rejection(session.handle(ANA.playerId, rename))).toBe('not_allowed');
    const linked = Object.values(session.state.tokens).filter(t => t.characterId === id);
    expect(linked.map(t => t.ownerIds)).toEqual([[BRUNO.playerId], [BRUNO.playerId]]);
    for (const token of linked) {
      expect(rejection(session.handle(ANA.playerId, { kind: 'token.move', data: { tokenId: token.id, to: { x: 400, y: 0 } } }))).toBe('not_allowed');
    }
    session.handle(GM.playerId, access(BRUNO.playerId, [], []));
    expect(session.viewFor(ANA.playerId).characters[id]?.biography).toBeUndefined();
    expect(session.viewFor(ANA.playerId).characters[id]?.folder).toBeUndefined();
  });

  it('keeps NPCs distinct, including when stored and placed again', () => {
    const session = setup();
    const { mapId } = withMap(session);
    for (const x of [100, 200]) session.handle(GM.playerId, { kind: 'token.create', data: {
      name: 'Goblin', monsterId: 'goblin', mapId, position: { x, y: 0 }, size: 'small',
    } });
    const [a, b] = Object.values(session.state.tokens).filter(t => t.monsterId === 'goblin');
    if (!a || !b) throw new Error('Missing NPC');
    const id = a.id;
    const prior = session.viewFor(BRUNO.playerId);
    const change = session.handle(GM.playerId, { kind: 'sheet.access', data: {
      type: 'npc', id, ownerId: ANA.playerId, readerIds: [BRUNO.playerId], editorIds: [], folder: 'Vila', npcName: 'Juca',
    } }).change;
    if (!change) throw new Error('No access change');
    const after = applyPatch(prior, session.patchFor(change, BRUNO.playerId).ops);
    expect(after).toEqual(session.viewFor(BRUNO.playerId));
    expect(after.tokens[id]?.hp?.max).toBe(7);
    expect(after.tokens[b.id]?.hp).toBeNull();
    const move: Intent = { kind: 'token.move', data: { tokenId: id, to: { x: 400, y: 0 } } };
    expect(rejection(session.handle(BRUNO.playerId, move))).toBe('not_allowed');
    expect(applied(session.handle(ANA.playerId, move))).toBe(true);
    expect(applied(session.handle(GM.playerId, { kind: 'token.remove', data: { tokenId: id } }))).toBe(true);
    expect(session.viewFor(ANA.playerId).storedNpcs?.[id]?.name).toBe('Juca');
    expect(session.viewFor(BRUNO.playerId).storedNpcs?.[id]?.name).toBe('Juca');
    expect(session.viewFor(randomUUID()).storedNpcs).toEqual({});
    expect(session.state.storedNpcs?.[id]?.name).toBe('Juca');
    const note: Intent = { kind: 'npc.journal.create', data: { tokenId: id, entry: { title: 'Aliado', content: 'Salvou a vila', visibility: 'private' } } };
    expect(rejection(session.handle(BRUNO.playerId, note))).toBe('not_allowed');
    const priorNotes = session.viewFor(BRUNO.playerId);
    const changed = session.handle(ANA.playerId, note).change;
    if (!changed) throw new Error('Missing NPC note');
    expect(applyPatch(priorNotes, session.patchFor(changed, BRUNO.playerId).ops)).toEqual(session.viewFor(BRUNO.playerId));
    expect(session.state.tokens[id]).toBeUndefined();
    expect(applied(session.handle(ANA.playerId, move))).toBe(false);
    expect(applied(session.handle(GM.playerId, { kind: 'sheet.place', data: { id, mapId, position: { x: 500, y: 0 } } }))).toBe(true);
    expect(session.state.tokens[id]?.npcJournal?.[0]?.title).toBe('Aliado');
    expect(session.state.tokens[id]).toMatchObject({ name: 'Juca', folder: 'Vila', readerIds: [BRUNO.playerId], ownerIds: [ANA.playerId] });
    expect(session.state.tokens[b.id]).toEqual(b);
  });

  it('shares an independent spell snapshot and removes it on revocation', () => {
    const session = setup();
    const copy: Intent = { kind: 'sheet.copy', data: { kind: 'spell', sourceId: 'fireball' } };
    expect(rejection(session.handle(ANA.playerId, copy))).toBe('not_allowed');
    expect(applied(session.handle(GM.playerId, copy))).toBe(true);
    const id = Object.keys(session.state.campaignSheets ?? {})[0] ?? '';
    const access = (readerIds: string[]): Intent => ({ kind: 'sheet.access', data: {
      type: 'document', id, ownerId: GM.playerId, editorIds: [ANA.playerId], readerIds, folder: null,
    } });
    expect(session.viewFor(BRUNO.playerId).campaignSheets).toEqual({});
    session.handle(GM.playerId, access([BRUNO.playerId]));
    const update: Intent = { kind: 'sheet.update', data: { id, revision: 1, name: 'Estrela', notes: 'Torre' } };
    expect(rejection(session.handle(BRUNO.playerId, update))).toBe('not_allowed');
    expect(applied(session.handle(ANA.playerId, update))).toBe(true);
    expect(rejection(session.handle(ANA.playerId, update))).toBe('rule_violation');
    const before = session.viewFor(BRUNO.playerId);
    expect(before.campaignSheets?.[id]).toMatchObject({ name: 'Estrela', source: { definition: { name: 'Fireball' } } });
    const change = session.handle(GM.playerId, access([])).change;
    if (!change) throw new Error('No revocation');
    expect(applyPatch(before, session.patchFor(change, BRUNO.playerId).ops).campaignSheets).toEqual({});
  });
});

describe('HostSession: connections', () => {
  it('starts with the GM connected and registers players', () => {
    const session = setup();
    expect(session.roleOf(GM.playerId)).toBe('gm');
    expect(session.roleOf(ANA.playerId)).toBe('player');
    expect(session.rev).toBe(2);
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });

  it('marks players as disconnected and back, keeping their role', () => {
    const session = setup();
    const change = session.disconnect(ANA.playerId);
    expect(change?.ops).toEqual([{ op: 'replace', path: `/players/${ANA.playerId}/connected`, value: false }]);
    expect(session.disconnect(ANA.playerId)).toBeUndefined();
    session.connect({ ...ANA, displayName: 'Ana Clara' });
    expect(session.state.players[ANA.playerId]).toEqual({ displayName: 'Ana Clara', role: 'player', connected: true });
  });

  it('rejects intents from unknown or disconnected players', () => {
    const session = setup();
    expect(rejection(session.handle(randomUUID(), { kind: 'chat.message', data: { text: 'oi' } }))).toBe('not_allowed');
    session.disconnect(ANA.playerId);
    expect(rejection(session.handle(ANA.playerId, { kind: 'chat.message', data: { text: 'oi' } }))).toBe('not_allowed');
  });
});

describe('HostSession: manual sheet checks', () => {
  it('validates ownership before prepare, then resolves the original options exactly once', () => {
    const values = [4, 17];
    const roll = vi.fn(() => values.shift() ?? 1);
    const session = setup({ rng: { roll } });
    session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Thorin' } });
    const characterId = Object.keys(session.state.characters)[0] ?? '';
    const { baseScores, steps } = CharacterSchema.parse(dwarfFighter.character);
    session.handle(ANA.playerId, { kind: 'character.update', data: { characterId, baseScores, steps } });
    const requestId = randomUUID();
    const prepare = { kind: 'roll.manual_prepare', data: {
      requestId, characterId, target: { kind: 'ability', ability: 'dex' }, advantage: true, visibility: 'gm',
    } } as const;
    const flick = { position: { x: .2, y: .5 }, direction: { x: .8, y: .2 } };
    const finalize = { kind: 'roll.manual_throw', data: { requestId, flick } } as const;
    expect(IntentSchema.safeParse({ ...finalize, data: { requestId, flick, face: 20 } }).success).toBe(false);
    expect(IntentSchema.safeParse({ ...prepare, data: { ...prepare.data, target: { kind: 'death_save' } } }).success).toBe(false);
    expect(rejection(session.handle(BRUNO.playerId, prepare))).toBe('not_allowed');
    const rev = session.rev;
    const before = session.state;
    expect(session.handle(ANA.playerId, prepare)).toEqual({ result: { status: 'applied', rev } });
    expect(applied(session.handle(ANA.playerId, prepare))).toBe(true);
    expect(session.state).toEqual(before);
    expect(roll).not.toHaveBeenCalled();
    expect(rejection(session.handle(BRUNO.playerId, finalize))).toBe('rule_violation');
    const result = session.handle(ANA.playerId, finalize);
    expect(applied(result)).toBe(true);
    expect(session.state.chat.at(-1)).toMatchObject({ kind: 'd20_roll', visibility: 'gm', mode: 'advantage', dice: [4, 17], natural: 17, sheetLaunch: flick });
    expect(session.viewFor(BRUNO.playerId).chat.at(-1)).toMatchObject({ kind: 'hidden_roll' });
    if (!result.change) throw new Error('No public state delta from the completed roll');
    expect(JSON.stringify(session.patchFor(result.change, BRUNO.playerId).ops)).not.toContain('sheetLaunch');
    expect(rejection(session.handle(ANA.playerId, finalize))).toBe('rule_violation');
    expect(rejection(session.handle(ANA.playerId, prepare))).toBe('rule_violation');
    expect(roll).toHaveBeenCalledTimes(2);
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });

  it('cancels an expired, dismissed or disconnected preparation without rolling', () => {
    let now = 1;
    const roll = vi.fn(() => 7);
    const session = setup({ now: () => now, rng: { roll } });
    session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Thorin' } });
    const characterId = Object.keys(session.state.characters)[0] ?? '';
    const { baseScores, steps } = CharacterSchema.parse(dwarfFighter.character);
    session.handle(ANA.playerId, { kind: 'character.update', data: { characterId, baseScores, steps } });
    for (const reason of ['cancel', 'disconnect', 'expire']) {
      const requestId = randomUUID();
      expect(applied(session.handle(ANA.playerId, { kind: 'roll.manual_prepare', data: {
        requestId, characterId, target: { kind: 'skill', skill: 'acrobatics' }, visibility: 'public',
      } }))).toBe(true);
      if (reason === 'cancel') session.handle(ANA.playerId, { kind: 'roll.manual_cancel', data: { requestId } });
      if (reason === 'disconnect') { session.disconnect(ANA.playerId); session.connect(ANA); }
      if (reason === 'expire') now += 60_001;
      expect(rejection(session.handle(ANA.playerId, { kind: 'roll.manual_throw', data: { requestId } }))).toBe('rule_violation');
    }
    expect(roll).not.toHaveBeenCalled();
    expect(session.state.chat).toEqual([]);
  });
});

describe('HostSession: revisions', () => {
  it('advances rev by one per applied intent, and never on rejection', () => {
    const session = setup();
    const before = session.rev;
    const out = session.handle(ANA.playerId, { kind: 'chat.message', data: { text: 'oi' } });
    expect(out.result).toEqual({ status: 'applied', rev: before + 1 });
    expect(out.change).toMatchObject({ rev: before + 1, baseRev: before });
    expect(rejection(session.handle(ANA.playerId, { kind: 'map.create', data: { name: 'X', width: 1, height: 1 } }))).toBe('not_allowed');
    expect(session.rev).toBe(before + 1);
  });

  it('produces patches that rebuild the same state from a snapshot', () => {
    const session = setup();
    let mirror = session.state;
    const intents: Intent[] = [
      { kind: 'chat.message', data: { text: 'oi' } },
      { kind: 'map.create', data: { name: 'Caverna', width: 10, height: 10 } },
      { kind: 'dice.roll', data: { formula: '2d6+3', visibility: 'public' } },
    ];
    for (const intent of intents) {
      const { change } = session.handle(GM.playerId, intent);
      if (change) mirror = applyPatch(mirror, change.ops);
    }
    expect(mirror).toEqual(session.state);
  });

  it('answers session.resync without changing the state', () => {
    const session = setup();
    const out = session.handle(ANA.playerId, { kind: 'session.resync', data: {} });
    expect(out).toEqual({ result: { status: 'applied', rev: session.rev }, resync: true });
  });

  it('turns unexpected errors into internal_error without changing the state', () => {
    const log = vi.fn<(message: string) => void>();
    const session = setup({
      newId: () => {
        throw new Error('boom');
      },
      log,
    });
    const rev = session.rev;
    expect(rejection(session.handle(ANA.playerId, { kind: 'chat.message', data: { text: 'oi' } }))).toBe('internal_error');
    expect(session.rev).toBe(rev);
    expect(session.state.chat).toEqual([]);
    // O registro diz a ação e o motivo, sem o conteúdo dela.
    expect(log).toHaveBeenCalledOnce();
    expect(log.mock.calls[0]?.[0]).toMatch(/^ação chat\.message: Error: boom\n\s+at /);
    expect(log.mock.calls[0]?.[0]).not.toContain('oi\n');
  });
});

describe('HostSession: chat and dice', () => {
  it('appends messages with the author and time', () => {
    const session = setup();
    session.handle(ANA.playerId, { kind: 'chat.message', data: { text: 'Olá!' } });
    expect(session.state.chat).toMatchObject([{ kind: 'message', authorId: ANA.playerId, at: 1763769600000, text: 'Olá!' }]);
  });

  it('rolls with the Host RNG and records each die', () => {
    const fixed = { roll: (sides: number) => sides };
    const session = setup({ rng: fixed });
    session.handle(ANA.playerId, { kind: 'dice.roll', data: { formula: '2d6+1d4-1', label: 'Dano', visibility: 'public' } });
    expect(session.state.chat).toMatchObject([
      {
        kind: 'roll',
        formula: '2d6+1d4-1',
        label: 'Dano',
        rolls: [
          { sides: 6, value: 6 },
          { sides: 6, value: 6 },
          { sides: 4, value: 4 },
        ],
        total: 15,
        diceTerms: [
          { count: 2, sides: 6, total: 12, results: [{ face: 6, status: 'kept' }, { face: 6, status: 'kept' }] },
          { count: 1, sides: 4, total: 4, results: [{ face: 4, status: 'kept' }] },
        ],
      },
    ]);
  });

  it('lets only the GM manage terms and rolls custom scores separately from physical faces', () => {
    const rng = { roll: vi.fn((sides: number) => sides === 4 ? 2 : 5) };
    const session = setup({ rng });
    const data = { denomination: 'w', label: 'Runas', values: [0, -3, -3, 7] };
    const save = { kind: 'dice.term_save', data } as const;
    expect(rejection(session.handle(ANA.playerId, save))).toBe('not_allowed');
    const change = session.handle(GM.playerId, save).change;
    if (!change) throw new Error('esperava um patch');
    expect(session.patchFor(change, ANA.playerId).ops).toContainEqual({ op: 'add', path: '/customDiceTerms', value: [data] });
    expect(session.viewFor(ANA.playerId).customDiceTerms).toEqual([data]);

    expect(session.handle(ANA.playerId, { kind: 'dice.roll', data: { formula: '1d6-1dw+2', visibility: 'public' } }).result.status).toBe('applied');
    const entry = session.viewFor(ANA.playerId).chat.at(-1);
    expect(entry).toMatchObject({ kind: 'roll', total: 10, rolls: [
      { sides: 6, value: 5 }, { sides: 4, value: 2, custom: { denomination: 'w', score: -3, values: [0, -3, -3, 7] } },
    ] });
    expect(rng.roll.mock.calls).toEqual([[6], [4]]);

    const secret = session.handle(GM.playerId, { kind: 'dice.roll', data: { formula: '1dw', visibility: 'gm' } }).change;
    if (!secret) throw new Error('esperava um patch');
    expect(session.patchFor(secret, ANA.playerId).ops[0]).toMatchObject({ value: { kind: 'hidden_roll' } });
    expect(session.viewFor(ANA.playerId).chat.at(-1)).not.toHaveProperty('rolls');

    expect(session.handle(GM.playerId, { kind: 'dice.term_remove', data: { denomination: 'w' } }).result.status).toBe('applied');
    expect(session.viewFor(ANA.playerId).customDiceTerms).toEqual([]);
    expect(session.viewFor(ANA.playerId).chat.at(0)).toEqual(entry);
    const calls = rng.roll.mock.calls.length;
    expect(session.handle(ANA.playerId, { kind: 'dice.roll', data: { formula: '1d6+1dw', visibility: 'public' } }).result.status).toBe('rejected');
    expect(rng.roll).toHaveBeenCalledTimes(calls);
  });

  it('hides GM rolls from players at the same log position', () => {
    const session = setup();
    session.handle(GM.playerId, { kind: 'chat.message', data: { text: 'Rolando…' } });
    const { change } = session.handle(GM.playerId, { kind: 'dice.roll', data: { formula: '1d20', visibility: 'gm' } });
    if (!change) throw new Error('esperava um patch');

    const gmEntry = session.state.chat[1];
    expect(gmEntry).toMatchObject({ kind: 'roll', visibility: 'gm' });
    const hidden = { kind: 'hidden_roll', id: gmEntry?.id, at: gmEntry?.at, authorId: GM.playerId };
    expect(session.viewFor(ANA.playerId).chat[1]).toEqual(hidden);
    expect(session.viewFor(GM.playerId).chat[1]).toEqual(gmEntry);

    const forAna = session.patchFor(change, ANA.playerId);
    expect(forAna.rev).toBe(change.rev);
    expect(forAna.ops).toEqual([{ op: 'add', path: '/chat/-', value: hidden }]);
    expect(session.patchFor(change, GM.playerId).ops).toEqual(change.ops);
  });

  it('works with the crypto RNG', () => {
    const session = setup({ rng: cryptoRng });
    for (let i = 0; i < 50; i++) session.handle(ANA.playerId, { kind: 'dice.roll', data: { formula: '1d20', visibility: 'public' } });
    for (const entry of session.state.chat) {
      if (entry.kind !== 'roll') throw new Error('esperava rolagem');
      expect(entry.total).toBeGreaterThanOrEqual(1);
      expect(entry.total).toBeLessThanOrEqual(20);
    }
  });
});

describe('HostSession: maps', () => {
  it('activates the first map created, and only the GM creates or switches maps', () => {
    const session = setup();
    session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Caverna', width: 30, height: 20 } });
    const first = session.state.activeMapId;
    expect(first).not.toBeNull();
    session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Cidade', width: 40, height: 40 } });
    expect(session.state.activeMapId).toBe(first);

    const second = Object.values(session.state.maps).find((m) => m.name === 'Cidade')?.id ?? '';
    expect(rejection(session.handle(ANA.playerId, { kind: 'map.activate', data: { mapId: second } }))).toBe('not_allowed');
    expect(applied(session.handle(GM.playerId, { kind: 'map.activate', data: { mapId: second } }))).toBe(true);
    expect(session.state.activeMapId).toBe(second);
    expect(rejection(session.handle(GM.playerId, { kind: 'map.activate', data: { mapId: randomUUID() } }))).toBe('rule_violation');
    expect(applied(session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Com fundo', width: 5, height: 5, background: KNOWN_IMAGE } }))).toBe(true);
    expect(applied(session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Com grid px', width: 30, height: 20, background: KNOWN_IMAGE, cellPx: 70 } }))).toBe(true);
    expect(Object.values(session.state.maps).find((m) => m.name === 'Com grid px')?.cellPx).toBe(70);
    expect(rejection(session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Sem fundo', width: 5, height: 5, background: UNKNOWN_IMAGE } }))).toBe('rule_violation');
    expect(rejection(session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Px sem fundo', width: 5, height: 5, cellPx: 70 } }))).toBe('rule_violation');

    // Mapas 3D (`scene3d`) e `map.update` (exclusivo do mestre).
    expect(applied(session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Masmorra 3D', width: 32, height: 32, scene3d: KNOWN_IMAGE } }))).toBe(true);
    const map3d = Object.values(session.state.maps).find((m) => m.name === 'Masmorra 3D');
    expect(map3d?.scene3d).toBe(KNOWN_IMAGE);
    expect(rejection(session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Misto', width: 10, height: 10, background: KNOWN_IMAGE, scene3d: KNOWN_IMAGE } }))).toBe('rule_violation');
    expect(rejection(session.handle(GM.playerId, { kind: 'map.create', data: { name: '3D ausente', width: 10, height: 10, scene3d: UNKNOWN_IMAGE } }))).toBe('rule_violation');

    if (!map3d) throw new Error('esperava mapa 3D');
    expect(rejection(session.handle(ANA.playerId, { kind: 'map.update', data: { mapId: map3d.id, name: 'Hack' } }))).toBe('not_allowed');
    expect(applied(session.handle(GM.playerId, { kind: 'map.update', data: { mapId: map3d.id, name: 'Masmorra 3D v2', width: 48, height: 48, scene3d: KNOWN_IMAGE } }))).toBe(true);
    expect(session.state.maps[map3d.id]).toMatchObject({ name: 'Masmorra 3D v2', width: 48, height: 48, scene3d: KNOWN_IMAGE });

    // Recalibração pós-criação de mapa 2D: background, cellPx e deslocamento X/Y preservando tokens e paredes.
    const map2d = Object.values(session.state.maps).find((m) => m.name === 'Com grid px');
    if (!map2d) throw new Error('esperava mapa 2D com grid px');
    expect(applied(session.handle(GM.playerId, {
      kind: 'wall.add',
      data: { mapId: map2d.id, walls: [{ x1: 2, y1: 2, x2: 6, y2: 2, kind: 'one_way' }] },
    }))).toBe(true);
    expect(applied(session.handle(GM.playerId, {
      kind: 'map.update',
      data: { mapId: map2d.id, width: 32, height: 22, background: KNOWN_IMAGE, cellPx: 64, gridOffsetX: -12, gridOffsetY: 8 },
    }))).toBe(true);
    expect(session.state.maps[map2d.id]).toMatchObject({
      width: 32,
      height: 22,
      background: KNOWN_IMAGE,
      cellPx: 64,
      gridOffsetX: -12,
      gridOffsetY: 8,
    });
    expect(session.state.maps[map2d.id]?.walls).toHaveLength(1);

    // Zerar offsets remove as chaves opcionais; mapa 3D rejeita imagem 2D; offsets exigem cellPx.
    expect(applied(session.handle(GM.playerId, {
      kind: 'map.update',
      data: { mapId: map2d.id, gridOffsetX: 0, gridOffsetY: 0 },
    }))).toBe(true);
    expect(session.state.maps[map2d.id]?.gridOffsetX).toBeUndefined();
    expect(session.state.maps[map2d.id]?.gridOffsetY).toBeUndefined();
    expect(rejection(session.handle(GM.playerId, {
      kind: 'map.update',
      data: { mapId: map3d.id, background: KNOWN_IMAGE, cellPx: 70 },
    }))).toBe('rule_violation');
    expect(rejection(session.handle(GM.playerId, {
      kind: 'map.update',
      data: { mapId: map2d.id, cellPx: null, gridOffsetX: 10 },
    }))).toBe('rule_violation');
  });
});

describe('HostSession: tokens', () => {
  it('creates tokens on existing maps, inside them, with known monsters and owners', () => {
    const session = setup();
    const { mapId, tokenId } = withMap(session);
    expect(session.state.tokens[tokenId]).toMatchObject({ mapId, name: 'Ana', size: 'medium', monsterId: null, image: null, ownerIds: [ANA.playerId] });

    const create = (data: Partial<Extract<Intent, { kind: 'token.create' }>['data']>): IntentOutcome =>
      session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Goblin 1', position: { x: 0, y: 0 }, size: 'small', ...data } });
    expect(applied(create({ monsterId: 'goblin' }))).toBe(true);
    expect(rejection(create({ monsterId: 'tarrasque_rosa' }))).toBe('rule_violation');
    expect(rejection(create({ mapId: randomUUID() }))).toBe('rule_violation');
    expect(rejection(create({ position: { x: 1000, y: 0 } }))).toBe('rule_violation');
    // O token inteiro precisa caber no mapa 10×10 (1000 unidades): Small ocupa 100, Large 200, Tiny 50.
    expect(applied(create({ position: { x: 900, y: 900 } }))).toBe(true);
    expect(rejection(create({ position: { x: 901, y: 0 } }))).toBe('rule_violation');
    expect(applied(create({ position: { x: 800, y: 800 }, size: 'large' }))).toBe(true);
    expect(rejection(create({ position: { x: 801, y: 0 }, size: 'large' }))).toBe('rule_violation');
    expect(applied(create({ position: { x: 950, y: 950 }, size: 'tiny' }))).toBe(true);
    expect(rejection(create({ ownerIds: [randomUUID()] }))).toBe('rule_violation');
    expect(applied(create({ image: KNOWN_IMAGE }))).toBe(true);
    expect(rejection(create({ image: UNKNOWN_IMAGE }))).toBe('rule_violation');
    expect(rejection(session.handle(ANA.playerId, { kind: 'token.create', data: { mapId, name: 'X', position: { x: 0, y: 0 }, size: 'tiny' } }))).toBe('not_allowed');
  });

  it('lets the GM move any token and players only their own', () => {
    const session = setup();
    const { tokenId } = withMap(session);
    const move = (playerId: string, x: number): IntentOutcome => session.handle(playerId, { kind: 'token.move', data: { tokenId, to: { x, y: 100 } } });

    const out = move(ANA.playerId, 300);
    expect(out.change?.ops).toEqual([{ op: 'replace', path: `/tokens/${tokenId}/position`, value: { x: 300, y: 100 } }]);
    expect(rejection(move(BRUNO.playerId, 400))).toBe('not_allowed');
    expect(applied(move(GM.playerId, 500))).toBe(true);
    expect(rejection(move(GM.playerId, 1000))).toBe('rule_violation');
    expect(session.state.tokens[tokenId]?.position).toEqual({ x: 500, y: 100 });
  });

  it('checks each route segment as a walk and commits a valid detour in one revision', () => {
    const session = setup();
    const { mapId, tokenId } = withMap(session);
    const from = { x: 0, y: 0 };
    const to = { x: 400, y: 0 };
    const route = (waypoints: typeof from[], actor = ANA.playerId) =>
      session.handle(actor, { kind: 'token.route', data: { mapId, tokenId, from, waypoints } });
    expect(applied(session.handle(GM.playerId, { kind: 'wall.add', data: {
      mapId, walls: [{ x1: 3, y1: 0, x2: 3, y2: 2, kind: 'door', open: false }],
    } }))).toBe(true);
    const before = session.state;
    const rev = session.rev;
    expect(rejection(route([{ x: 100, y: 0 }], BRUNO.playerId))).toBe('not_allowed');
    expect(rejection(route([{ x: 100, y: 0 }, { x: 100, y: 1000 }, from]))).toBe('rule_violation');
    for (const actor of [ANA.playerId, GM.playerId]) {
      const blocked = route([{ x: 200, y: 0 }, to, { x: 400, y: 300 }], actor);
      expect(blocked.result).toMatchObject({ status: 'rejected', message: 'Movimento bloqueado por parede ou porta fechada' });
      expect(blocked.change).toBeUndefined();
    }
    expect(session.state).toBe(before);
    expect(session.rev).toBe(rev);
    const detour = route([{ x: 0, y: 300 }, { x: 400, y: 300 }, to]);
    expect(detour.result).toEqual({ status: 'applied', rev: rev + 1 });
    expect(session.state.tokens[tokenId]?.position).toEqual(to);
    expect(rejection(route([{ x: 400, y: 200 }]))).toBe('rule_violation'); // origem desatualizada
    expect(session.rev).toBe(rev + 1);
  });

  it('lets only the GM remove tokens', () => {
    const session = setup();
    const { tokenId } = withMap(session);
    expect(rejection(session.handle(ANA.playerId, { kind: 'token.remove', data: { tokenId } }))).toBe('not_allowed');
    expect(applied(session.handle(GM.playerId, { kind: 'token.remove', data: { tokenId } }))).toBe(true);
    expect(session.state.tokens).toEqual({});
    expect(rejection(session.handle(GM.playerId, { kind: 'token.remove', data: { tokenId } }))).toBe('rule_violation');
  });
});

describe('HostSession: secret rolls by players', () => {
  it('shows the roll to its author and the GM, and hides it from the other players', () => {
    const session = setup();
    const { change } = session.handle(ANA.playerId, { kind: 'dice.roll', data: { formula: '1d20', visibility: 'gm' } });
    if (!change) throw new Error('esperava um patch');
    expect(session.viewFor(ANA.playerId).chat[0]).toMatchObject({ kind: 'roll' });
    expect(session.viewFor(GM.playerId).chat[0]).toMatchObject({ kind: 'roll' });
    expect(session.viewFor(BRUNO.playerId).chat[0]).toMatchObject({ kind: 'hidden_roll' });
    expect(session.patchFor(change, ANA.playerId).ops[0]).toMatchObject({ value: { kind: 'roll' } });
    expect(session.patchFor(change, BRUNO.playerId).ops[0]).toMatchObject({ value: { kind: 'hidden_roll' } });
  });
});

describe('HostSession: characters', () => {
  const STANDARD = { method: 'standard_array' as const, scores: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 } };

  /** Cria um personagem para quem pede e devolve o id. */
  function create(session: HostSession, playerId: string, name = 'Thorin', ownerId?: string): string {
    const before = new Set(Object.keys(session.state.characters));
    const outcome = session.handle(playerId, { kind: 'character.create', data: { name, ...(ownerId !== undefined ? { ownerId } : {}) } });
    expect(applied(outcome)).toBe(true);
    return Object.keys(session.state.characters).find((id) => !before.has(id)) ?? '';
  }

  it('creates an empty draft owned by whoever asked', () => {
    const session = setup();
    const id = create(session, ANA.playerId);
    expect(session.state.characters[id]).toEqual({ id, ownerId: ANA.playerId, name: 'Thorin', baseScores: null, rolledScores: null, steps: [], inventory: { currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }, items: [] }, hp: { damage: 0, temp: 0 }, adjustments: [], conditions: { active: [], exhaustion: 0 }, deathSaves: { successes: 0, failures: 0, stable: false, dead: false }, concentration: null, hitDiceSpent: {}, spellSlotsSpent: { byLevel: {}, pact: 0 }, resourcesSpent: {}, inspiration: null, marks: {}, heroicInspiration: false, form: null, portrait: null, crafting: [], biography: {}, journal: [] });
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });

  it('lets only the GM create a character for someone else', () => {
    const session = setup();
    expect(rejection(session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Intruso', ownerId: BRUNO.playerId } }))).toBe('not_allowed');
    const id = create(session, GM.playerId, 'Lia', ANA.playerId);
    expect(session.state.characters[id]?.ownerId).toBe(ANA.playerId);
    expect(rejection(session.handle(GM.playerId, { kind: 'character.create', data: { name: 'Fantasma', ownerId: randomUUID() } }))).toBe('rule_violation');
  });

  it('lets the owner and the GM edit, but not other players', () => {
    const session = setup();
    const id = create(session, ANA.playerId);
    const steps: Intent = { kind: 'character.update', data: { characterId: id, steps: [{ kind: 'class_level', classId: 'fighter', selections: [] }] } };
    expect(applied(session.handle(ANA.playerId, steps))).toBe(true);
    expect(applied(session.handle(GM.playerId, { kind: 'character.update', data: { characterId: id, name: 'Thorin II', baseScores: STANDARD } }))).toBe(true);
    expect(rejection(session.handle(BRUNO.playerId, { kind: 'character.update', data: { characterId: id, name: 'Roubado' } }))).toBe('not_allowed');
    expect(session.state.characters[id]).toMatchObject({ name: 'Thorin II', baseScores: STANDARD, steps: [{ kind: 'class_level', classId: 'fighter' }] });
  });

  it('updates character portrait, validates asset existence, and syncs linked tokens', () => {
    const portraitA = 'a'.repeat(64);
    const portraitB = 'b'.repeat(64);
    const missing = 'f'.repeat(64);
    const knownAssets = new Set([portraitA, portraitB]);
    const session = setup({ assetExists: (sha) => knownAssets.has(sha) });
    session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Taverna', width: 10, height: 10 } });
    const mapId = session.state.activeMapId ?? '';
    const charId = create(session, ANA.playerId);

    // Asset desconhecido é recusado; outro jogador não pode alterar.
    expect(rejection(session.handle(ANA.playerId, { kind: 'character.update', data: { characterId: charId, portrait: missing } }))).toBe('rule_violation');
    expect(rejection(session.handle(BRUNO.playerId, { kind: 'character.update', data: { characterId: charId, portrait: portraitA } }))).toBe('not_allowed');

    // Dono define o retrato antes de colocar o token: o token criado herda o retrato.
    expect(applied(session.handle(ANA.playerId, { kind: 'character.update', data: { characterId: charId, portrait: portraitA } }))).toBe(true);
    expect(session.state.characters[charId]?.portrait).toBe(portraitA);
    expect(applied(session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Thorin', position: { x: 0, y: 0 }, size: 'medium', ownerIds: [ANA.playerId], characterId: charId } }))).toBe(true);
    const tokenId = Object.keys(session.state.tokens)[0] ?? '';
    expect(session.state.tokens[tokenId]?.image).toBe(portraitA);

    // Trocar o retrato atualiza o token já colocado; remover (null) limpa ambos.
    expect(applied(session.handle(GM.playerId, { kind: 'character.update', data: { characterId: charId, portrait: portraitB } }))).toBe(true);
    expect(session.state.characters[charId]?.portrait).toBe(portraitB);
    expect(session.state.tokens[tokenId]?.image).toBe(portraitB);

    expect(applied(session.handle(ANA.playerId, { kind: 'character.update', data: { characterId: charId, portrait: null } }))).toBe(true);
    expect(session.state.characters[charId]?.portrait).toBeNull();
    expect(session.state.tokens[tokenId]?.image).toBeNull();
  });

  it('keeps manual ability scores for the GM', () => {
    const session = setup();
    const id = create(session, ANA.playerId);
    const manual = { method: 'manual' as const, scores: { str: 20, dex: 20, con: 20, int: 20, wis: 20, cha: 20 } };
    expect(rejection(session.handle(ANA.playerId, { kind: 'character.update', data: { characterId: id, baseScores: manual } }))).toBe('not_allowed');
    expect(applied(session.handle(GM.playerId, { kind: 'character.update', data: { characterId: id, baseScores: manual } }))).toBe(true);
  });

  it('rolls ability scores on the Host, once for the owner, and posts them to the chat', () => {
    const session = setup();
    const id = create(session, ANA.playerId);
    expect(applied(session.handle(ANA.playerId, { kind: 'character.roll_scores', data: { characterId: id } }))).toBe(true);
    const rolled = session.state.characters[id]?.rolledScores ?? [];
    expect(rolled).toHaveLength(6);
    const entry = session.state.chat.at(-1);
    expect(entry).toMatchObject({ kind: 'ability_roll', authorId: ANA.playerId, characterId: id, characterName: 'Thorin' });
    expect(entry?.kind === 'ability_roll' && entry.sets.map((s) => s.total)).toEqual(rolled);
    expect(rejection(session.handle(ANA.playerId, { kind: 'character.roll_scores', data: { characterId: id } }))).toBe('not_allowed');
    expect(rejection(session.handle(BRUNO.playerId, { kind: 'character.roll_scores', data: { characterId: id } }))).toBe('not_allowed');
  });

  it('accepts rolled scores only with the values the Host rolled', () => {
    // Dados 6, 5, 4, 3 em sequência: todo conjunto dá 15 (descarta o 3).
    const values = [6, 5, 4, 3];
    let i = 0;
    const session = setup({ rng: { roll: () => values[i++ % values.length] ?? 1 } });
    const id = create(session, ANA.playerId);
    const rolled = (str: number) => ({ method: 'rolled' as const, scores: { str, dex: 15, con: 15, int: 15, wis: 15, cha: 15 } });
    expect(rejection(session.handle(ANA.playerId, { kind: 'character.update', data: { characterId: id, baseScores: rolled(15) } }))).toBe('rule_violation');
    session.handle(ANA.playerId, { kind: 'character.roll_scores', data: { characterId: id } });
    expect(session.state.characters[id]?.rolledScores).toEqual([15, 15, 15, 15, 15, 15]);
    expect(rejection(session.handle(ANA.playerId, { kind: 'character.update', data: { characterId: id, baseScores: rolled(18) } }))).toBe('rule_violation');
    expect(applied(session.handle(ANA.playerId, { kind: 'character.update', data: { characterId: id, baseScores: rolled(15) } }))).toBe(true);
  });

  it('clears a rolled assignment when the GM rerolls', () => {
    const session = setup();
    const id = create(session, ANA.playerId);
    session.handle(ANA.playerId, { kind: 'character.roll_scores', data: { characterId: id } });
    const rolled = session.state.characters[id]?.rolledScores ?? [];
    const [str = 3, dex = 3, con = 3, int = 3, wis = 3, cha = 3] = rolled;
    session.handle(ANA.playerId, { kind: 'character.update', data: { characterId: id, baseScores: { method: 'rolled', scores: { str, dex, con, int, wis, cha } } } });
    expect(applied(session.handle(GM.playerId, { kind: 'character.roll_scores', data: { characterId: id } }))).toBe(true);
    expect(session.state.characters[id]?.baseScores).toBeNull();
  });

  it('prunes loose selections from the steps it receives', () => {
    // Stub: o motor diria que nenhuma seleção é usada.
    const session = setup({ pruneSteps: (steps) => steps.map((s) => ({ ...s, selections: [] })) });
    const id = create(session, ANA.playerId);
    const loose = { source: { kind: 'class' as const, id: 'fighter' }, choiceId: 'skills', picks: ['athletics', 'perception'] };
    session.handle(ANA.playerId, { kind: 'character.update', data: { characterId: id, steps: [{ kind: 'class_level', classId: 'fighter', selections: [loose] }] } });
    expect(session.state.characters[id]?.steps).toEqual([{ kind: 'class_level', classId: 'fighter', selections: [] }]);
  });

  it('removes a character for the owner or the GM', () => {
    const session = setup();
    const id = create(session, ANA.playerId);
    expect(rejection(session.handle(BRUNO.playerId, { kind: 'character.remove', data: { characterId: id } }))).toBe('not_allowed');
    expect(applied(session.handle(ANA.playerId, { kind: 'character.remove', data: { characterId: id } }))).toBe(true);
    expect(session.state.characters).toEqual({});
    expect(rejection(session.handle(GM.playerId, { kind: 'character.remove', data: { characterId: id } }))).toBe('rule_violation');
  });

  it('restores saved characters', () => {
    const first = setup();
    const id = create(first, ANA.playerId);
    const restored = new HostSession(CAMPAIGN, GM, { rng: cryptoRng, now: Date.now, newId: randomUUID, monsterExists: () => false, assetExists: () => false, pruneSteps: (s) => s, itemProblems: () => [], characterSheet: () => undefined, monsterHpMax: () => undefined, creature: () => undefined, item: () => undefined, spell: () => undefined }, first.state);
    expect(restored.state.characters[id]?.name).toBe('Thorin');
  });
});

describe('HostSession: inventory', () => {
  function withCharacter(overrides: Partial<SessionDeps> = {}): { session: HostSession; id: string } {
    const session = setup(overrides);
    session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Thorin' } });
    return { session, id: Object.keys(session.state.characters)[0] ?? '' };
  }
  const items = (session: HostSession, id: string) => session.state.characters[id]?.inventory.items ?? [];

  it('adds items the engine accepts, stacking equal unequipped entries', () => {
    const { session, id } = withCharacter();
    expect(applied(session.handle(ANA.playerId, { kind: 'inventory.add', data: { characterId: id, itemId: 'rope' } }))).toBe(true);
    expect(applied(session.handle(GM.playerId, { kind: 'inventory.add', data: { characterId: id, itemId: 'rope', quantity: 2 } }))).toBe(true);
    expect(items(session, id)).toHaveLength(1);
    expect(items(session, id)[0]).toMatchObject({ itemId: 'rope', quantity: 3, equipped: false, attuned: false });
    expect(rejection(session.handle(ANA.playerId, { kind: 'inventory.add', data: { characterId: id, itemId: 'vorpal' } }))).toBe('rule_violation');
    expect(rejection(session.handle(BRUNO.playerId, { kind: 'inventory.add', data: { characterId: id, itemId: 'rope' } }))).toBe('not_allowed');
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });

  it('allows only the GM to change per-instance identification and preserves separate stacks', () => {
    const { session, id } = withCharacter();
    const concealed = { identified: false, name: 'Anel estranho', description: 'Uma inscrição antiga.' };
    expect(rejection(session.handle(ANA.playerId, { kind: 'inventory.add', data: { characterId: id, itemId: 'rope', identification: concealed } }))).toBe('not_allowed');
    expect(applied(session.handle(GM.playerId, { kind: 'inventory.add', data: { characterId: id, itemId: 'rope', identification: concealed } }))).toBe(true);
    expect(applied(session.handle(ANA.playerId, { kind: 'inventory.add', data: { characterId: id, itemId: 'rope' } }))).toBe(true);
    expect(items(session, id)).toHaveLength(2);
    const instanceId = items(session, id)[0]?.instanceId ?? '';
    const reveal = { characterId: id, instanceId, identification: { ...concealed, identified: true }, expectedIdentification: concealed };
    expect(rejection(session.handle(ANA.playerId, { kind: 'inventory.update', data: reveal }))).toBe('not_allowed');
    expect(applied(session.handle(GM.playerId, { kind: 'inventory.update', data: reveal }))).toBe(true);
    expect(items(session, id)[0]).toMatchObject({ instanceId, itemId: 'rope', identification: reveal.identification });
    expect(rejection(session.handle(GM.playerId, { kind: 'inventory.update', data: reveal }))).toBe('rule_violation');
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });

  it('only lets the GM set and clear training on a physical weapon or armor instance', () => {
    const { session, id } = withCharacter({ item: itemId => compendium.items.find(item => item.id === itemId), itemProblems: entry => inventoryEntryProblems(entry, compendium) });
    const add = (itemId: string) => session.handle(ANA.playerId, { kind: 'inventory.add', data: { characterId: id, itemId } });
    expect(applied(add('longsword'))).toBe(true);
    const instanceId = items(session, id)[0]?.instanceId ?? '';
    const update = { characterId: id, instanceId, trainingOverride: false, expectedTrainingOverride: null };
    expect(rejection(session.handle(ANA.playerId, { kind: 'inventory.update', data: update }))).toBe('not_allowed');
    expect(applied(session.handle(GM.playerId, { kind: 'inventory.update', data: update }))).toBe(true);
    expect(items(session, id)[0]?.trainingOverride).toBe(false);
    expect(rejection(session.handle(GM.playerId, { kind: 'inventory.update', data: update }))).toBe('rule_violation');
    expect(applied(add('longsword'))).toBe(true);
    expect(items(session, id)).toHaveLength(2);
    expect(items(session, id)[1]?.trainingOverride).toBeUndefined();
    expect(applied(session.handle(GM.playerId, { kind: 'inventory.update', data: { ...update, trainingOverride: null, expectedTrainingOverride: false } }))).toBe(true);
    expect(items(session, id)[0]?.trainingOverride).toBeUndefined();
    expect(applied(add('rope'))).toBe(true);
    expect(rejection(session.handle(GM.playerId, { kind: 'inventory.update', data: { ...update, instanceId: items(session, id)[2]?.instanceId ?? '' } }))).toBe('rule_violation');
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });

  it('equips and attunes, and does not stack onto an attuned entry', () => {
    const { session, id } = withCharacter();
    session.handle(ANA.playerId, { kind: 'inventory.add', data: { characterId: id, itemId: 'ring_of_protection' } });
    const instanceId = items(session, id)[0]?.instanceId ?? '';
    expect(applied(session.handle(ANA.playerId, { kind: 'inventory.update', data: { characterId: id, instanceId, attuned: true, equipped: true } }))).toBe(true);
    expect(items(session, id)[0]).toMatchObject({ attuned: true, equipped: true });
    session.handle(ANA.playerId, { kind: 'inventory.add', data: { characterId: id, itemId: 'ring_of_protection' } });
    expect(items(session, id)).toHaveLength(2);
    expect(rejection(session.handle(ANA.playerId, { kind: 'inventory.update', data: { characterId: id, instanceId: 'nao-existe', equipped: true } }))).toBe('rule_violation');
  });

  it('removes some units or the whole entry', () => {
    const { session, id } = withCharacter();
    session.handle(ANA.playerId, { kind: 'inventory.add', data: { characterId: id, itemId: 'rope', quantity: 5 } });
    const instanceId = items(session, id)[0]?.instanceId ?? '';
    session.handle(ANA.playerId, { kind: 'inventory.remove', data: { characterId: id, instanceId, quantity: 2 } });
    expect(items(session, id)[0]?.quantity).toBe(3);
    session.handle(ANA.playerId, { kind: 'inventory.remove', data: { characterId: id, instanceId } });
    expect(items(session, id)).toEqual([]);
  });

  it('sets the coins', () => {
    const { session, id } = withCharacter();
    const currency = { cp: 3, sp: 0, ep: 0, gp: 15, pp: 1 };
    expect(applied(session.handle(ANA.playerId, { kind: 'inventory.currency', data: { characterId: id, currency } }))).toBe(true);
    expect(session.state.characters[id]?.inventory.currency).toEqual(currency);
  });

  it('links tokens to characters and unlinks them when the character is removed', () => {
    const { session, id } = withCharacter();
    session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Caverna', width: 10, height: 10 } });
    const mapId = Object.keys(session.state.maps)[0] ?? '';
    const token = { mapId, name: 'Thorin', position: { x: 0, y: 0 }, size: 'medium' as const, ownerIds: [ANA.playerId] };
    expect(rejection(session.handle(GM.playerId, { kind: 'token.create', data: { ...token, characterId: randomUUID() } }))).toBe('rule_violation');
    expect(applied(session.handle(GM.playerId, { kind: 'token.create', data: { ...token, characterId: id } }))).toBe(true);
    const tokenId = Object.keys(session.state.tokens)[0] ?? '';
    expect(session.state.tokens[tokenId]?.characterId).toBe(id);
    session.handle(ANA.playerId, { kind: 'character.remove', data: { characterId: id } });
    expect(session.state.tokens[tokenId]?.characterId).toBeNull();
  });
});

describe('HostSession: GM adjustments', () => {
  it('lets only the GM add and remove adjustments', () => {
    const session = setup();
    session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Thorin' } });
    const id = Object.keys(session.state.characters)[0] ?? '';
    const blessing: Intent = { kind: 'adjustment.add', data: { characterId: id, name: 'Bênção', effects: [{ type: 'flat_bonus', target: 'ac', value: 1 }] } };
    expect(rejection(session.handle(ANA.playerId, blessing))).toBe('not_allowed');
    expect(applied(session.handle(GM.playerId, blessing))).toBe(true);
    const adjustment = session.state.characters[id]?.adjustments[0];
    expect(adjustment).toMatchObject({ name: 'Bênção', effects: [{ type: 'flat_bonus', target: 'ac', value: 1 }] });
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
    const remove: Intent = { kind: 'adjustment.remove', data: { characterId: id, adjustmentId: adjustment?.id ?? '' } };
    expect(rejection(session.handle(ANA.playerId, remove))).toBe('not_allowed');
    expect(applied(session.handle(GM.playerId, remove))).toBe(true);
    expect(session.state.characters[id]?.adjustments).toEqual([]);
    expect(rejection(session.handle(GM.playerId, remove))).toBe('rule_violation');
  });

  it('suspends and restores a GM adjustment in place with no stale or owner override', () => {
    const session = setup();
    session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Thorin' } });
    const id = Object.keys(session.state.characters)[0] ?? '';
    const fixture = CharacterSchema.parse(dwarfFighter.character);
    expect(applied(session.handle(GM.playerId, { kind: 'character.update',
      data: { characterId: id, baseScores: fixture.baseScores, steps: fixture.steps } }))).toBe(true);
    const get = () => {
      const character = session.state.characters[id];
      if (!character) throw new Error('Missing fixture character');
      return character;
    };
    const ac = () => characterSheet(get(), compendium).sheet?.ac.total ?? NaN;
    const baseline = ac();
    const add = (name: string, value: number) => session.handle(GM.playerId, { kind: 'adjustment.add',
      data: { characterId: id, name, effects: [{ type: 'flat_bonus', target: 'ac', value }] } });
    expect(applied(add('A', 2))).toBe(true);
    expect(applied(add('B', 1))).toBe(true);
    const original = get().adjustments.slice();
    const [prior] = original;
    if (!prior) throw new Error('Missing fixture adjustment');
    const change = (expectedEnabled: boolean, enabled: boolean, by = GM.playerId) =>
      session.handle(by, { kind: 'adjustment.set_enabled', data: { characterId: id, adjustmentId: prior.id, expectedEnabled, enabled } });
    expect(ac()).toBe(baseline + 3);
    expect(rejection(change(true, false, ANA.playerId))).toBe('not_allowed');
    expect(applied(change(true, false))).toBe(true);
    expect(ac()).toBe(baseline + 1);
    expect(get().adjustments[0]).toMatchObject({ id: prior.id, effects: [], suspendedEffects: prior.effects });
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
    expect(rejection(change(true, false))).toBe('rule_violation');
    expect(applied(change(false, true))).toBe(true);
    expect(ac()).toBe(baseline + 3);
    expect(get().adjustments).toEqual(original);
  });
  it('edits active and suspended GM adjustments in place, rejecting stale drafts', () => {
    const session = setup();
    session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Thorin' } });
    const characterId = Object.keys(session.state.characters)[0] ?? '';
    const fixture = CharacterSchema.parse(dwarfFighter.character);
    session.handle(GM.playerId, { kind: 'character.update', data: { characterId, baseScores: fixture.baseScores, steps: fixture.steps } });
    const current = () => {
      const character = session.state.characters[characterId];
      if (!character) throw new Error('Missing fixture character');
      return character;
    };
    const ac = () => characterSheet(current(), compendium).sheet?.ac.total ?? NaN;
    const baseline = ac();
    const effects = (value: number) => [{ type: 'flat_bonus' as const, target: 'ac' as const, value }];
    for (const name of ['Primeiro', 'Segundo']) {
      expect(applied(session.handle(GM.playerId, { kind: 'adjustment.add', data: { characterId, name, effects: effects(1) } }))).toBe(true);
    }
    const [first, second] = current().adjustments;
    if (!first || !second) throw new Error('Missing fixture adjustments');
    const adjustmentId = first.id;
    const toggle = (enabled: boolean) => session.handle(GM.playerId, { kind: 'adjustment.set_enabled',
      data: { characterId, adjustmentId, enabled, expectedEnabled: !enabled } });
    const activeDraft = { name: 'Primeiro', enabled: true, effects: effects(1) };
    const update = (expected = activeDraft, by = GM.playerId, id = adjustmentId) => session.handle(by, { kind: 'adjustment.update',
      data: { characterId, adjustmentId: id, expected, name: 'Revisado', effects: effects(3) } });

    expect(rejection(update(activeDraft, ANA.playerId))).toBe('not_allowed');
    expect(rejection(update(activeDraft, GM.playerId, randomUUID()))).toBe('rule_violation');
    expect(applied(toggle(false))).toBe(true);
    expect(rejection(update())).toBe('rule_violation');
    const inactiveDraft = { ...activeDraft, enabled: false };
    expect(applied(update(inactiveDraft))).toBe(true);
    expect(current().adjustments).toEqual([
      { ...first, name: 'Revisado', effects: [], suspendedEffects: effects(3) }, second,
    ]);
    expect(ac()).toBe(baseline + 1);
    expect(rejection(update(inactiveDraft))).toBe('rule_violation');
    expect(applied(toggle(true))).toBe(true);
    expect(ac()).toBe(baseline + 4);
    const latestDraft = { name: 'Revisado', enabled: true, effects: effects(3) };
    expect(applied(session.handle(GM.playerId, { kind: 'adjustment.update', data: {
      characterId, adjustmentId, expected: latestDraft, name: 'Revisado ativo', effects: effects(5),
    } }))).toBe(true);
    expect(ac()).toBe(baseline + 6);
    expect(current().adjustments).toEqual([{ ...first, name: 'Revisado ativo', effects: effects(5) }, second]);
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });
});

describe('HostSession: hit points', () => {
  const STANDARD = { method: 'standard_array' as const, scores: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 } };

  /** Mapa, um goblin (PV médios 7), e um Guerreiro 1 da Ana (PV máximos 10 + CON 1 = 11). */
  function table(): { session: HostSession; goblin: string; hero: string } {
    const session = setup();
    session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Caverna', width: 10, height: 10 } });
    const mapId = Object.keys(session.state.maps)[0] ?? '';
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Goblin 1', position: { x: 0, y: 0 }, size: 'small', monsterId: 'goblin' } });
    session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Thorin' } });
    const hero = Object.keys(session.state.characters)[0] ?? '';
    session.handle(ANA.playerId, { kind: 'character.update', data: { characterId: hero, baseScores: STANDARD, steps: [{ kind: 'class_level', classId: 'fighter', selections: [] }] } });
    return { session, goblin: Object.keys(session.state.tokens)[0] ?? '', hero };
  }
  const hp = (session: HostSession, change: { kind: 'damage' | 'healing' | 'temp' | 'max'; amount: number }, target: { characterId: string } | { tokenId: string }, who = GM.playerId) =>
    session.handle(who, { kind: 'hp.change', data: { target, change } });

  it('gives monster tokens the average hit points of their stat block', () => {
    const { session, goblin } = table();
    expect(session.state.tokens[goblin]?.hp).toEqual({ max: 7, damage: 0, temp: 0 });
  });

  it('applies damage, temporary hit points and healing with the engine rules', () => {
    const { session, goblin, hero } = table();
    expect(applied(hp(session, { kind: 'damage', amount: 5 }, { tokenId: goblin }))).toBe(true);
    expect(session.state.tokens[goblin]?.hp).toEqual({ max: 7, damage: 5, temp: 0 });
    hp(session, { kind: 'damage', amount: 50 }, { tokenId: goblin });
    expect(session.state.tokens[goblin]?.hp?.damage).toBe(7);

    hp(session, { kind: 'temp', amount: 5 }, { characterId: hero }, ANA.playerId);
    hp(session, { kind: 'damage', amount: 7 }, { characterId: hero });
    expect(session.state.characters[hero]?.hp).toEqual({ damage: 2, temp: 0 });
    hp(session, { kind: 'healing', amount: 10 }, { characterId: hero }, ANA.playerId);
    expect(session.state.characters[hero]?.hp).toEqual({ damage: 0, temp: 0 });
  });

  it('lets the GM set a token maximum and keeps the damage within it', () => {
    const { session, goblin } = table();
    hp(session, { kind: 'damage', amount: 5 }, { tokenId: goblin });
    hp(session, { kind: 'max', amount: 4 }, { tokenId: goblin });
    expect(session.state.tokens[goblin]?.hp).toEqual({ max: 4, damage: 4, temp: 0 });
    expect(rejection(hp(session, { kind: 'max', amount: 0 }, { tokenId: goblin }))).toBe('rule_violation');
  });

  it('checks who may change hit points', () => {
    const { session, goblin, hero } = table();
    expect(rejection(hp(session, { kind: 'damage', amount: 1 }, { tokenId: goblin }, ANA.playerId))).toBe('not_allowed');
    expect(rejection(hp(session, { kind: 'damage', amount: 1 }, { characterId: hero }, BRUNO.playerId))).toBe('not_allowed');
    expect(rejection(hp(session, { kind: 'max', amount: 30 }, { characterId: hero }))).toBe('rule_violation');
  });

  it('refuses characters without a sheet and tokens without hit points', () => {
    const { session } = table();
    session.handle(BRUNO.playerId, { kind: 'character.create', data: { name: 'Rascunho' } });
    const draft = Object.values(session.state.characters).find((c) => c.name === 'Rascunho')?.id ?? '';
    expect(rejection(hp(session, { kind: 'damage', amount: 1 }, { characterId: draft }))).toBe('rule_violation');
    const mapId = Object.keys(session.state.maps)[0] ?? '';
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Barril', position: { x: 100, y: 0 }, size: 'medium' } });
    const barrel = Object.values(session.state.tokens).find((t) => t.name === 'Barril');
    expect(barrel?.hp).toBeNull();
    expect(rejection(hp(session, { kind: 'damage', amount: 1 }, { tokenId: barrel?.id ?? '' }))).toBe('rule_violation');
    expect(applied(hp(session, { kind: 'max', amount: 10 }, { tokenId: barrel?.id ?? '' }))).toBe(true);
  });

  it('hides monster hit points from players, in snapshots and patches', () => {
    const { session, goblin } = table();
    expect(session.viewFor(ANA.playerId).tokens[goblin]?.hp).toBeNull();
    expect(session.viewFor(GM.playerId).tokens[goblin]?.hp).toEqual({ max: 7, damage: 0, temp: 0 });
    const outcome = hp(session, { kind: 'damage', amount: 3 }, { tokenId: goblin });
    if (!outcome.change) throw new Error('sem mudança');
    expect(session.patchFor(outcome.change, ANA.playerId).ops).toEqual([]);
    expect(session.patchFor(outcome.change, GM.playerId).ops).toHaveLength(1);
    // Token novo de monstro chega sem PV para o jogador.
    const mapId = Object.keys(session.state.maps)[0] ?? '';
    const created = session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Goblin 2', position: { x: 200, y: 0 }, size: 'small', monsterId: 'goblin' } });
    if (!created.change) throw new Error('sem mudança');
    const [op] = session.patchFor(created.change, ANA.playerId).ops;
    expect(op?.op === 'add' && (op.value as { hp: unknown }).hp).toBeNull();
    // A visão do jogador, com os patches filtrados, continua válida.
    expect(SessionStateSchema.safeParse(session.viewFor(ANA.playerId)).success).toBe(true);
  });

  it('shows the hit points of their own tokens to players', () => {
    const { session } = table();
    const mapId = Object.keys(session.state.maps)[0] ?? '';
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Lobo da Ana', position: { x: 300, y: 0 }, size: 'medium', hpMax: 11, ownerIds: [ANA.playerId] } });
    const wolf = Object.values(session.state.tokens).find((t) => t.name === 'Lobo da Ana');
    expect(session.viewFor(ANA.playerId).tokens[wolf?.id ?? '']?.hp).toEqual({ max: 11, damage: 0, temp: 0 });
    expect(session.viewFor(BRUNO.playerId).tokens[wolf?.id ?? '']?.hp).toBeNull();
  });
});

describe('HostSession: rolls from the sheet', () => {
  /** Dados em sequência, para saber o resultado. */
  const sequence = (values: number[]) => {
    let i = 0;
    return { roll: () => values[i++ % values.length] ?? 1 };
  };
  const fighter = dwarfFighter as { character: { baseScores: SessionCharacter['baseScores']; steps: SessionCharacter['steps'] }; inventory: { items: unknown[] } };

  /** Guerreiro anão 5 da Ana (personagem de referência), com cota de malha, escudo e espada longa equipados. */
  function withFighter(rolls: number[], overrides: Partial<SessionDeps> = {}): { session: HostSession; id: string } {
    const session = setup({ rng: sequence(rolls), itemProblems: () => [], ...overrides });
    session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Thorin' } });
    const id = Object.keys(session.state.characters)[0] ?? '';
    // Como na mesa: o Intent passa pelo schema (que completa `selections` omitidas no JSON).
    const steps = CharacterSchema.shape.steps.parse(fighter.character.steps);
    session.handle(ANA.playerId, { kind: 'character.update', data: { characterId: id, baseScores: fighter.character.baseScores ?? undefined, steps } });
    for (const itemId of ['chain_mail', 'shield', 'longsword']) {
      session.handle(ANA.playerId, { kind: 'inventory.add', data: { characterId: id, itemId } });
      const entry = session.state.characters[id]?.inventory.items.at(-1);
      session.handle(ANA.playerId, { kind: 'inventory.update', data: { characterId: id, instanceId: entry?.instanceId ?? '', equipped: true } });
    }
    return { session, id };
  }
  const last = (session: HostSession) => session.state.chat.at(-1);

  it('projects a private request, authorizes only its recipient and rolls once through the sheet', () => {
    const { session, id } = withFighter([4, 17]);
    const request: Intent = { kind: 'roll.request', data: {
      characterIds: [id], previousId: null, target: { kind: 'skill', skill: 'athletics' }, visibility: 'gm',
    } };
    expect(rejection(session.handle(ANA.playerId, request))).toBe('not_allowed');
    const before = session.viewFor(ANA.playerId);
    const created = session.handle(GM.playerId, request).change;
    if (!created) throw new Error('sem pedido');
    const requestId = session.state.rollRequest?.id ?? '';
    const answer: Intent = { kind: 'roll.answer', data: { requestId } };
    const pending = applyPatch(before, session.patchFor(created, ANA.playerId).ops);
    expect(pending).toEqual(session.snapshotFor(ANA.playerId).state);
    expect(pending.rollRequest?.recipients).toEqual([{ playerId: ANA.playerId, characterId: id, status: 'pending' }]);
    expect(session.patchFor(created, BRUNO.playerId).ops).toEqual([]);
    expect(session.snapshotFor(BRUNO.playerId).state.rollRequest).toBeUndefined();
    expect(rejection(session.handle(BRUNO.playerId, answer))).toBe('not_allowed');
    expect(rejection(session.handle(GM.playerId, answer))).toBe('not_allowed');
    expect(rejection(session.handle(ANA.playerId, { kind: 'roll.cancel', data: { requestId } }))).toBe('not_allowed');
    expect(rejection(session.handle(GM.playerId, { ...request, data: { ...request.data, previousId: requestId } }))).toBe('rule_violation');
    expect(session.state.chat).toEqual(before.chat);
    const change = session.handle(ANA.playerId, answer).change;
    if (!change) throw new Error('sem resposta');
    expect(applyPatch(pending, session.patchFor(change, ANA.playerId).ops)).toEqual(session.viewFor(ANA.playerId));
    expect(session.state.rollRequest?.recipients[0]?.status).toBe('rolled');
    expect(last(session)).toMatchObject({
      kind: 'd20_roll', authorId: ANA.playerId, characterId: id, target: request.data.target, visibility: 'gm',
      mode: 'advantage', dice: [4, 17], advantage: ['Remarkable Athlete (Champion)'],
    });
    expect(session.viewFor(BRUNO.playerId).chat.at(-1)?.kind).toBe('hidden_roll');
    expect(rejection(session.handle(ANA.playerId, answer))).toBe('rule_violation');
    expect(rejection(session.handle(GM.playerId, request))).toBe('rule_violation');
    expect(session.state.chat).toHaveLength(before.chat.length + 1);
  });

  it('keeps requests across reconnects, preserves completed rolls and rejects late answers', () => {
    const { session, id } = withFighter([12]);
    session.handle(BRUNO.playerId, { kind: 'character.create', data: { name: 'Lia' } });
    const other = Object.keys(session.state.characters).find(key => key !== id) ?? '';
    const request: Intent = { kind: 'roll.request', data: {
      characterIds: [id, other], previousId: null, target: { kind: 'save', ability: 'dex' }, visibility: 'public',
    } };
    expect(rejection(session.handle(GM.playerId, request))).toBe('rule_violation');
    expect(session.state.rollRequest).toBeUndefined();
    session.handle(BRUNO.playerId, { kind: 'character.update', data: { characterId: other, baseScores: fighter.character.baseScores ?? undefined } });
    expect(rejection(session.handle(GM.playerId, { ...request, data: { ...request.data, characterIds: [id, id] } }))).toBe('rule_violation');
    expect(applied(session.handle(GM.playerId, request))).toBe(true);
    const requestId = session.state.rollRequest?.id ?? '';
    const answer: Intent = { kind: 'roll.answer', data: { requestId } };
    session.disconnect(BRUNO.playerId);
    session.connect(BRUNO);
    const pending = session.snapshotFor(BRUNO.playerId).state;
    expect(pending.rollRequest?.recipients).toEqual([{ playerId: BRUNO.playerId, characterId: other, status: 'pending' }]);
    expect(applied(session.handle(ANA.playerId, answer))).toBe(true);
    const cancel = session.handle(GM.playerId, { kind: 'roll.cancel', data: { requestId } }).change;
    if (!cancel) throw new Error('sem cancelamento');
    expect(applyPatch(pending, session.patchFor(cancel, BRUNO.playerId).ops).rollRequest).toBeUndefined();
    expect(session.state.rollRequest?.recipients.map(r => r.status)).toEqual(['rolled', 'cancelled']);
    expect(rejection(session.handle(BRUNO.playerId, answer))).toBe('rule_violation');
    expect(applied(session.handle(GM.playerId, { ...request, data: { ...request.data, previousId: requestId } }))).toBe(true);
    expect(rejection(session.handle(BRUNO.playerId, answer))).toBe('rule_violation');
    expect(rejection(session.handle(GM.playerId, { kind: 'roll.cancel', data: { requestId } }))).toBe('rule_violation');
    expect(session.state.chat).toHaveLength(pending.chat.length + 1);
    expect(applied(session.handle(BRUNO.playerId, { kind: 'character.remove', data: { characterId: other } }))).toBe(true);
    expect(session.state.rollRequest?.recipients.map(r => r.status)).toEqual(['pending', 'cancelled']);
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });

  it('rolls a skill with the sheet modifier, advantage and breakdown', () => {
    const { session, id } = withFighter([4, 17]);
    expect(applied(session.handle(ANA.playerId, { kind: 'roll.d20', data: { characterId: id, target: { kind: 'skill', skill: 'athletics' }, visibility: 'public' } }))).toBe(true);
    const entry = last(session);
    if (entry?.kind !== 'd20_roll') throw new Error('sem rolagem');
    // Remarkable Athlete: Vantagem em Atletismo; fica o 17.
    expect(entry).toMatchObject({ characterName: 'Thorin', mode: 'advantage', dice: [4, 17], natural: 17, advantage: ['Remarkable Athlete (Champion)'] });
    expect(entry.total).toBe(17 + entry.modifier);
    expect(entry.parts.reduce((sum, p) => sum + p.value, 0)).toBe(entry.modifier);
  });

  it('rolls carried tools authoritatively, including contextual skills and secret visibility', () => {
    const { session, id } = withFighter([4, 17]);
    expect(applied(session.handle(ANA.playerId, { kind: 'inventory.add', data: { characterId: id, itemId: 'thieves_tools' } }))).toBe(true);
    const target = { kind: 'tool', toolId: 'thieves_tools', ability: 'str', skill: 'athletics' } as const;
    const intent = { kind: 'roll.d20', data: { characterId: id, target, visibility: 'gm' } } as const;
    expect(rejection(session.handle(BRUNO.playerId, intent))).toBe('not_allowed');
    expect(rejection(session.handle(ANA.playerId, { ...intent, data: { ...intent.data, target: { kind: 'tool', toolId: 'dagger' } } }))).toBe('rule_violation');
    const outcome = session.handle(ANA.playerId, intent);
    expect(applied(outcome)).toBe(true);
    const entry = last(session);
    expect(entry).toMatchObject({ kind: 'd20_roll', target, label: "Thieves' Tools", visibility: 'gm', dice: [4, 17], natural: 17, critical: false });
    if (entry?.kind !== 'd20_roll' || !outcome.change) throw new Error('sem rolagem');
    const character = session.state.characters[id];
    if (!character) throw new Error('personagem não encontrado');
    expect(entry.modifier).toBe(session.deps.characterSheet(character)?.skills.athletics.total);
    expect(entry.total).toBe(17 + entry.modifier);
    expect(entry.parts.reduce((sum, part) => sum + part.value, 0)).toBe(entry.modifier);
    expect(session.patchFor(outcome.change, BRUNO.playerId).ops[0]).toMatchObject({ value: { kind: 'hidden_roll' } });
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });

  it('authorizes tool overrides and rolls the selected copy rather than another with the same definition', () => {
    const { session, id } = withFighter([7, 7], { item: id => compendium.items.find(item => item.id === id) });
    const add = () => session.handle(ANA.playerId, { kind: 'inventory.add', data: { characterId: id, itemId: 'thieves_tools' } });
    expect(applied(add())).toBe(true);
    const inventory = () => session.state.characters[id]?.inventory.items ?? [];
    const instanceId = inventory().find(i => i.itemId === 'thieves_tools')?.instanceId ?? '';
    const change = { characterId: id, instanceId, toolProficiencyOverride: 'expertise' as const, expectedToolProficiencyOverride: null };
    expect(rejection(session.handle(ANA.playerId, { kind: 'inventory.update', data: change }))).toBe('not_allowed');
    expect(applied(session.handle(GM.playerId, { kind: 'inventory.update', data: change }))).toBe(true);
    expect(rejection(session.handle(GM.playerId, { kind: 'inventory.update', data: change }))).toBe('rule_violation');
    expect(applied(add())).toBe(true);
    const other = inventory().find(i => i.itemId === 'thieves_tools' && i.instanceId !== instanceId);
    if (!other) throw new Error('missing second tool');
    const roll = (selected: string, toolId = 'thieves_tools') => session.handle(ANA.playerId, { kind: 'roll.d20', data: { characterId: id, target: { kind: 'tool', toolId, instanceId: selected }, visibility: 'public' } });
    expect(rejection(roll(instanceId, 'musical_instrument_flute'))).toBe('rule_violation');
    expect(rejection(roll('absent'))).toBe('rule_violation');
    expect(applied(roll(instanceId))).toBe(true);
    const expert = last(session);
    expect(applied(roll(other.instanceId))).toBe(true);
    const normal = last(session);
    if (expert?.kind !== 'd20_roll' || normal?.kind !== 'd20_roll') throw new Error('missing roll');
    expect(expert.modifier - normal.modifier).toBe(6);
    expect(expert.target).toMatchObject({ instanceId });
    expect(applied(session.handle(GM.playerId, { kind: 'inventory.update', data: { ...change, toolProficiencyOverride: null, expectedToolProficiencyOverride: 'expertise' } }))).toBe(true);
    expect(inventory().find(i => i.instanceId === instanceId)?.toolProficiencyOverride).toBeUndefined();
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });

  it('marks critical hits only on attack rolls', () => {
    const { session, id } = withFighter([20, 20]);
    session.handle(ANA.playerId, { kind: 'roll.d20', data: { characterId: id, target: { kind: 'skill', skill: 'athletics' }, visibility: 'public' } });
    expect(last(session)).toMatchObject({ kind: 'd20_roll', natural: 20, critical: false });
  });

  it('cancels the armor disadvantage on Stealth with a declared advantage', () => {
    const { session, id } = withFighter([9]);
    session.handle(ANA.playerId, { kind: 'roll.d20', data: { characterId: id, target: { kind: 'skill', skill: 'stealth' }, advantage: true, visibility: 'public' } });
    expect(last(session)).toMatchObject({ kind: 'd20_roll', mode: 'normal', dice: [9] });
  });

  it('rolls attacks with the crit range and damage with doubled dice on a critical', () => {
    const { session, id } = withFighter([19, 6, 2]);
    const sword = session.state.characters[id]?.inventory.items.find((e) => e.itemId === 'longsword')?.instanceId ?? '';
    session.handle(ANA.playerId, { kind: 'roll.d20', data: { characterId: id, target: { kind: 'attack', instanceId: sword }, visibility: 'public' } });
    // Improved Critical: 19 é crítico.
    expect(last(session)).toMatchObject({ kind: 'd20_roll', natural: 19, critical: true, label: 'Longsword' });
    session.handle(ANA.playerId, { kind: 'roll.damage', data: { characterId: id, instanceId: sword, critical: true, visibility: 'public' } });
    const damage = last(session);
    if (damage?.kind !== 'damage_roll') throw new Error('sem dano');
    expect(damage.groups[0]).toMatchObject({ dice: '2d8', type: 'slashing', total: 8,
      diceTerms: [{ sides: 8, count: 2, total: 8, results: [{ face: 6, status: 'kept' }, { face: 2, status: 'kept' }] }],
    });
    expect(damage.total).toBe(8 + damage.bonus);
  });

  it('stages a weapon damage roll without rolling or publishing until release', () => {
    const { session, id } = withFighter([9, 3, 7, 1]);
    const instanceId = session.state.characters[id]?.inventory.items.find(e => e.itemId === 'longsword')?.instanceId ?? '';
    const requestId = randomUUID();
    const prepare = { kind: 'roll.manual_damage_prepare', data: { requestId, characterId: id, instanceId, visibility: 'gm', critical: true, versatile: true } } as const;
    const flick = { position: { x: .2, y: .5 }, direction: { x: 1, y: 0 } };
    const launch = { kind: 'roll.manual_throw', data: { requestId, flick } } as const;
    expect(IntentSchema.safeParse(prepare).success).toBe(true);
    expect(IntentSchema.safeParse({ ...prepare, data: { ...prepare.data, face: 10 } }).success).toBe(false);
    expect(rejection(session.handle(BRUNO.playerId, prepare))).toBe('not_allowed');
    const rev = session.rev;
    expect(session.handle(ANA.playerId, prepare)).toEqual({ result: { status: 'applied', rev } });
    expect(applied(session.handle(ANA.playerId, { kind: 'roll.manual_cancel', data: { requestId } }))).toBe(true);
    expect(rejection(session.handle(ANA.playerId, launch))).toBe('rule_violation');
    const nextId = randomUUID();
    expect(applied(session.handle(ANA.playerId, { ...prepare, data: { ...prepare.data, requestId: nextId } }))).toBe(true);
    const release = { ...launch, data: { ...launch.data, requestId: nextId } };
    const result = session.handle(ANA.playerId, release);
    expect(applied(result)).toBe(true);
    expect(last(session)).toMatchObject({ kind: 'damage_roll', visibility: 'gm', critical: true, sheetLaunch: flick,
      groups: [{ dice: '2d10', diceTerms: [{ sides: 10, results: [{ face: 9 }, { face: 3 }] }] }],
    });
    expect(session.viewFor(BRUNO.playerId).chat.at(-1)).toMatchObject({ kind: 'hidden_roll' });
    if (!result.change) throw new Error('No state change after release');
    expect(JSON.stringify(session.patchFor(result.change, BRUNO.playerId).ops)).not.toContain('sheetLaunch');
    expect(rejection(session.handle(ANA.playerId, release))).toBe('rule_violation');
    expect(Object.keys(session.state.proposals)).toHaveLength(0);
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });

  it('revalidates the equipped weapon before rolling staged damage', () => {
    const { session, id } = withFighter([4]);
    const instanceId = session.state.characters[id]?.inventory.items.find(e => e.itemId === 'longsword')?.instanceId ?? '';
    const requestId = randomUUID();
    expect(applied(session.handle(ANA.playerId, { kind: 'roll.manual_damage_prepare', data: {
      requestId, characterId: id, instanceId, visibility: 'public',
    } }))).toBe(true);
    expect(applied(session.handle(ANA.playerId, { kind: 'inventory.update', data: { characterId: id, instanceId, equipped: false } }))).toBe(true);
    const chat = session.state.chat.length;
    expect(rejection(session.handle(ANA.playerId, { kind: 'roll.manual_throw', data: { requestId } }))).toBe('rule_violation');
    expect(session.state.chat).toHaveLength(chat);
  });

  it('checks ownership and that the attack is on the sheet', () => {
    const { session, id } = withFighter([10]);
    expect(rejection(session.handle(BRUNO.playerId, { kind: 'roll.d20', data: { characterId: id, target: { kind: 'initiative' }, visibility: 'public' } }))).toBe('not_allowed');
    expect(applied(session.handle(GM.playerId, { kind: 'roll.d20', data: { characterId: id, target: { kind: 'initiative' }, visibility: 'gm' } }))).toBe(true);
    expect(rejection(session.handle(ANA.playerId, { kind: 'roll.damage', data: { characterId: id, instanceId: 'nao-equipada', visibility: 'public' } }))).toBe('rule_violation');
  });

  it('hides secret sheet rolls from other players', () => {
    const { session, id } = withFighter([12]);
    const outcome = session.handle(ANA.playerId, { kind: 'roll.d20', data: { characterId: id, target: { kind: 'skill', skill: 'perception' }, visibility: 'gm' } });
    if (!outcome.change) throw new Error('sem mudança');
    expect(session.patchFor(outcome.change, BRUNO.playerId).ops[0]).toMatchObject({ value: { kind: 'hidden_roll' } });
    expect(session.patchFor(outcome.change, ANA.playerId).ops[0]).toMatchObject({ value: { kind: 'd20_roll' } });
  });
});

describe('HostSession: attacks against a target', () => {
  const sequence = (values: number[]) => {
    let i = 0;
    return { roll: () => values[i++ % values.length] ?? 1 };
  };
  const fighter = dwarfFighter as { character: { baseScores: SessionCharacter['baseScores']; steps: SessionCharacter['steps'] } };

  /** Thorin (guerreiro anão 5, espada longa +7, CA 19 com cota, escudo e Defense) e um Goblin Warrior (CA 15, 10 PV) no mapa. */
  function arena(rolls: number[]) {
    const session = setup({
      rng: sequence(rolls),
      itemProblems: () => [],
      monsterExists: (id) => compendium.creatures.some((c) => c.id === id),
      monsterHpMax: (id) => compendium.creatures.find((c) => c.id === id)?.hp.average,
    });
    session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Caverna', width: 10, height: 10 } });
    const mapId = Object.keys(session.state.maps)[0] ?? '';
    session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Thorin' } });
    const hero = Object.keys(session.state.characters)[0] ?? '';
    const steps = CharacterSchema.shape.steps.parse(fighter.character.steps);
    session.handle(ANA.playerId, { kind: 'character.update', data: { characterId: hero, baseScores: fighter.character.baseScores ?? undefined, steps } });
    for (const itemId of ['chain_mail', 'shield', 'longsword']) {
      session.handle(ANA.playerId, { kind: 'inventory.add', data: { characterId: hero, itemId } });
      const entry = session.state.characters[hero]?.inventory.items.at(-1);
      session.handle(ANA.playerId, { kind: 'inventory.update', data: { characterId: hero, instanceId: entry?.instanceId ?? '', equipped: true } });
    }
    const sword = session.state.characters[hero]?.inventory.items.find((e) => e.itemId === 'longsword')?.instanceId ?? '';
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Thorin', position: { x: 0, y: 0 }, size: 'medium', characterId: hero, ownerIds: [ANA.playerId] } });
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Goblin 1', position: { x: 100, y: 0 }, size: 'small', monsterId: 'goblin_warrior' } });
    const tokenNamed = (name: string) => Object.values(session.state.tokens).find((t) => t.name === name)?.id ?? '';
    return { session, hero, sword, thorin: tokenNamed('Thorin'), goblin: tokenNamed('Goblin 1') };
  }
  const swing = (a: ReturnType<typeof arena>, who = ANA.playerId) =>
    a.session.handle(who, { kind: 'attack.make', data: { attacker: { characterId: a.hero, instanceId: a.sword }, targetTokenId: a.goblin, visibility: 'public' } });
  const attackEntry = (session: HostSession) => {
    const entry = session.state.chat.at(-1);
    if (entry?.kind !== 'attack_roll') throw new Error('sem ataque');
    return entry;
  };

  it('stages weapon attacks without rolling, then makes one native damage proposal', () => {
    const a = arena([8, 5, 1]);
    const requestId = randomUUID();
    const prepare = { kind: 'roll.manual_attack_prepare', data: {
      requestId, attacker: { characterId: a.hero, instanceId: a.sword }, targetTokenId: a.goblin, visibility: 'public',
    } } as const;
    const flick = { position: { x: .2, y: .3 }, direction: { x: .8, y: .4 } };
    const finish = { kind: 'roll.manual_throw', data: { requestId, flick } } as const;
    expect(IntentSchema.safeParse({ ...prepare, data: { ...prepare.data, attacker: { tokenId: a.goblin, actionId: 'scimitar' } } }).success).toBe(false);
    expect(rejection(a.session.handle(BRUNO.playerId, prepare))).toBe('not_allowed');
    const initial = a.session.state;
    expect(a.session.handle(ANA.playerId, prepare)).toEqual({ result: { status: 'applied', rev: a.session.rev } });
    expect(a.session.state).toEqual(initial);
    expect(applied(a.session.handle(ANA.playerId, finish))).toBe(true);
    const entry = attackEntry(a.session);
    expect(entry).toMatchObject({ targetTokenId: a.goblin, natural: 8, hit: true, sheetLaunch: flick, damage: { total: 9 } });
    expect(Object.values(a.session.state.proposals)).toHaveLength(1);
    expect(a.session.state.tokens[a.goblin]?.hp?.damage).toBe(0);
    expect(a.session.viewFor(BRUNO.playerId).chat.at(-1)).toMatchObject({ kind: 'attack_roll', sheetLaunch: flick, natural: 8 });
    expect(rejection(a.session.handle(ANA.playerId, finish))).toBe('rule_violation');
    expect(Object.values(a.session.state.proposals)).toHaveLength(1);
    expect(SessionStateSchema.safeParse(a.session.state).success).toBe(true);
  });

  it('cancels a prepared attack and rejects stale equipment or a removed target at release', () => {
    const a = arena([8, 5, 1]);
    const start = (requestId: string) => a.session.handle(ANA.playerId, { kind: 'roll.manual_attack_prepare', data: {
      requestId, attacker: { characterId: a.hero, instanceId: a.sword }, targetTokenId: a.goblin, visibility: 'public',
    } });
    const finish = (requestId: string) => a.session.handle(ANA.playerId, { kind: 'roll.manual_throw', data: { requestId } });
    const canceled = randomUUID(), unequipped = randomUUID(), staleTarget = randomUUID();
    expect(applied(start(canceled))).toBe(true);
    const before = a.session.state;
    expect(applied(a.session.handle(ANA.playerId, { kind: 'roll.manual_cancel', data: { requestId: canceled } }))).toBe(true);
    expect(a.session.state).toEqual(before);
    expect(rejection(finish(canceled))).toBe('rule_violation');
    expect(applied(start(unequipped))).toBe(true);
    a.session.handle(ANA.playerId, { kind: 'inventory.update', data: { characterId: a.hero, instanceId: a.sword, equipped: false } });
    expect(rejection(finish(unequipped))).toBe('rule_violation');
    a.session.handle(ANA.playerId, { kind: 'inventory.update', data: { characterId: a.hero, instanceId: a.sword, equipped: true } });
    expect(applied(start(staleTarget))).toBe(true);
    a.session.handle(GM.playerId, { kind: 'token.remove', data: { tokenId: a.goblin } });
    expect(rejection(finish(staleTarget))).toBe('not_allowed');
    expect(a.session.state.chat.some(entry => entry.kind === 'attack_roll')).toBe(false);
    expect(a.session.state.proposals).toEqual({});
  });

  it('hits on AC or more and proposes the damage without touching hit points', () => {
    // d20 = 8 (+7 = 15 contra CA 15): acerta; 1d8 = 5 (Savage Attacker: 1 na segunda, fica o 5), +4.
    const a = arena([8, 5, 1]);
    expect(applied(swing(a))).toBe(true);
    const entry = attackEntry(a.session);
    expect(entry).toMatchObject({ attackerName: 'Thorin', label: 'Longsword', targetName: 'Goblin 1', total: 15, hit: true });
    expect(entry.damage?.total).toBe(9);
    const proposal = a.session.state.proposals[entry.damage?.proposalId ?? ''];
    expect(proposal).toMatchObject({ entryId: entry.id, targetTokenId: a.goblin, amount: 9 });
    expect(a.session.state.tokens[a.goblin]?.hp?.damage).toBe(0);
  });

  it('misses below AC without a proposal', () => {
    const a = arena([7]);
    swing(a);
    expect(attackEntry(a.session)).toMatchObject({ total: 14, hit: false });
    expect(a.session.state.proposals).toEqual({});
  });

  it('lets only the GM apply the proposal, with the proposed amount or another', () => {
    const a = arena([8, 5, 1]);
    swing(a);
    const proposalId = attackEntry(a.session).damage?.proposalId ?? '';
    expect(rejection(a.session.handle(ANA.playerId, { kind: 'damage.apply', data: { proposalId } }))).toBe('not_allowed');
    expect(applied(a.session.handle(GM.playerId, { kind: 'damage.apply', data: { proposalId, amount: 6 } }))).toBe(true);
    expect(a.session.state.tokens[a.goblin]?.hp?.damage).toBe(6);
    expect(a.session.state.proposals).toEqual({});
    expect(a.session.state.chat.at(-1)).toMatchObject({ kind: 'damage_applied', targetName: 'Goblin 1', amount: 6, proposed: 9 });
    expect(rejection(a.session.handle(GM.playerId, { kind: 'damage.apply', data: { proposalId } }))).toBe('rule_violation');
  });

  it('notes when the target drops to 0 hit points, and lets the GM dismiss a proposal', () => {
    const a = arena([8, 8, 8, 8]);
    swing(a);
    const first = attackEntry(a.session).damage?.proposalId ?? '';
    a.session.handle(GM.playerId, { kind: 'damage.apply', data: { proposalId: first } });
    expect(a.session.state.chat.at(-1)).toMatchObject({ kind: 'damage_applied', amount: 12, notes: ['Goblin 1 caiu a 0 PV'] });
    swing(a);
    const second = attackEntry(a.session).damage?.proposalId ?? '';
    expect(applied(a.session.handle(GM.playerId, { kind: 'damage.dismiss', data: { proposalId: second } }))).toBe(true);
    expect(a.session.state.proposals).toEqual({});
  });

  it('lets the GM attack with a monster action against a character AC', () => {
    // Scimitar +4: d20 15 = 19 contra CA 19 de Thorin, acerta; 1d6+2 = 3+2.
    const a = arena([15, 3]);
    const outcome = a.session.handle(GM.playerId, { kind: 'attack.make', data: { attacker: { tokenId: a.goblin, actionId: 'scimitar' }, targetTokenId: a.thorin, visibility: 'public' } });
    expect(applied(outcome)).toBe(true);
    const entry = attackEntry(a.session);
    expect(entry).toMatchObject({ attackerName: 'Goblin 1', label: 'Scimitar', modifier: 4, total: 19, hit: true });
    expect(entry.damage?.total).toBe(5);
    a.session.handle(GM.playerId, { kind: 'damage.apply', data: { proposalId: entry.damage?.proposalId ?? '' } });
    expect(a.session.state.characters[a.hero]?.hp.damage).toBe(5);
    expect(rejection(a.session.handle(ANA.playerId, { kind: 'attack.make', data: { attacker: { tokenId: a.goblin, actionId: 'scimitar' }, targetTokenId: a.thorin, visibility: 'public' } }))).toBe('not_allowed');
  });

  it('players get the proposals of the rolls they see (notes 0088 and 0090)', () => {
    const a = arena([8, 5]);
    const outcome = swing(a);
    if (!outcome.change) throw new Error('sem mudança');
    expect(a.session.patchFor(outcome.change, ANA.playerId).ops.map((o) => o.path)).toEqual(expect.arrayContaining(['/chat/-', expect.stringMatching(/^\/proposals\//) as unknown]));
    expect(Object.keys(a.session.viewFor(ANA.playerId).proposals)).toHaveLength(1);
    expect(Object.keys(a.session.viewFor(GM.playerId).proposals)).toHaveLength(1);
  });
});

describe('HostSession: forced saving throws', () => {
  const sequence = (values: number[]) => {
    let i = 0;
    return { roll: () => values[i++ % values.length] ?? 1 };
  };
  const fighter = dwarfFighter as { character: { baseScores: SessionCharacter['baseScores']; steps: SessionCharacter['steps'] } };

  /** Thorin (anão guerreiro 5, sem itens), um Goblin Warrior e um Ankheg no mapa. */
  function arena(rolls: number[]) {
    const session = setup({
      rng: sequence(rolls),
      monsterExists: (id) => compendium.creatures.some((c) => c.id === id),
      monsterHpMax: (id) => compendium.creatures.find((c) => c.id === id)?.hp.average,
    });
    session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Caverna', width: 10, height: 10 } });
    const mapId = Object.keys(session.state.maps)[0] ?? '';
    session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Thorin' } });
    const hero = Object.keys(session.state.characters)[0] ?? '';
    const steps = CharacterSchema.shape.steps.parse(fighter.character.steps);
    session.handle(ANA.playerId, { kind: 'character.update', data: { characterId: hero, baseScores: fighter.character.baseScores ?? undefined, steps } });
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Thorin', position: { x: 0, y: 0 }, size: 'medium', characterId: hero, ownerIds: [ANA.playerId] } });
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Goblin 1', position: { x: 100, y: 0 }, size: 'small', monsterId: 'goblin_warrior' } });
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Ankheg', position: { x: 300, y: 300 }, size: 'large', monsterId: 'ankheg' } });
    const tokenNamed = (name: string) => Object.values(session.state.tokens).find((t) => t.name === name)?.id ?? '';
    return { session, hero, thorin: tokenNamed('Thorin'), goblin: tokenNamed('Goblin 1'), ankheg: tokenNamed('Ankheg') };
  }
  const saveEntry = (session: HostSession) => {
    const entry = session.state.chat.at(-1);
    if (entry?.kind !== 'save_roll') throw new Error('sem salvaguarda');
    return entry;
  };

  it('rolls the damage once and each target saves on its own, with proposals', () => {
    // Dano 4d6 = 3+3+3+3 = 12. Thorin (DES +1) rola 15: sucesso, metade 6. Goblin (DES +2) rola 5: falha, 12.
    const a = arena([3, 3, 3, 3, 15, 5]);
    const outcome = a.session.handle(GM.playerId, { kind: 'save.force', data: { source: { tokenId: a.ankheg, actionId: 'acid_spray' }, targetTokenIds: [a.thorin, a.goblin], visibility: 'public' } });
    expect(applied(outcome)).toBe(true);
    const entry = saveEntry(a.session);
    expect(entry).toMatchObject({ actorName: 'Ankheg', label: 'Acid Spray', ability: 'dex', dc: 12, onSuccess: 'half', damage: { total: 12 } });
    expect(entry.results.map((r) => [r.targetName, r.total, r.success, r.damage?.total])).toEqual([
      ['Thorin', 16, true, 6],
      ['Goblin 1', 7, false, 12],
    ]);
    expect(Object.values(a.session.state.proposals).map((p) => [p.targetName, p.amount])).toEqual([
      ['Thorin', 6],
      ['Goblin 1', 12],
    ]);
  });

  it('applies circumstantial advantage from what the save is against (Dwarven Resilience vs poison)', () => {
    const a = arena([4, 17]);
    a.session.handle(GM.playerId, {
      kind: 'save.force',
      data: { source: { custom: { name: 'Gás venenoso', ability: 'con', dc: 13, damage: [], onSuccess: 'none', conditions: ['poisoned'] } }, targetTokenIds: [a.thorin], visibility: 'public' },
    });
    const [result] = saveEntry(a.session).results;
    expect(result).toMatchObject({ mode: 'advantage', advantage: ['Dwarven Resilience (Dwarf)'], dice: [4, 17], natural: 17, success: true });
    expect(result?.notes).toEqual([]);
  });

  it('notes the conditions of a failure and condition immunities', () => {
    const a = arena([2]);
    a.session.handle(GM.playerId, {
      kind: 'save.force',
      data: { source: { custom: { name: 'Teia', ability: 'dex', dc: 15, damage: [], onSuccess: 'none', conditions: ['restrained'] } }, targetTokenIds: [a.goblin], visibility: 'public' },
    });
    expect(saveEntry(a.session).results[0]).toMatchObject({ success: false, notes: ['Na falha: Impedido'] });
  });

  it('lets players force a save with a custom effect, but not with monster actions', () => {
    const a = arena([3, 3, 3, 3, 3, 3, 3, 3, 10]);
    const fireball = { custom: { name: 'Fireball', ability: 'dex' as const, dc: 15, damage: [{ dice: '8d6', type: 'fire' as const }], onSuccess: 'half' as const } };
    expect(applied(a.session.handle(ANA.playerId, { kind: 'save.force', data: { source: fireball, targetTokenIds: [a.goblin], against: { source: 'spell' }, visibility: 'public' } }))).toBe(true);
    expect(saveEntry(a.session)).toMatchObject({ actorName: 'Ana', damage: { total: 24 } });
    expect(rejection(a.session.handle(ANA.playerId, { kind: 'save.force', data: { source: { tokenId: a.ankheg, actionId: 'acid_spray' }, targetTokenIds: [a.thorin], visibility: 'public' } }))).toBe('not_allowed');
    expect(rejection(a.session.handle(GM.playerId, { kind: 'save.force', data: { source: { tokenId: a.ankheg, actionId: 'bite' }, targetTokenIds: [a.thorin], visibility: 'public' } }))).toBe('rule_violation');
  });
});

describe('HostSession: weapon masteries', () => {
  const sequence = (values: number[]) => {
    let i = 0;
    return { roll: () => values[i++ % values.length] ?? 1 };
  };
  const fighter = dwarfFighter as { character: { baseScores: SessionCharacter['baseScores']; steps: SessionCharacter['steps'] } };

  /**
   * Thorin (guerreiro anão 5, FOR 18: +4, proficiência +3) com a arma pedida
   * equipada e maestria em Greataxe (Cleave), Maul (Topple), Longsword (Sap) e
   * Greatsword (Graze); dois Goblin Warriors (CA 15, CON 10) no mapa.
   */
  function arena(weaponId: string, rolls: number[]) {
    const session = setup({
      rng: sequence(rolls),
      itemProblems: () => [],
      monsterExists: (id) => compendium.creatures.some((c) => c.id === id),
      monsterHpMax: (id) => compendium.creatures.find((c) => c.id === id)?.hp.average,
    });
    session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Caverna', width: 10, height: 10 } });
    const mapId = Object.keys(session.state.maps)[0] ?? '';
    session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Thorin' } });
    const hero = Object.keys(session.state.characters)[0] ?? '';
    const raw = JSON.stringify(fighter.character.steps).replace('["longsword","heavy_crossbow","handaxe"]', '["greataxe","maul","longsword"]');
    const steps = CharacterSchema.shape.steps.parse(JSON.parse(raw));
    session.handle(ANA.playerId, { kind: 'character.update', data: { characterId: hero, baseScores: fighter.character.baseScores ?? undefined, steps } });
    session.handle(ANA.playerId, { kind: 'inventory.add', data: { characterId: hero, itemId: weaponId } });
    const weapon = session.state.characters[hero]?.inventory.items.at(-1)?.instanceId ?? '';
    session.handle(ANA.playerId, { kind: 'inventory.update', data: { characterId: hero, instanceId: weapon, equipped: true } });
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Thorin', position: { x: 0, y: 0 }, size: 'medium', characterId: hero, ownerIds: [ANA.playerId] } });
    for (const [name, x] of [['Goblin 1', 100], ['Goblin 2', 200]] as const) {
      session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name, position: { x, y: 0 }, size: 'small', monsterId: 'goblin_warrior' } });
    }
    const tokenNamed = (name: string) => Object.values(session.state.tokens).find((t) => t.name === name)?.id ?? '';
    const attack = (visibility: 'public' | 'gm' = 'public') =>
      session.handle(ANA.playerId, { kind: 'attack.make', data: { attacker: { characterId: hero, instanceId: weapon }, targetTokenId: tokenNamed('Goblin 1'), visibility } });
    const use = (entryId: string, extra: { targetTokenId?: string; advantage?: boolean } = {}, who = ANA.playerId) =>
      session.handle(who, { kind: 'mastery.use', data: { entryId, ...extra } });
    return { session, hero, weapon, goblin1: tokenNamed('Goblin 1'), goblin2: tokenNamed('Goblin 2'), attack, use };
  }
  const lastEntry = (a: ReturnType<typeof arena>) => a.session.state.chat.at(-1);
  const attackEntry = (a: ReturnType<typeof arena>) => {
    const entry = lastEntry(a);
    if (entry?.kind !== 'attack_roll') throw new Error('sem ataque');
    return entry;
  };

  it('Topple: offered on a hit, the target saves against DC 8 + 4 + 3 and falls Prone on a failure, once per attack', () => {
    // d20 8 (+7 = 15 contra CA 15) acerta; 2d6 = 3+3 (Savage Attacker: 1+1, fica o 6), +4; salvaguarda: d20 5 + 0.
    const a = arena('maul', [8, 3, 3, 1, 1, 5]);
    expect(applied(a.attack())).toBe(true);
    const entry = attackEntry(a);
    expect(entry.weapon).toEqual({ characterId: a.hero, instanceId: a.weapon });
    expect(entry.mastery).toMatchObject({ property: 'topple', action: 'topple' });
    expect(entry.mastery?.notes[0]).toContain('CD 15');
    expect(applied(a.use(entry.id))).toBe(true);
    const save = lastEntry(a);
    if (save?.kind !== 'save_roll') throw new Error('sem salvaguarda');
    expect(save).toMatchObject({ actorName: 'Thorin', label: 'Topple (Maul)', ability: 'con', dc: 15, conditions: ['prone'], masteryOf: entry.id });
    expect(save.results[0]).toMatchObject({ targetTokenId: a.goblin1, total: 5, success: false });
    expect(save.results[0]?.notes).toContain('Na falha: Caído');
    expect(save.damage).toBeUndefined();
    expect(rejection(a.use(entry.id))).toBe('rule_violation');
  });

  it('Graze: offered on a miss, deals the ability modifier as a proposal for the GM', () => {
    // d20 2 (+7 = 9) erra.
    const a = arena('greatsword', [2]);
    a.attack();
    const entry = attackEntry(a);
    expect(entry).toMatchObject({ hit: false, mastery: { property: 'graze', action: 'graze' } });
    expect(rejection(a.use(entry.id, {}, BRUNO.playerId))).toBe('not_allowed');
    expect(rejection(a.use(entry.id, { advantage: true }))).toBe('rule_violation');
    expect(applied(a.use(entry.id))).toBe(true);
    const graze = lastEntry(a);
    if (graze?.kind !== 'mastery_damage') throw new Error('sem graze');
    expect(graze).toMatchObject({ property: 'graze', masteryOf: entry.id, targetTokenId: a.goblin1, damageType: 'slashing', amount: 4, total: 4 });
    expect(a.session.state.proposals[graze.proposalId ?? '']).toMatchObject({ entryId: graze.id, targetTokenId: a.goblin1, amount: 4 });
    expect(a.session.state.tokens[a.goblin1]?.hp?.damage).toBe(0);
    // O mestre também pode usar, mas só uma vez por ataque.
    expect(rejection(a.use(entry.id, {}, GM.playerId))).toBe('rule_violation');
  });

  it('Graze: nothing to use on a hit', () => {
    const a = arena('greatsword', [15, 3, 3]);
    a.attack();
    const entry = attackEntry(a);
    expect(entry.hit).toBe(true);
    expect(entry.mastery).toBeUndefined();
    expect(rejection(a.use(entry.id))).toBe('rule_violation');
  });

  it('Cleave: a second attack against another creature, without the ability modifier in the damage and without another Cleave', () => {
    // 1º: d20 8 acerta, 1d12 6 (Savage Attacker: 1, fica o 6) +4. 2º: d20 8 acerta, 1d12 6 sem o +4 (o Savage Attacker já foi no turno).
    const a = arena('greataxe', [8, 6, 1]);
    a.attack();
    const first = attackEntry(a);
    expect(first.damage?.total).toBe(10);
    expect(first.mastery).toMatchObject({ property: 'cleave', action: 'cleave' });
    expect(rejection(a.use(first.id))).toBe('rule_violation');
    expect(rejection(a.use(first.id, { targetTokenId: a.goblin1 }))).toBe('rule_violation');
    expect(applied(a.use(first.id, { targetTokenId: a.goblin2 }))).toBe(true);
    const second = attackEntry(a);
    expect(second).toMatchObject({ targetTokenId: a.goblin2, hit: true, masteryOf: first.id, visibility: 'public' });
    expect(second.damage).toMatchObject({ bonus: 0, total: 6 });
    expect(second.mastery).toBeUndefined();
    expect(rejection(a.use(second.id, { targetTokenId: a.goblin1 }))).toBe('rule_violation');
    expect(rejection(a.use(first.id, { targetTokenId: a.goblin2 }))).toBe('rule_violation');
  });

  it('Sap is a reminder on the hit, without a follow-up action', () => {
    const a = arena('longsword', [8, 5]);
    a.attack();
    const entry = attackEntry(a);
    expect(entry.mastery?.property).toBe('sap');
    expect(entry.mastery?.action).toBeUndefined();
    expect(entry.mastery?.notes[0]).toContain('Desvantagem');
    expect(rejection(a.use(entry.id))).toBe('rule_violation');
  });

  it('has no mastery without Weapon Mastery in that weapon, and refuses once the weapon is unequipped', () => {
    const none = arena('battleaxe', [8, 5]);
    none.attack();
    expect(attackEntry(none).mastery).toBeUndefined();

    const a = arena('maul', [8, 3, 3, 5]);
    a.attack();
    const entry = attackEntry(a);
    a.session.handle(ANA.playerId, { kind: 'inventory.update', data: { characterId: a.hero, instanceId: a.weapon, equipped: false } });
    expect(rejection(a.use(entry.id))).toBe('rule_violation');
  });

  it('hides a secret Graze from other players', () => {
    const a = arena('greatsword', [2]);
    a.attack('gm');
    a.use(attackEntry(a).id);
    expect(a.session.viewFor(BRUNO.playerId).chat.at(-1)?.kind).toBe('hidden_roll');
    expect(a.session.viewFor(ANA.playerId).chat.at(-1)?.kind).toBe('mastery_damage');
  });
});

describe('HostSession: combat and initiative', () => {
  const sequence = (values: number[]) => {
    let i = 0;
    return { roll: () => values[i++ % values.length] ?? 1 };
  };
  const fighter = dwarfFighter as { character: { baseScores: SessionCharacter['baseScores']; steps: SessionCharacter['steps'] } };

  /** Thorin (personagem da Ana, iniciativa +1 com Vantagem do Remarkable Athlete), dois Goblin Warriors (+2) e um barril (sem bônus) no mapa. */
  function arena(rolls: number[]) {
    const session = setup({
      rng: sequence(rolls),
      monsterExists: (id) => compendium.creatures.some((c) => c.id === id),
      monsterHpMax: (id) => compendium.creatures.find((c) => c.id === id)?.hp.average,
    });
    session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Caverna', width: 10, height: 10 } });
    const mapId = Object.keys(session.state.maps)[0] ?? '';
    session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Thorin' } });
    const hero = Object.keys(session.state.characters)[0] ?? '';
    const steps = CharacterSchema.shape.steps.parse(fighter.character.steps);
    session.handle(ANA.playerId, { kind: 'character.update', data: { characterId: hero, baseScores: fighter.character.baseScores ?? undefined, steps } });
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Thorin', position: { x: 0, y: 0 }, size: 'medium', characterId: hero } });
    for (const [name, x] of [['Goblin 1', 100], ['Goblin 2', 200]] as const) {
      session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name, position: { x, y: 0 }, size: 'small', monsterId: 'goblin_warrior' } });
    }
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Barril', position: { x: 300, y: 0 }, size: 'medium' } });
    const id = (name: string) => Object.values(session.state.tokens).find((t) => t.name === name)?.id ?? '';
    return { session, thorin: id('Thorin'), goblin1: id('Goblin 1'), goblin2: id('Goblin 2'), barrel: id('Barril') };
  }
  type Arena = ReturnType<typeof arena>;
  const order = (a: Arena) => a.session.state.combat?.combatants.map((c) => a.session.state.tokens[c.tokenId]?.name) ?? [];
  const current = (a: Arena) => {
    const combat = a.session.state.combat;
    return combat ? a.session.state.tokens[combat.combatants[combat.turn]?.tokenId ?? '']?.name : undefined;
  };
  // Thorin max(10, 4)+1 = 11, Goblin 1 15+2 = 17, Goblin 2 9+2 = 11, Barril 3+0 = 3.
  const start = (a: Arena, who = GM.playerId, surprised?: string[]) =>
    a.session.handle(who, { kind: 'combat.start', data: { tokenIds: [a.thorin, a.goblin1, a.goblin2, a.barrel], ...(surprised ? { surprisedTokenIds: surprised } : {}) } });
  const next = (a: Arena, who = GM.playerId) => a.session.handle(who, { kind: 'combat.next', data: {} });

  it('rolls initiative for every token and orders by initiative, then by the modifier', () => {
    const a = arena([10, 4, 15, 9, 3]);
    expect(rejection(start(a, ANA.playerId))).toBe('not_allowed');
    expect(applied(start(a))).toBe(true);
    expect(order(a)).toEqual(['Goblin 1', 'Goblin 2', 'Thorin', 'Barril']);
    expect(a.session.state.combat).toMatchObject({ round: 1, turn: 0 });
    expect(current(a)).toBe('Goblin 1');
    const [started, rolled] = a.session.state.chat.slice(-2);
    expect(started).toMatchObject({ kind: 'combat_event', event: 'started', round: 1 });
    if (rolled?.kind !== 'initiative_roll') throw new Error('sem iniciativa');
    expect(rolled.results.map((r) => [r.name, r.total])).toEqual([
      ['Thorin', 11],
      ['Goblin 1', 17],
      ['Goblin 2', 11],
      ['Barril', 3],
    ]);
    expect(rolled.results[3]?.notes).toContain('Sem ficha nem bloco de monstro: iniciativa +0');
    expect(rejection(start(a))).toBe('rule_violation');
  });

  it('gives Disadvantage to surprised combatants', () => {
    // Goblin 1 surpreso: 15 e 4, fica o 4.
    const a = arena([10, 4, 15, 4, 9, 3]);
    start(a, GM.playerId, [a.goblin1]);
    const rolled = a.session.state.chat.at(-1);
    if (rolled?.kind !== 'initiative_roll') throw new Error('sem iniciativa');
    expect(rolled.results[1]).toMatchObject({ name: 'Goblin 1', mode: 'disadvantage', dice: [15, 4], total: 6 });
    expect(rolled.results[1]?.diceTerms).toEqual([{ sides: 20, count: 2, total: 4, keep: 'kl1',
      results: [{ face: 15, status: 'discarded' }, { face: 4, status: 'kept' }] }]);
    expect(rolled.results[1]?.notes).toContain('Desvantagem: Surpresa');
  });

  it('shows the order to everyone but hides monster initiative values from players', () => {
    const a = arena([10, 4, 15, 9, 3]);
    const outcome = start(a);
    for (const view of [a.session.viewFor(BRUNO.playerId), a.session.viewFor(ANA.playerId)]) {
      expect(view.combat?.combatants.map((c) => c.initiative)).toEqual([null, null, 11, null]);
      const rolled = view.chat.at(-1);
      if (rolled?.kind !== 'initiative_roll') throw new Error('sem iniciativa');
      expect(rolled.results.map((r) => r.name)).toEqual(['Thorin']);
    }
    expect(a.session.viewFor(GM.playerId).combat?.combatants.map((c) => c.initiative)).toEqual([17, 11, 11, 3]);
    if (!outcome.change) throw new Error('sem mudança');
    const op = a.session.patchFor(outcome.change, BRUNO.playerId).ops.find((o) => o.path === '/combat');
    expect(op && 'value' in op ? op.value : undefined).toMatchObject({ combatants: [{ initiative: null }, { initiative: null }, { initiative: 11 }, { initiative: null }] });
  });

  it('passes the turn, starts a new round after the last one, and lets the player pass only their own turn', () => {
    const a = arena([10, 4, 15, 9, 3]);
    start(a);
    next(a);
    expect(rejection(next(a, ANA.playerId))).toBe('not_allowed');
    next(a);
    expect(current(a)).toBe('Thorin');
    expect(rejection(next(a, BRUNO.playerId))).toBe('not_allowed');
    expect(applied(next(a, ANA.playerId))).toBe(true);
    expect(current(a)).toBe('Barril');
    next(a);
    expect(a.session.state.combat).toMatchObject({ round: 2, turn: 0 });
    expect(a.session.state.chat.at(-1)).toMatchObject({ kind: 'combat_event', event: 'round', round: 2 });
    a.session.handle(GM.playerId, { kind: 'combat.previous', data: {} });
    expect(a.session.state.combat).toMatchObject({ round: 1, turn: 3 });
    expect(rejection(a.session.handle(ANA.playerId, { kind: 'combat.previous', data: {} }))).toBe('not_allowed');
  });

  it('restricts action counters to controllers and refreshes them on their own next turn', () => {
    const a = arena([10, 4, 15, 9, 3]);
    start(a);
    const mark = { kind: 'combat.mark', data: { tokenId: a.thorin, resource: 'bonus', spent: true } } as const;
    expect(rejection(a.session.handle(BRUNO.playerId, mark))).toBe('not_allowed');
    expect(applied(a.session.handle(ANA.playerId, mark))).toBe(true);
    next(a);
    expect(a.session.viewFor(BRUNO.playerId).combat?.combatants[2]?.spent?.bonus).toBe(true);
    next(a);
    expect(a.session.state.combat?.combatants[2]?.spent?.bonus).toBeUndefined();
  });

  it('atomically pre-rolls placed members with tracker-only concealment and tokenless events', () => {
    const a = arena([10, 4, 15, 9, 3]);
    const gm = GM.playerId;
    const prepare: Intent = { kind: 'combat.prepare', data: { tokenIds: [a.thorin, a.goblin1], surprisedTokenIds: [a.goblin1], hiddenTokenIds: [a.goblin1], preRoll: true,
      events: [{ name: 'Covil', initiative: 20, hidden: true, duration: 2 }, { name: 'Névoa', initiative: 10, hidden: false, duration: 0 }] } };
    expect(rejection(a.session.handle(ANA.playerId, prepare))).toBe('not_allowed');
    const initial = a.session.state;
    const rev = a.session.rev;
    expect(rejection(a.session.handle(gm, { ...prepare, data: { ...prepare.data, events: [{ name: 'Imagem inválida', initiative: 20, hidden: false, duration: 0, image: 'f'.repeat(64) }] } }))).toBe('rule_violation');
    expect(a.session.state).toEqual(initial);
    expect(a.session.rev).toBe(rev);
    expect(IntentSchema.safeParse({ ...prepare, data: { ...prepare.data, hiddenTokenIds: [a.goblin1, a.goblin1] } }).success).toBe(false);
    const appliedResult = a.session.handle(gm, prepare);
    expect(applied(appliedResult)).toBe(true);
    expect(a.session.rev).toBe(rev + 1);
    const combat = a.session.state.combat;
    expect(combat?.preparing).toBe(true);
    expect(combat?.combatants).toHaveLength(4);
    expect(combat?.combatants.find(c => c.tokenId === a.goblin1)).toMatchObject({ hidden: true, pendingRoll: false, surprised: true });
    expect(combat?.combatants.find(c => c.event?.name === 'Covil')?.event).toMatchObject({ duration: 2, expires: 3 });
    expect(combat?.combatants.filter(c => c.event).every(c => a.session.state.tokens[c.tokenId] === undefined)).toBe(true);
    expect(a.session.state.tokens[a.goblin1]?.hidden).toBe(false);
    const roll = a.session.state.chat.at(-1);
    if (roll?.kind !== 'initiative_roll') throw new Error('Missing pre-roll chat');
    expect(roll.results.find(r => r.tokenId === a.goblin1)?.mode).toBe('disadvantage');
    const playerCombat = a.session.viewFor(ANA.playerId).combat;
    expect(playerCombat?.combatants.map(c => c.event?.name ?? c.tokenId)).not.toContain('Covil');
    expect(playerCombat?.combatants.map(c => c.tokenId)).not.toContain(a.goblin1);
    expect(playerCombat?.combatants.some(c => c.event?.name === 'Névoa')).toBe(true);
    expect(rejection(next(a))).toBe('rule_violation');
    expect(applied(a.session.handle(gm, { kind: 'combat.begin', data: {} }))).toBe(true);
    expect(a.session.state.combat?.preparing).toBe(false);
    expect(SessionStateSchema.safeParse(a.session.state).success).toBe(true);
  });

  it('prepares without firing turn triggers, protects flags and can automatically begin', () => {
    const a = arena([10, 4, 15]);
    const gm = GM.playerId;
    expect(applied(a.session.handle(gm, { kind: 'combat.prepare', data: { tokenIds: [a.thorin, a.goblin1] } }))).toBe(true);
    expect(a.session.state.combat?.preparing).toBe(true);
    expect(rejection(next(a))).toBe('rule_violation');
    a.session.handle(gm, { kind: 'combat.options', data: { autoBegin: true, shareInitiative: true } });
    a.session.handle(ANA.playerId, { kind: 'combat.roll', data: { tokenId: a.thorin } });
    expect(a.session.state.combat?.preparing).toBe(true);
    a.session.handle(gm, { kind: 'combat.reroll', data: { scope: 'npc' } });
    expect(a.session.state.combat?.preparing).toBe(false);
    expect(current(a)).toBe('Goblin 1');
    expect(a.session.viewFor(ANA.playerId).combat?.combatants[0]?.initiative).toBe(17);
    const flag = { kind: 'combat.flag', data: { tokenId: a.goblin1, flag: 'hidden', value: true } } as const;
    expect(rejection(a.session.handle(ANA.playerId, flag))).toBe('not_allowed');
    a.session.handle(gm, flag);
    const player = a.session.viewFor(ANA.playerId);
    expect(player.combat?.hiddenTurn).toBe(true);
    expect(player.tokens[a.goblin1]?.hidden).toBe(false);
    expect(rejection(a.session.handle(ANA.playerId, { kind: 'combat.ping', data: { tokenId: a.goblin1 } }))).toBe('not_allowed');
    a.session.handle(gm, { kind: 'combat.ping', data: { tokenId: a.goblin1 } });
    expect(a.session.viewFor(ANA.playerId).combat?.ping).toBeUndefined();
    a.session.handle(gm, { kind: 'combat.flag', data: { tokenId: a.thorin, flag: 'defeated', value: true } });
    expect(a.session.state.tokens[a.thorin]?.dead).toBe(false);
    a.session.handle(gm, { kind: 'combat.options', data: { hideFirst: true } });
    expect(a.session.viewFor(ANA.playerId).combat?.combatants.map(c => c.tokenId)).toEqual([a.thorin]);
    a.session.handle(gm, { kind: 'combat.round', data: { direction: 1 } });
    expect(a.session.viewFor(ANA.playerId).combat?.round).toBe(2);
  });

  it('reveals NPCs individually at their first turn while owners retain their controls', () => {
    const a = arena([10, 4, 15, 9, 3]);
    start(a);
    a.session.handle(GM.playerId, { kind: 'combat.options', data: { hideFirst: true } });
    const ids = () => a.session.viewFor(ANA.playerId).combat?.combatants.map(c => c.tokenId);
    expect(ids()).toEqual([a.goblin1, a.thorin]);
    next(a);
    expect(ids()).toEqual([a.goblin1, a.goblin2, a.thorin]);
    next(a);
    expect(applied(next(a, ANA.playerId))).toBe(true);
    expect(ids()).toContain(a.barrel);
  });

  it('runs private and permanent event turns without treating them as creatures', () => {
    const a = arena([10, 4, 15, 9, 3]);
    start(a);
    const gm = GM.playerId;
    a.session.handle(gm, { kind: 'combat.add_event', data: { name: 'Eco', initiative: 15, duration: 1, hidden: true } });
    a.session.handle(gm, { kind: 'combat.add_event', data: { name: 'Lava', initiative: 14, duration: 0, hidden: false } });
    expect(current(a)).toBe('Goblin 1');
    expect(applied(next(a))).toBe(true);
    expect(a.session.state.combat?.combatants[1]?.event?.name).toBe('Eco');
    expect(a.session.viewFor(ANA.playerId).combat?.hiddenTurn).toBe(true);
    expect(applied(next(a))).toBe(true);
    expect(a.session.viewFor(ANA.playerId).combat?.combatants[1]?.event?.name).toBe('Lava');
    expect(rejection(next(a, ANA.playerId))).toBe('not_allowed');
    a.session.handle(gm, { kind: 'combat.round', data: { direction: 1 } });
    expect(a.session.state.combat?.combatants.filter(c => c.event).map(c => c.event?.name)).toEqual(['Lava']);
    expect(current(a)).toBe('Goblin 1');
  });

  it('automates NPC defeat, recovery and ending only when enabled', () => {
    const a = arena([10, 4, 15]);
    const gm = GM.playerId;
    a.session.handle(gm, { kind: 'combat.start', data: { tokenIds: [a.thorin, a.goblin1] } });
    a.session.handle(gm, { kind: 'combat.options', data: { autoDefeat: true } });
    const hp = (kind: 'damage' | 'healing') => a.session.handle(gm, { kind: 'hp.change', data: {
      target: { tokenId: a.goblin1 }, change: { kind, amount: 40 },
    } });
    hp('damage');
    expect(a.session.state.combat?.combatants[0]?.defeated).toBe(true);
    hp('healing');
    expect(a.session.state.combat?.combatants[0]?.defeated).toBe(false);
    a.session.handle(gm, { kind: 'combat.options', data: { autoEnd: true } });
    hp('damage');
    expect(a.session.state.combat).toBeNull();
  });

  it('expires events when removing the last turn advances the round', () => {
    const a = arena([10, 4, 15, 9, 3]);
    start(a);
    a.session.handle(GM.playerId, { kind: 'combat.event', data: { name: 'Nevoeiro', duration: 1 } });
    next(a);
    next(a);
    next(a);
    expect(current(a)).toBe('Barril');
    a.session.handle(GM.playerId, { kind: 'combat.remove', data: { tokenId: a.barrel } });
    expect(a.session.state.combat).toMatchObject({ round: 2, events: [] });
  });

  it('lets a controller roll once after reset and keeps private events on the host', () => {
    const a = arena([10, 4, 15, 9, 3, 7, 8]);
    start(a);
    a.session.handle(GM.playerId, { kind: 'combat.reroll', data: { scope: 'reset' } });
    const roll = { kind: 'combat.roll', data: { tokenId: a.thorin } } as const;
    expect(rejection(a.session.handle(BRUNO.playerId, roll))).toBe('not_allowed');
    expect(applied(a.session.handle(ANA.playerId, roll))).toBe(true);
    expect(rejection(a.session.handle(ANA.playerId, roll))).toBe('rule_violation');
    a.session.handle(GM.playerId, { kind: 'combat.event', data: { name: 'Emboscada', duration: 3, hidden: true } });
    expect(a.session.state.combat?.events).toHaveLength(1);
    expect(a.session.viewFor(ANA.playerId).combat?.events).toEqual([]);
  });

  it('keeps the active combatant through drag, reset and NPC rerolls and expires public events', () => {
    const a = arena([10, 4, 15, 9, 3, 7, 8, 9, 10]);
    start(a);
    const actor = current(a);
    const actions = [
      { kind: 'combat.reorder', data: { tokenId: a.barrel, destination: a.goblin1 } },
      { kind: 'combat.reroll', data: { scope: 'reset' } },
      { kind: 'combat.reroll', data: { scope: 'npc' } },
      { kind: 'combat.event', data: { name: 'Chuva', duration: 1 } },
      { kind: 'combat.round', data: { direction: 1 } },
    ] as const;
    for (const action of actions) {
      expect(rejection(a.session.handle(ANA.playerId, action))).toBe('not_allowed');
      expect(applied(a.session.handle(GM.playerId, action))).toBe(true);
      if (action.kind !== 'combat.round') expect(current(a)).toBe(actor);
      if (action.kind === 'combat.reorder') expect(order(a)[0]).toBe('Barril');
      if (action.kind === 'combat.reroll') {
        const entries = a.session.state.combat?.combatants ?? [];
        expect(entries.find(c => c.tokenId === a.thorin)?.initiative).toBe(0);
        expect(entries.every(c => c.initiative === 0)).toBe(action.data.scope === 'reset');
      }
      if (action.kind === 'combat.event') expect(a.session.viewFor(ANA.playerId).combat?.events).toEqual([{ name: 'Chuva', expires: 2 }]);
    }
    expect(a.session.state.combat).toMatchObject({ round: 2, turn: 0, events: [] });
  });

  it('lets the GM override initiative, reordering without changing whose turn it is', () => {
    const a = arena([10, 4, 15, 9, 3]);
    start(a);
    next(a); // vez do Goblin 2
    a.session.handle(GM.playerId, { kind: 'combat.set_initiative', data: { tokenId: a.barrel, initiative: 20 } });
    expect(order(a)).toEqual(['Barril', 'Goblin 1', 'Goblin 2', 'Thorin']);
    expect(current(a)).toBe('Goblin 2');
  });

  it('adds and removes combatants; removing a token from the map takes it out of the combat; the last one out ends it', () => {
    const a = arena([10, 4, 15, 9, 3]);
    a.session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [a.thorin, a.goblin1, a.goblin2] } });
    next(a); // vez do Goblin 2
    expect(rejection(a.session.handle(GM.playerId, { kind: 'combat.add', data: { tokenIds: [a.goblin1] } }))).toBe('rule_violation');
    a.session.handle(GM.playerId, { kind: 'combat.add', data: { tokenIds: [a.barrel] } }); // 3 + 0
    expect(order(a)).toEqual(['Goblin 1', 'Goblin 2', 'Thorin', 'Barril']);
    expect(current(a)).toBe('Goblin 2');
    // Sai quem está na vez: passa ao seguinte.
    a.session.handle(GM.playerId, { kind: 'combat.remove', data: { tokenId: a.goblin2 } });
    expect(current(a)).toBe('Thorin');
    a.session.handle(GM.playerId, { kind: 'token.remove', data: { tokenId: a.goblin1 } });
    expect(order(a)).toEqual(['Thorin', 'Barril']);
    expect(current(a)).toBe('Thorin');
    a.session.handle(GM.playerId, { kind: 'combat.remove', data: { tokenId: a.thorin } });
    a.session.handle(GM.playerId, { kind: 'combat.remove', data: { tokenId: a.barrel } });
    expect(a.session.state.combat).toBeNull();
    expect(a.session.state.chat.at(-1)).toMatchObject({ kind: 'combat_event', event: 'ended' });
  });

  it('ends the combat, and refuses turn intents without one', () => {
    const a = arena([10, 4, 15, 9, 3]);
    expect(rejection(next(a))).toBe('rule_violation');
    expect(rejection(a.session.handle(GM.playerId, { kind: 'combat.end', data: {} }))).toBe('rule_violation');
    start(a);
    expect(rejection(a.session.handle(ANA.playerId, { kind: 'combat.end', data: {} }))).toBe('not_allowed');
    expect(applied(a.session.handle(GM.playerId, { kind: 'combat.end', data: {} }))).toBe(true);
    expect(a.session.state.combat).toBeNull();
    expect(a.session.state.chat.at(-1)).toMatchObject({ kind: 'combat_event', event: 'ended', round: 1 });
  });
});

describe('HostSession: conditions', () => {
  const fighter = dwarfFighter as { character: { baseScores: SessionCharacter['baseScores']; steps: SessionCharacter['steps'] } };

  /** Thorin (anão: imune a nada, Resistência a veneno), seu token, um Skeleton (imune a Envenenado e Exaustão) e um token da Ana sem personagem. */
  function table() {
    const session = setup({
      monsterExists: (id) => compendium.creatures.some((c) => c.id === id),
      monsterHpMax: (id) => compendium.creatures.find((c) => c.id === id)?.hp.average,
    });
    session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Cripta', width: 10, height: 10 } });
    const mapId = Object.keys(session.state.maps)[0] ?? '';
    session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Thorin' } });
    const hero = Object.keys(session.state.characters)[0] ?? '';
    const steps = CharacterSchema.shape.steps.parse(fighter.character.steps);
    session.handle(ANA.playerId, { kind: 'character.update', data: { characterId: hero, baseScores: fighter.character.baseScores ?? undefined, steps } });
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Thorin', position: { x: 0, y: 0 }, size: 'medium', characterId: hero } });
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Skeleton 1', position: { x: 100, y: 0 }, size: 'medium', monsterId: 'skeleton' } });
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Lobo da Ana', position: { x: 200, y: 0 }, size: 'medium', ownerIds: [ANA.playerId] } });
    const id = (name: string) => Object.values(session.state.tokens).find((t) => t.name === name)?.id ?? '';
    return { session, hero, thorin: id('Thorin'), skeleton: id('Skeleton 1'), wolf: id('Lobo da Ana') };
  }
  type Table = ReturnType<typeof table>;
  const add = (t: Table, target: { characterId: string } | { tokenId: string }, condition: 'prone' | 'poisoned' | 'blinded', who = GM.playerId) =>
    t.session.handle(who, { kind: 'condition.add', data: { target, condition } });

  it('stores the conditions of a character token on the character, and logs the change', () => {
    const t = table();
    expect(applied(add(t, { tokenId: t.thorin }, 'prone', ANA.playerId))).toBe(true);
    expect(t.session.state.characters[t.hero]?.conditions).toEqual({ active: [{ condition: 'prone' }], exhaustion: 0 });
    expect(t.session.state.tokens[t.thorin]?.conditions).toEqual({ active: [], exhaustion: 0 });
    expect(t.session.state.chat.at(-1)).toMatchObject({ kind: 'condition_changed', target: { characterId: t.hero }, targetName: 'Thorin', change: { kind: 'added', condition: 'prone' }, notes: [] });
    expect(rejection(add(t, { characterId: t.hero }, 'prone'))).toBe('rule_violation');
    expect(applied(t.session.handle(ANA.playerId, { kind: 'condition.remove', data: { target: { characterId: t.hero }, condition: 'prone' } }))).toBe(true);
    expect(t.session.state.characters[t.hero]?.conditions.active).toEqual([]);
    expect(rejection(t.session.handle(ANA.playerId, { kind: 'condition.remove', data: { target: { characterId: t.hero }, condition: 'prone' } }))).toBe('rule_violation');
  });

  it('lets players change only their own characters and tokens', () => {
    const t = table();
    expect(rejection(add(t, { characterId: t.hero }, 'blinded', BRUNO.playerId))).toBe('not_allowed');
    expect(rejection(add(t, { tokenId: t.thorin }, 'blinded', BRUNO.playerId))).toBe('not_allowed');
    expect(rejection(add(t, { tokenId: t.skeleton }, 'prone', ANA.playerId))).toBe('not_allowed');
    expect(applied(add(t, { tokenId: t.wolf }, 'prone', ANA.playerId))).toBe(true);
    expect(t.session.state.tokens[t.wolf]?.conditions.active).toEqual([{ condition: 'prone' }]);
    expect(applied(add(t, { tokenId: t.skeleton }, 'prone'))).toBe(true);
  });

  it('respects condition immunities, with a GM override that is logged', () => {
    const t = table();
    // Skeleton: imune a Envenenado e a Exaustão.
    const wolfOwnerTry = t.session.handle(ANA.playerId, { kind: 'condition.add', data: { target: { tokenId: t.wolf }, condition: 'poisoned' } });
    expect(applied(wolfOwnerTry)).toBe(true);
    t.session.handle(GM.playerId, { kind: 'token.create', data: { mapId: Object.keys(t.session.state.maps)[0] ?? '', name: 'Skeleton 2', position: { x: 300, y: 0 }, size: 'medium', monsterId: 'skeleton', ownerIds: [ANA.playerId] } });
    const owned = Object.values(t.session.state.tokens).find((x) => x.name === 'Skeleton 2')?.id ?? '';
    expect(rejection(add(t, { tokenId: owned }, 'poisoned', ANA.playerId))).toBe('rule_violation');
    expect(applied(add(t, { tokenId: t.skeleton }, 'poisoned'))).toBe(true);
    expect(t.session.state.chat.at(-1)).toMatchObject({ notes: ['Skeleton 1 é imune a Envenenado (aplicada pelo mestre)'] });
  });

  it('sets exhaustion levels, feeds the sheet and warns about death at level 6', () => {
    const t = table();
    const speed = (): number | undefined => {
      const character = t.session.state.characters[t.hero];
      return character ? characterSheet(character, compendium).sheet?.speed.walk.total : undefined;
    };
    const before = speed() ?? 0;
    expect(applied(t.session.handle(ANA.playerId, { kind: 'exhaustion.set', data: { target: { tokenId: t.thorin }, level: 2 } }))).toBe(true);
    expect(t.session.state.characters[t.hero]?.conditions.exhaustion).toBe(2);
    expect(speed()).toBe(before - 10);
    expect(t.session.state.chat.at(-1)).toMatchObject({ change: { kind: 'exhaustion', from: 0, to: 2 } });
    expect(rejection(t.session.handle(ANA.playerId, { kind: 'exhaustion.set', data: { target: { tokenId: t.thorin }, level: 2 } }))).toBe('rule_violation');
    t.session.handle(GM.playerId, { kind: 'exhaustion.set', data: { target: { characterId: t.hero }, level: 6 } });
    expect(t.session.state.chat.at(-2)).toMatchObject({ notes: ['Exaustão 6: Thorin morre (SRD)'] });
    // No personagem, a morte entra nas Salvaguardas contra a Morte (nota 0044).
    expect(t.session.state.chat.at(-1)).toMatchObject({ kind: 'death_state', cause: 'exhaustion', deathSaves: { dead: true } });
    expect(t.session.state.characters[t.hero]?.deathSaves.dead).toBe(true);
    // Descer o nível de um imune não esbarra na imunidade.
    t.session.handle(GM.playerId, { kind: 'exhaustion.set', data: { target: { tokenId: t.skeleton }, level: 1 } });
    expect(applied(t.session.handle(GM.playerId, { kind: 'exhaustion.set', data: { target: { tokenId: t.skeleton }, level: 0 } }))).toBe(true);
    expect(t.session.state.chat.at(-1)).toMatchObject({ notes: [] });
  });
});

describe('HostSession: condition effects on rolls', () => {
  const sequence = (values: number[]) => {
    let i = 0;
    return { roll: () => values[i++ % values.length] ?? 1 };
  };
  const fighter = dwarfFighter as { character: { baseScores: SessionCharacter['baseScores']; steps: SessionCharacter['steps'] } };

  /** Thorin (espada longa +7) em (0,0), Goblin 1 vizinho (CA 15, ataque +4) e Goblin 2 a 25 ft. */
  function arena(rolls: number[]) {
    const session = setup({
      rng: sequence(rolls),
      itemProblems: () => [],
      monsterExists: (id) => compendium.creatures.some((c) => c.id === id),
      monsterHpMax: (id) => compendium.creatures.find((c) => c.id === id)?.hp.average,
    });
    session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Caverna', width: 10, height: 10 } });
    const mapId = Object.keys(session.state.maps)[0] ?? '';
    session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Thorin' } });
    const hero = Object.keys(session.state.characters)[0] ?? '';
    const steps = CharacterSchema.shape.steps.parse(fighter.character.steps);
    session.handle(ANA.playerId, { kind: 'character.update', data: { characterId: hero, baseScores: fighter.character.baseScores ?? undefined, steps } });
    session.handle(ANA.playerId, { kind: 'inventory.add', data: { characterId: hero, itemId: 'longsword' } });
    const sword = session.state.characters[hero]?.inventory.items.at(-1)?.instanceId ?? '';
    session.handle(ANA.playerId, { kind: 'inventory.update', data: { characterId: hero, instanceId: sword, equipped: true } });
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Thorin', position: { x: 0, y: 0 }, size: 'medium', characterId: hero } });
    for (const [name, x] of [['Goblin 1', 100], ['Goblin 2', 600]] as const) {
      session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name, position: { x, y: 0 }, size: 'small', monsterId: 'goblin_warrior' } });
    }
    const id = (name: string) => Object.values(session.state.tokens).find((t) => t.name === name)?.id ?? '';
    const condition = (tokenId: string, c: 'prone' | 'paralyzed' | 'poisoned') => session.handle(GM.playerId, { kind: 'condition.add', data: { target: { tokenId }, condition: c } });
    const swing = (targetTokenId: string) => session.handle(ANA.playerId, { kind: 'attack.make', data: { attacker: { characterId: hero, instanceId: sword }, targetTokenId, visibility: 'public' } });
    return { session, hero, thorin: id('Thorin'), goblin1: id('Goblin 1'), goblin2: id('Goblin 2'), condition, swing };
  }
  const lastEntry = (session: HostSession) => session.state.chat.at(-1);

  it('attacks a Prone target with Advantage up close and Disadvantage from afar', () => {
    const a = arena([3, 12, 5, 4, 9]);
    a.condition(a.goblin1, 'prone');
    a.condition(a.goblin2, 'prone');
    a.swing(a.goblin1);
    expect(lastEntry(a.session)).toMatchObject({ kind: 'attack_roll', mode: 'advantage', advantage: ['Caído'], dice: [3, 12], natural: 12 });
    a.swing(a.goblin2);
    expect(lastEntry(a.session)).toMatchObject({ kind: 'attack_roll', mode: 'disadvantage', disadvantage: ['Caído'] });
  });

  it('turns a hit against a Paralyzed target within 5 ft into a Critical Hit', () => {
    // Vantagem (Paralisado): 10 e 8, fica o 10 (+7 = 17 contra CA 15); crítico: 2d8 = 4 + 4, +4.
    const a = arena([10, 8, 4, 4]);
    a.condition(a.goblin1, 'paralyzed');
    a.swing(a.goblin1);
    const entry = lastEntry(a.session);
    if (entry?.kind !== 'attack_roll') throw new Error('sem ataque');
    expect(entry).toMatchObject({ mode: 'advantage', natural: 10, hit: true, critical: true });
    expect(entry.notes).toContain('Acerto Crítico: alvo Paralisado a até 5 ft');
    expect(entry.damage?.groups[0]?.dice).toBe('2d8');
  });

  it('applies the conditions and the exhaustion of the attacking monster', () => {
    const a = arena([15, 6, 3]);
    a.condition(a.goblin1, 'poisoned');
    a.session.handle(GM.playerId, { kind: 'exhaustion.set', data: { target: { tokenId: a.goblin1 }, level: 1 } });
    a.session.handle(GM.playerId, { kind: 'attack.make', data: { attacker: { tokenId: a.goblin1, actionId: 'scimitar' }, targetTokenId: a.thorin, visibility: 'public' } });
    expect(lastEntry(a.session)).toMatchObject({ kind: 'attack_roll', mode: 'disadvantage', disadvantage: ['Envenenado'], modifier: 2, dice: [15, 6], natural: 6 });
  });

  it('applies the character own conditions through the sheet', () => {
    const a = arena([15, 6]);
    a.session.handle(ANA.playerId, { kind: 'condition.add', data: { target: { characterId: a.hero }, condition: 'poisoned' } });
    a.swing(a.goblin2);
    expect(lastEntry(a.session)).toMatchObject({ kind: 'attack_roll', mode: 'disadvantage', disadvantage: ['Envenenado'] });
  });

  it('makes a Paralyzed monster fail DEX saves automatically', () => {
    const a = arena([20]);
    a.condition(a.goblin1, 'paralyzed');
    const fire = { custom: { name: 'Fogo', ability: 'dex' as const, dc: 10, damage: [], onSuccess: 'none' as const } };
    a.session.handle(GM.playerId, { kind: 'save.force', data: { source: fire, targetTokenIds: [a.goblin1], visibility: 'public' } });
    const entry = lastEntry(a.session);
    if (entry?.kind !== 'save_roll') throw new Error('sem salvaguarda');
    expect(entry.results[0]).toMatchObject({ natural: 20, success: false });
    expect(entry.results[0]?.notes).toContain('Falha automática (Paralisado)');
  });
});

describe('HostSession: turn-bound durations and timed masteries', () => {
  const sequence = (values: number[]) => {
    let i = 0;
    return { roll: () => values[i++ % values.length] ?? 1 };
  };
  const fighter = dwarfFighter as { character: { baseScores: SessionCharacter['baseScores']; steps: SessionCharacter['steps'] } };
  // Iniciativa: Thorin (Vantagem) 19 e 19 +1 = 20; Goblin 1 5 +2 = 7; Goblin 2 3 +2 = 5. Ordem: Thorin, Goblin 1, Goblin 2.
  const INITIATIVE = [19, 19, 5, 3];

  /** Thorin com maestria em Longsword (Sap), Handaxe (Vex) e Club (Slow), a arma pedida equipada, dois Goblin Warriors vizinhos e o combate começado. */
  function arena(weaponId: string, rolls: number[], startCombat = true) {
    const session = setup({
      rng: sequence([...INITIATIVE, ...rolls]),
      itemProblems: () => [],
      monsterExists: (id) => compendium.creatures.some((c) => c.id === id),
      monsterHpMax: (id) => compendium.creatures.find((c) => c.id === id)?.hp.average,
    });
    session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Caverna', width: 10, height: 10 } });
    const mapId = Object.keys(session.state.maps)[0] ?? '';
    session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Thorin' } });
    const hero = Object.keys(session.state.characters)[0] ?? '';
    const raw = JSON.stringify(fighter.character.steps).replace('["longsword","heavy_crossbow","handaxe"]', '["longsword","handaxe","club"]');
    session.handle(ANA.playerId, { kind: 'character.update', data: { characterId: hero, baseScores: fighter.character.baseScores ?? undefined, steps: CharacterSchema.shape.steps.parse(JSON.parse(raw)) } });
    session.handle(ANA.playerId, { kind: 'inventory.add', data: { characterId: hero, itemId: weaponId } });
    const weapon = session.state.characters[hero]?.inventory.items.at(-1)?.instanceId ?? '';
    session.handle(ANA.playerId, { kind: 'inventory.update', data: { characterId: hero, instanceId: weapon, equipped: true } });
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Thorin', position: { x: 100, y: 100 }, size: 'medium', characterId: hero } });
    for (const [name, x] of [['Goblin 1', 200], ['Goblin 2', 0]] as const) {
      session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name, position: { x, y: 100 }, size: 'small', monsterId: 'goblin_warrior' } });
    }
    const id = (name: string) => Object.values(session.state.tokens).find((t) => t.name === name)?.id ?? '';
    const ids = { thorin: id('Thorin'), goblin1: id('Goblin 1'), goblin2: id('Goblin 2') };
    if (startCombat) session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [ids.thorin, ids.goblin1, ids.goblin2] } });
    const swing = (targetTokenId: string) => session.handle(ANA.playerId, { kind: 'attack.make', data: { attacker: { characterId: hero, instanceId: weapon }, targetTokenId, visibility: 'public' } });
    const next = () => session.handle(GM.playerId, { kind: 'combat.next', data: {} });
    return { session, hero, ...ids, swing, next };
  }
  const attackOf = (session: HostSession) => {
    const entry = [...session.state.chat].reverse().find((e) => e.kind === 'attack_roll');
    if (entry?.kind !== 'attack_roll') throw new Error('sem ataque');
    return entry;
  };

  it('ends a condition at the end of the next turn of the chosen combatant', () => {
    const a = arena('longsword', []);
    const current = () => a.session.state.tokens[a.session.state.combat?.combatants[a.session.state.combat.turn]?.tokenId ?? '']?.name;
    expect(current()).toBe('Thorin');
    a.session.handle(GM.playerId, { kind: 'condition.add', data: { target: { tokenId: a.goblin1 }, condition: 'prone', until: { at: 'turn_end', tokenId: a.thorin } } });
    // É a vez do Thorin: o próximo turno dele é o da rodada 2.
    expect(a.session.state.tokens[a.goblin1]?.conditions.active).toEqual([{ condition: 'prone', until: { at: 'turn_end', tokenId: a.thorin, round: 2 } }]);
    a.next();
    a.next();
    a.next(); // rodada 2, vez do Thorin
    expect(a.session.state.tokens[a.goblin1]?.conditions.active).toHaveLength(1);
    a.next(); // fim do turno do Thorin
    expect(a.session.state.tokens[a.goblin1]?.conditions.active).toEqual([]);
    expect(a.session.state.chat.at(-1)).toMatchObject({ kind: 'condition_changed', change: { kind: 'removed', condition: 'prone' }, notes: ['Fim da duração'] });
  });

  it('refuses a turn duration without combat or for someone outside it', () => {
    const a = arena('longsword', [], false);
    const add = () => a.session.handle(GM.playerId, { kind: 'condition.add', data: { target: { tokenId: a.goblin1 }, condition: 'prone', until: { at: 'turn_start', tokenId: a.thorin } } });
    expect(rejection(add())).toBe('rule_violation');
    a.session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [a.goblin1] } });
    expect(rejection(add())).toBe('rule_violation');
  });

  it('Sap: the target has Disadvantage on its next attack, then the effect is spent', () => {
    // Thorin: d20 15 (+7) acerta, 1d8 5 (Savage Attacker: 1). Goblin 1: Desvantagem, 10 e 4.
    const a = arena('longsword', [15, 5, 1, 10, 4]);
    a.swing(a.goblin1);
    expect(a.session.state.combat?.effects).toHaveLength(1);
    expect(a.session.state.combat?.effects[0]).toMatchObject({ kind: 'sap', sourceTokenId: a.thorin, targetTokenId: a.goblin1, until: { at: 'turn_start', tokenId: a.thorin, round: 2 } });
    expect(attackOf(a.session).mastery?.notes[0]).toContain('Sap: Goblin 1 tem Desvantagem');
    expect(a.session.state.chat.at(-1)).toMatchObject({ kind: 'timed_effect', event: 'started', effect: 'sap', sourceName: 'Thorin', targetName: 'Goblin 1' });
    a.session.handle(GM.playerId, { kind: 'attack.make', data: { attacker: { tokenId: a.goblin1, actionId: 'scimitar' }, targetTokenId: a.thorin, visibility: 'public' } });
    expect(attackOf(a.session)).toMatchObject({ mode: 'disadvantage', disadvantage: ['Sap (Thorin)'], dice: [10, 4] });
    expect(a.session.state.combat?.effects).toEqual([]);
  });

  it('Sap ends at the start of the next turn of the attacker if unused', () => {
    const a = arena('longsword', [15, 5]);
    a.swing(a.goblin1);
    a.next();
    a.next();
    expect(a.session.state.combat?.effects).toHaveLength(1);
    a.next(); // início do turno do Thorin na rodada 2
    expect(a.session.state.combat?.effects).toEqual([]);
    expect(a.session.state.chat.at(-1)).toMatchObject({ kind: 'timed_effect', event: 'ended', effect: 'sap' });
  });

  it('Vex: Advantage on the next attack of the attacker against that target only', () => {
    // 1º: 15 acerta, 1d6 4. 2º contra o Goblin 2: 12 (sem Vex). 3º contra o Goblin 1: 3 e 16 (Vex).
    const a = arena('handaxe', [15, 4, 12, 4, 3, 16, 4]);
    a.swing(a.goblin1);
    expect(a.session.state.combat?.effects.map((e) => e.kind)).toEqual(['vex']);
    a.swing(a.goblin2);
    expect(attackOf(a.session)).toMatchObject({ mode: 'normal', advantage: [] });
    a.swing(a.goblin1);
    expect(attackOf(a.session)).toMatchObject({ mode: 'advantage', advantage: ['Vex'], dice: [3, 16] });
    expect(a.session.state.combat?.effects.some((e) => e.kind === 'vex' && e.targetTokenId === a.goblin1)).toBe(true);
  });

  it('Slow does not stack on the same target, and leaving the combat ends the effects', () => {
    const a = arena('club', [15, 3, 15, 3]);
    a.swing(a.goblin1);
    a.swing(a.goblin1);
    expect(a.session.state.combat?.effects.filter((e) => e.kind === 'slow')).toHaveLength(1);
    a.session.handle(GM.playerId, { kind: 'combat.remove', data: { tokenId: a.goblin1 } });
    expect(a.session.state.combat?.effects).toEqual([]);
    expect(a.session.state.chat.at(-1)).toMatchObject({ kind: 'timed_effect', event: 'ended', effect: 'slow' });
  });

  it('ends every turn duration when the combat ends', () => {
    const a = arena('longsword', [15, 5]);
    a.swing(a.goblin1);
    a.session.handle(GM.playerId, { kind: 'condition.add', data: { target: { characterId: a.hero }, condition: 'restrained', until: { at: 'turn_end', tokenId: a.goblin2 } } });
    a.session.handle(GM.playerId, { kind: 'condition.add', data: { target: { characterId: a.hero }, condition: 'poisoned' } });
    a.session.handle(GM.playerId, { kind: 'combat.end', data: {} });
    expect(a.session.state.characters[a.hero]?.conditions.active).toEqual([{ condition: 'poisoned' }]);
    expect(a.session.state.chat.slice(-3).map((e) => e.kind)).toEqual(['condition_changed', 'timed_effect', 'combat_event']);
  });
});


describe('HostSession: turn and initiative reminders (note 0043)', () => {
  const sequence = (values: number[]) => {
    let i = 0;
    return { roll: () => values[i++ % values.length] ?? 1 };
  };
  const fighter = dwarfFighter as { character: { baseScores: SessionCharacter['baseScores']; steps: SessionCharacter['steps'] } };

  /** Thorin (com os efeitos num ajuste do mestre) e um Goblin Warrior; Thorin rola 19 com Vantagem e vem primeiro. */
  function table(effects: unknown[]) {
    const session = setup({
      rng: sequence([19, 19, 5, 3]),
      itemProblems: () => [],
      monsterExists: (id) => compendium.creatures.some((c) => c.id === id),
      monsterHpMax: (id) => compendium.creatures.find((c) => c.id === id)?.hp.average,
    });
    session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Caverna', width: 10, height: 10 } });
    const mapId = Object.keys(session.state.maps)[0] ?? '';
    session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Thorin' } });
    const hero = Object.keys(session.state.characters)[0] ?? '';
    session.handle(ANA.playerId, {
      kind: 'character.update',
      data: { characterId: hero, baseScores: fighter.character.baseScores ?? undefined, steps: CharacterSchema.shape.steps.parse(fighter.character.steps) },
    });
    const add = session.handle(GM.playerId, { kind: 'adjustment.add', data: { characterId: hero, name: 'Bênção', effects: effects as never } });
    if (!applied(add)) throw new Error('ajuste recusado');
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Thorin', position: { x: 100, y: 100 }, size: 'medium', characterId: hero } });
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Goblin', position: { x: 300, y: 100 }, size: 'small', monsterId: 'goblin_warrior' } });
    const id = (name: string) => Object.values(session.state.tokens).find((t) => t.name === name)?.id ?? '';
    const thorin = id('Thorin');
    const goblin = id('Goblin');
    const max = characterSheet(session.state.characters[hero] as SessionCharacter, compendium).sheet?.hpMax.total ?? 0;
    return {
      session,
      hero,
      thorin,
      goblin,
      max,
      start: (tokenIds = [thorin, goblin]) => session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds } }),
      next: () => session.handle(GM.playerId, { kind: 'combat.next', data: {} }),
      damage: (amount: number) => session.handle(GM.playerId, { kind: 'hp.change', data: { target: { characterId: hero }, change: { kind: 'damage', amount } } }),
      triggers: () => session.state.chat.filter((e) => e.kind === 'turn_trigger'),
    };
  }

  it('posts the initiative reminders after the initiative roll, and the turn start ones for the first combatant', () => {
    const t = table([
      { type: 'reminder', on: 'initiative', note: 'Recupera os usos.' },
      { type: 'reminder', on: 'turn_start', note: 'Pode se dar Inspiração.' },
    ]);
    expect(applied(t.start())).toBe(true);
    const kinds = t.session.state.chat.map((e) => e.kind);
    expect(kinds.indexOf('turn_trigger')).toBeGreaterThan(kinds.indexOf('initiative_roll'));
    expect(t.triggers()).toEqual([
      expect.objectContaining({ on: 'initiative', tokenId: t.thorin, name: 'Thorin', items: [{ source: 'Bênção', text: 'Recupera os usos.' }] }),
      expect.objectContaining({ on: 'turn_start', tokenId: t.thorin, items: [{ source: 'Bênção', text: 'Pode se dar Inspiração.' }] }),
    ]);
    // Goblin (sem ficha) não tem lembretes; a vez dele não gera nada.
    t.next();
    expect(t.triggers()).toHaveLength(2);
    // Rodada 2, vez do Thorin: o lembrete do início do turno volta; o da iniciativa, não.
    t.next();
    expect(t.triggers().map((e) => e.on)).toEqual(['initiative', 'turn_start', 'turn_start']);
    expect(SessionStateSchema.safeParse(t.session.state).success).toBe(true);
  });

  it('posts the initiative reminders of tokens added to a combat in progress', () => {
    const t = table([{ type: 'reminder', on: 'initiative', note: 'Pode trocar a iniciativa.' }]);
    t.start([t.goblin]);
    expect(t.triggers()).toEqual([]);
    t.session.handle(GM.playerId, { kind: 'combat.add', data: { tokenIds: [t.thorin] } });
    expect(t.triggers()).toEqual([expect.objectContaining({ on: 'initiative', tokenId: t.thorin })]);
  });

  it('Heroic Rally: heals 5 + CON at the start of the turn while Bloodied with at least 1 HP', () => {
    const t = table([{ type: 'turn_start_heal', value: 5, ability: 'con', bloodiedOnly: true }]);
    // Não está Sangrando: nada.
    t.damage(1);
    t.start();
    expect(t.triggers()).toEqual([]);
    expect(t.session.state.characters[t.hero]?.hp.damage).toBe(1);
    // Sangrando: CON 16 (+3), recupera 8 no próximo turno dele.
    const half = Math.ceil(t.max / 2);
    t.damage(half);
    t.next();
    t.next();
    expect(t.session.state.characters[t.hero]?.hp.damage).toBe(1 + half - 8);
    expect(t.triggers()).toEqual([expect.objectContaining({ on: 'turn_start', tokenId: t.thorin, items: [{ source: 'Bênção', healed: 8 }] })]);
  });

  it('Heroic Rally: no healing at 0 HP, and only the hit points actually regained', () => {
    const t = table([{ type: 'turn_start_heal', value: 5, ability: 'con', bloodiedOnly: false }]);
    t.damage(3);
    t.start();
    expect(t.session.state.characters[t.hero]?.hp.damage).toBe(0);
    expect(t.triggers()).toEqual([expect.objectContaining({ items: [{ source: 'Bênção', healed: 3 }] })]);

    const dying = table([{ type: 'turn_start_heal', value: 5, ability: 'con', bloodiedOnly: true }]);
    dying.damage(dying.max);
    dying.start();
    expect(dying.session.state.characters[dying.hero]?.hp.damage).toBe(dying.max);
    expect(dying.triggers()).toEqual([]);
  });

  it('turn end reminders see the state after the durations that just ended', () => {
    const effects = [{ type: 'reminder', on: 'turn_end', note: 'Pode encerrar Envenenado.', when: { hasCondition: 'poisoned' } }];
    const t = table(effects);
    t.start();
    t.next();
    // Na vez do Goblin, Envenenado até o fim do próximo turno do Thorin: termina junto, sem lembrete.
    t.session.handle(GM.playerId, { kind: 'condition.add', data: { target: { characterId: t.hero }, condition: 'poisoned', until: { at: 'turn_end', tokenId: t.thorin } } });
    t.next();
    t.next();
    expect(t.session.state.characters[t.hero]?.conditions.active).toEqual([]);
    expect(t.triggers()).toEqual([]);
    // Envenenado sem duração: o lembrete aparece no fim do turno.
    t.session.handle(GM.playerId, { kind: 'condition.add', data: { target: { characterId: t.hero }, condition: 'poisoned' } });
    t.next();
    t.next();
    expect(t.triggers()).toEqual([expect.objectContaining({ on: 'turn_end', tokenId: t.thorin, items: [{ source: 'Bênção', text: 'Pode encerrar Envenenado.' }] })]);
  });
});

describe('HostSession: death saving throws (note 0044)', () => {
  const fighter = dwarfFighter as { character: { baseScores: SessionCharacter['baseScores']; steps: SessionCharacter['steps'] } };
  /** RNG que devolve os valores em ordem e depois 10. */
  const queue = (values: number[]) => ({ roll: () => values.shift() ?? 10 });

  /**
   * Thorin (dwarf-fighter-5) e um Goblin Warrior vizinho. Na iniciativa, Thorin rola 19 e o Goblin 5: com 0 PV o Thorin
   * está Incapacitado, e a Desvantagem anula a Vantagem dele (um dado só).
   */
  function table(rolls: number[] = []) {
    const session = setup({
      rng: queue([19, 5, ...rolls]),
      itemProblems: () => [],
      monsterExists: (id) => compendium.creatures.some((c) => c.id === id),
      monsterHpMax: (id) => compendium.creatures.find((c) => c.id === id)?.hp.average,
    });
    session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Caverna', width: 10, height: 10 } });
    const mapId = Object.keys(session.state.maps)[0] ?? '';
    session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Thorin' } });
    const hero = Object.keys(session.state.characters)[0] ?? '';
    session.handle(ANA.playerId, {
      kind: 'character.update',
      data: { characterId: hero, baseScores: fighter.character.baseScores ?? undefined, steps: CharacterSchema.shape.steps.parse(fighter.character.steps) },
    });
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Thorin', position: { x: 100, y: 100 }, size: 'medium', characterId: hero } });
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Goblin', position: { x: 200, y: 100 }, size: 'small', monsterId: 'goblin_warrior' } });
    const id = (name: string) => Object.values(session.state.tokens).find((t) => t.name === name)?.id ?? '';
    const thorin = id('Thorin');
    const goblin = id('Goblin');
    const max = characterSheet(session.state.characters[hero] as SessionCharacter, compendium).sheet?.hpMax.total ?? 0;
    const character = () => session.state.characters[hero] as SessionCharacter;
    return {
      session,
      hero,
      thorin,
      goblin,
      max,
      character,
      hp: (kind: 'damage' | 'healing', amount: number, who = GM.playerId) => session.handle(who, { kind: 'hp.change', data: { target: { characterId: hero }, change: { kind, amount } } }),
      start: () => session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [thorin, goblin] } }),
      /** Volta à vez do Thorin (passa pelo Goblin). */
      round: () => {
        session.handle(GM.playerId, { kind: 'combat.next', data: {} });
        session.handle(GM.playerId, { kind: 'combat.next', data: {} });
      },
      saves: () => session.state.chat.filter((e) => e.kind === 'death_save'),
    };
  }

  it('dropping to 0 HP makes the character Unconscious; healing ends it and resets the counts', () => {
    const t = table();
    t.hp('damage', t.max);
    expect(t.character().conditions.active).toEqual([{ condition: 'unconscious' }]);
    expect(t.session.state.chat.at(-1)).toMatchObject({ kind: 'condition_changed', change: { kind: 'added', condition: 'unconscious' }, notes: ['Caiu a 0 PV'] });
    t.hp('damage', 1);
    expect(t.character().deathSaves).toEqual({ successes: 0, failures: 1, stable: false, dead: false });
    expect(t.session.state.chat.at(-1)).toMatchObject({ kind: 'death_state', cause: 'damage', notes: ['Dano com 0 PV: uma falha'] });
    t.hp('healing', 5, ANA.playerId);
    expect(t.character().conditions.active).toEqual([]);
    expect(t.character().deathSaves).toEqual({ successes: 0, failures: 0, stable: false, dead: false });
    expect(SessionStateSchema.safeParse(t.session.state).success).toBe(true);
  });

  it('massive damage kills outright', () => {
    const t = table();
    t.hp('damage', t.max * 2);
    expect(t.character().deathSaves.dead).toBe(true);
    expect(t.session.state.chat.at(-1)).toMatchObject({ kind: 'death_state', notes: ['Dano massivo: morte instantânea'] });
  });

  it('the Host rolls the death save at the start of the turn of a dying character', () => {
    // Rodada 1: 12 (sucesso). Rodada 2: 4 (falha).
    const t = table([12, 4]);
    t.hp('damage', t.max);
    t.start();
    expect(t.saves()).toHaveLength(1);
    expect(t.saves()[0]).toMatchObject({ characterId: t.hero, dice: [12], total: 12, outcome: 'success', deathSaves: { successes: 1, failures: 0, stable: false, dead: false } });
    t.round();
    expect(t.saves().at(-1)).toMatchObject({ outcome: 'failure', deathSaves: { successes: 1, failures: 1 } });
    expect(t.character().deathSaves).toEqual({ successes: 1, failures: 1, stable: false, dead: false });
  });

  it('three successes make the character Stable: no more rolls', () => {
    const t = table([15, 15, 15]);
    t.hp('damage', t.max);
    t.start();
    t.round();
    t.round();
    expect(t.character().deathSaves).toEqual({ successes: 0, failures: 0, stable: true, dead: false });
    const last = t.saves().at(-1);
    expect(last?.kind === 'death_save' && last.notes).toContain('Três sucessos: Estável');
    t.round();
    expect(t.saves()).toHaveLength(3);
    // Dano tira o Estável e conta uma falha.
    t.hp('damage', 1);
    expect(t.character().deathSaves).toEqual({ successes: 0, failures: 1, stable: false, dead: false });
  });

  it('a 1 counts two failures; the third failure kills, and the dead are not healed until the GM revives them', () => {
    const t = table([1, 5]);
    t.hp('damage', t.max);
    t.start();
    expect(t.saves().at(-1)).toMatchObject({ outcome: 'two_failures', deathSaves: { failures: 2 } });
    t.round();
    expect(t.character().deathSaves.dead).toBe(true);
    const last = t.saves().at(-1);
    expect(last?.kind === 'death_save' && last.notes).toContain('Três falhas: morto');
    t.round();
    expect(t.saves()).toHaveLength(2);
    expect(rejection(t.hp('healing', 5))).toBe('rule_violation');
    const revive = { kind: 'death.set' as const, data: { characterId: t.hero, deathSaves: { successes: 0, failures: 0, stable: false, dead: false } } };
    expect(rejection(t.session.handle(ANA.playerId, revive))).toBe('not_allowed');
    t.session.handle(GM.playerId, revive);
    expect(t.session.state.chat.at(-1)).toMatchObject({ kind: 'death_state', cause: 'gm' });
    expect(applied(t.hp('healing', 5))).toBe(true);
  });

  it('a 20 regains 1 HP and ends Unconscious', () => {
    const t = table([20]);
    t.hp('damage', t.max);
    t.start();
    expect(t.saves().at(-1)).toMatchObject({ outcome: 'revived', deathSaves: { successes: 0, failures: 0 } });
    expect(t.character().hp.damage).toBe(t.max - 1);
    expect(t.character().conditions.active).toEqual([]);
  });

  it('damage from a Critical Hit at 0 HP counts two failures', () => {
    // Thorin falha a salvaguarda (3); o Goblin vizinho ataca o Thorin Inconsciente (Vantagem; acerto a até 5 ft é crítico).
    const t = table([3, 20, 20, 4, 4]);
    t.hp('damage', t.max);
    t.start();
    t.session.handle(GM.playerId, { kind: 'combat.next', data: {} });
    t.session.handle(GM.playerId, { kind: 'attack.make', data: { attacker: { tokenId: t.goblin, actionId: 'scimitar' }, targetTokenId: t.thorin, visibility: 'public' } });
    const proposalId = Object.keys(t.session.state.proposals)[0] ?? '';
    expect(applied(t.session.handle(GM.playerId, { kind: 'damage.apply', data: { proposalId } }))).toBe(true);
    expect(t.character().deathSaves).toEqual({ successes: 0, failures: 3, stable: false, dead: true });
    expect(t.session.state.chat.at(-1)).toMatchObject({ kind: 'death_state', notes: ['Três falhas: morto'] });
  });

  it('a death save rolled from the sheet counts outside combat, and is refused in combat', () => {
    const t = table();
    t.hp('damage', t.max);
    const rollSave = () => t.session.handle(ANA.playerId, { kind: 'roll.d20', data: { characterId: t.hero, target: { kind: 'death_save' }, visibility: 'public' } });
    // Fora do combate a fila começa nos valores da iniciativa: 19.
    expect(applied(rollSave())).toBe(true);
    expect(t.saves().at(-1)).toMatchObject({ outcome: 'success', deathSaves: { successes: 1 } });
    t.start();
    expect(rejection(rollSave())).toBe('rule_violation');
    // Sem estar morrendo, é uma rolagem comum.
    t.hp('healing', 3);
    expect(applied(rollSave())).toBe(true);
    expect(t.session.state.chat.at(-1)?.kind).toBe('d20_roll');
  });
});

describe('HostSession: concentration (note 0045)', () => {
  const ranger = gnomeRanger as { character: { baseScores: SessionCharacter['baseScores']; steps: SessionCharacter['steps'] } };
  /** RNG que devolve os valores em ordem e depois 10. */
  const queue = (values: number[]) => ({ roll: () => values.shift() ?? 10 });

  /** Ranger de referência da Ana (Hunter's Mark) e, opcionalmente, ajustes do mestre. */
  function table(rolls: number[] = [], effects: unknown[] = []) {
    const session = setup({ rng: queue(rolls), itemProblems: () => [] });
    session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Nim' } });
    const hero = Object.keys(session.state.characters)[0] ?? '';
    session.handle(ANA.playerId, {
      kind: 'character.update',
      data: { characterId: hero, baseScores: ranger.character.baseScores ?? undefined, steps: CharacterSchema.shape.steps.parse(ranger.character.steps) },
    });
    if (effects.length > 0) session.handle(GM.playerId, { kind: 'adjustment.add', data: { characterId: hero, name: 'Bênção', effects: effects as never } });
    const sheet = characterSheet(session.state.characters[hero] as SessionCharacter, compendium).sheet;
    if (!sheet) throw new Error('sem ficha');
    const character = () => session.state.characters[hero] as SessionCharacter;
    return {
      session,
      hero,
      sheet,
      character,
      concentrate: (spellId: string, who = ANA.playerId) => session.handle(who, { kind: 'concentration.set', data: { characterId: hero, spellId } }),
      damage: (amount: number) => session.handle(GM.playerId, { kind: 'hp.change', data: { target: { characterId: hero }, change: { kind: 'damage', amount } } }),
      last: (kind: string) => [...session.state.chat].reverse().find((e) => e.kind === kind),
    };
  }

  it("concentrates on a spell of the sheet that requires Concentration; another one replaces it", () => {
    const t = table();
    const other = t.sheet.spellcasting.concentration.find((id) => id !== 'hunters_mark');
    const plain = [...t.sheet.spellcasting.classes.flatMap((c) => c.spells)].find((id) => !t.sheet.spellcasting.concentration.includes(id));
    if (plain) expect(rejection(t.concentrate(plain))).toBe('rule_violation');
    expect(rejection(t.concentrate('haste'))).toBe('rule_violation');
    expect(rejection(t.concentrate('hunters_mark', BRUNO.playerId))).toBe('not_allowed');
    expect(applied(t.concentrate('hunters_mark'))).toBe(true);
    expect(t.character().concentration).toEqual({ spellId: 'hunters_mark', name: "Hunter's Mark" });
    expect(t.session.state.chat.at(-1)).toMatchObject({ kind: 'concentration', event: 'started', spellName: "Hunter's Mark" });
    expect(rejection(t.concentrate('hunters_mark'))).toBe('rule_violation');
    if (other) {
      t.concentrate(other);
      expect(t.session.state.chat.slice(-2)).toMatchObject([
        { kind: 'concentration', event: 'ended', reason: 'replaced', spellName: "Hunter's Mark" },
        { kind: 'concentration', event: 'started' },
      ]);
    }
    t.session.handle(ANA.playerId, { kind: 'concentration.end', data: { characterId: t.hero } });
    expect(t.character().concentration).toBeNull();
    expect(t.last('concentration')).toMatchObject({ event: 'ended', reason: 'ended' });
    expect(t.last('concentration')).not.toHaveProperty('revealWith');
    expect(rejection(t.session.handle(ANA.playerId, { kind: 'concentration.end', data: { characterId: t.hero } }))).toBe('rule_violation');
    expect(SessionStateSchema.safeParse(t.session.state).success).toBe(true);
  });

  it('damage asks for a Constitution save: DC 10 or half the damage; failing ends the Concentration', () => {
    // 15 passa na CD 10; 2 falha na CD 15 (30 de dano).
    const t = table([15, 2]);
    t.concentrate('hunters_mark');
    t.damage(5);
    expect(t.last('concentration_save')).toMatchObject({ dc: 10, dice: [15], success: true, spellName: "Hunter's Mark" });
    expect(t.character().concentration).not.toBeNull();
    t.damage(30);
    expect(t.last('concentration_save')).toMatchObject({ dc: 15, dice: [2], success: false });
    expect(t.character().concentration).toBeNull();
    const save = t.last('concentration_save');
    if (!save) throw new Error('Missing concentration save');
    const ended = t.last('concentration');
    if (!ended || ended.kind !== 'concentration') throw new Error('Missing concentration end');
    expect(ended).toMatchObject({ event: 'ended', reason: 'failed_save', revealWith: save.id });
    const effect = { kind: 'spell_effect_ended', id: randomUUID(), at: ended.at, authorId: ended.authorId,
      characterId: t.hero, characterName: 'Elara', effectName: 'An effect', reason: 'concentration', revealWith: ended.id } as const;
    const viewer = { playerId: BRUNO.playerId, role: 'player' } as const;
    const project = (end: typeof ended, visible: boolean) =>
      redactEntry(effect, viewer, t.session.state.tokens, () => false, undefined,
        id => id === end.id ? end : visible && id === save.id ? save : undefined);
    expect(project(ended, true)).toMatchObject({ revealWith: ended.id });
    expect(project(ended, false)).not.toHaveProperty('revealWith');
    expect(project({ ...ended, tokenId: randomUUID() }, true)).not.toHaveProperty('revealWith');
  });

  it('dropping to 0 HP (Unconscious) ends it without a save', () => {
    const t = table();
    t.concentrate('hunters_mark');
    t.damage(t.sheet.hpMax.total);
    expect(t.character().conditions.active).toEqual([{ condition: 'unconscious' }]);
    expect(t.character().concentration).toBeNull();
    expect(t.session.state.chat.filter((e) => e.kind === 'concentration_save')).toEqual([]);
    expect(t.last('concentration')).toMatchObject({ event: 'ended', reason: 'incapacitated' });
    // Dano massivo: morto.
    const dead = table();
    dead.concentrate('hunters_mark');
    dead.damage(dead.sheet.hpMax.total * 2);
    expect(dead.last('concentration')).toMatchObject({ event: 'ended', reason: 'dead' });
  });

  it('Incapacitated (or a condition that includes it) and death end it', () => {
    const t = table();
    t.concentrate('hunters_mark');
    t.session.handle(GM.playerId, { kind: 'condition.add', data: { target: { characterId: t.hero }, condition: 'stunned' } });
    expect(t.character().concentration).toBeNull();
    expect(t.last('concentration')).toMatchObject({ event: 'ended', reason: 'incapacitated' });
    expect(rejection(t.concentrate('hunters_mark'))).toBe('rule_violation');
    t.session.handle(GM.playerId, { kind: 'condition.remove', data: { target: { characterId: t.hero }, condition: 'stunned' } });
    t.concentrate('hunters_mark');
    t.session.handle(GM.playerId, { kind: 'exhaustion.set', data: { target: { characterId: t.hero }, level: 6 } });
    expect(t.last('concentration')).toMatchObject({ event: 'ended', reason: 'dead' });
  });

  it('keep_concentration (Relentless Hunter): damage keeps it without a save', () => {
    const t = table([], [{ type: 'keep_concentration', spellId: 'hunters_mark' }]);
    t.concentrate('hunters_mark');
    t.damage(10);
    expect(t.character().concentration).not.toBeNull();
    expect(t.session.state.chat.filter((e) => e.kind === 'concentration_save')).toEqual([]);
    expect(t.session.state.chat.at(-1)).toMatchObject({ kind: 'concentration', event: 'kept' });
  });

  it('advantage to maintain Concentration applies on the save (Eldritch Mind)', () => {
    const t = table([3, 14], [{ type: 'advantage', target: 'save.con', when: { against: { concentration: true } } }]);
    t.concentrate('hunters_mark');
    t.damage(4);
    expect(t.last('concentration_save')).toMatchObject({ mode: 'advantage', dice: [3, 14], success: true, advantage: ['Bênção'],
      diceTerms: [{ sides: 20, count: 2, total: 14, keep: 'kh1', results: [{ face: 3, status: 'discarded' }, { face: 14, status: 'kept' }] }],
    });
  });
});

describe('HostSession: rests and Hit Point Dice (note 0050)', () => {
  const fighter = dwarfFighter as { character: { baseScores: SessionCharacter['baseScores']; steps: SessionCharacter['steps'] } };
  /** RNG que devolve os valores em ordem e depois 10. */
  const queue = (values: number[]) => ({ roll: () => values.shift() ?? 10 });

  /** Thorin (dwarf-fighter-5: 5d10 de vida, CON +3) da Ana, com token num mapa. */
  function table(rolls: number[] = []) {
    const session = setup({ rng: queue(rolls), itemProblems: () => [] });
    session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Caverna', width: 10, height: 10 } });
    const mapId = Object.keys(session.state.maps)[0] ?? '';
    session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Thorin' } });
    const hero = Object.keys(session.state.characters)[0] ?? '';
    session.handle(ANA.playerId, {
      kind: 'character.update',
      data: { characterId: hero, baseScores: fighter.character.baseScores ?? undefined, steps: CharacterSchema.shape.steps.parse(fighter.character.steps) },
    });
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Thorin', position: { x: 100, y: 100 }, size: 'medium', characterId: hero } });
    const thorin = Object.keys(session.state.tokens)[0] ?? '';
    const character = () => session.state.characters[hero] as SessionCharacter;
    return {
      session,
      hero,
      thorin,
      character,
      start: (kind: 'short' | 'long', who = GM.playerId) => session.handle(who, { kind: 'rest.start', data: { kind, characterIds: [hero] } }),
      finish: () => session.handle(GM.playerId, { kind: 'rest.finish', data: {} }),
      spend: (die: 6 | 8 | 10 | 12 = 10) => session.handle(ANA.playerId, { kind: 'hit_dice.spend', data: { characterId: hero, die } }),
      damage: (amount: number) => session.handle(GM.playerId, { kind: 'hp.change', data: { target: { characterId: hero }, change: { kind: 'damage', amount } } }),
    };
  }

  it('only the GM starts a rest, outside combat and with at least 1 HP', () => {
    const t = table();
    expect(rejection(t.start('short', ANA.playerId))).toBe('not_allowed');
    t.session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [t.thorin] } });
    expect(rejection(t.start('short'))).toBe('rule_violation');
    t.session.handle(GM.playerId, { kind: 'combat.end', data: {} });
    t.damage(500);
    expect(rejection(t.start('long'))).toBe('rule_violation');
    t.session.handle(GM.playerId, { kind: 'death.set', data: { characterId: t.hero, deathSaves: { successes: 0, failures: 0, stable: false, dead: false } } });
    t.session.handle(GM.playerId, { kind: 'hp.change', data: { target: { characterId: t.hero }, change: { kind: 'healing', amount: 1 } } });
    expect(applied(t.start('short'))).toBe(true);
    expect(t.session.state.rest).toEqual({ kind: 'short', characterIds: [t.hero] });
    expect(t.session.state.chat.at(-1)).toMatchObject({ kind: 'rest', event: 'started', rest: 'short', characters: [{ characterId: t.hero, name: 'Thorin' }] });
    expect(rejection(t.start('long'))).toBe('rule_violation');
    expect(SessionStateSchema.safeParse(t.session.state).success).toBe(true);
  });

  it('spends Hit Point Dice one by one in a Short Rest: the roll plus CON, at least 1', () => {
    const t = table([7, 1, 4, 4, 4]);
    expect(rejection(t.spend())).toBe('rule_violation');
    t.damage(30);
    t.start('short');
    expect(applied(t.spend())).toBe(true);
    expect(t.session.state.chat.at(-1)).toMatchObject({ kind: 'hit_die', die: 10, roll: 7, conModifier: 3, healed: 10 });
    expect(t.character().hp.damage).toBe(20);
    expect(t.character().hitDiceSpent).toEqual({ '10': 1 });
    t.spend();
    expect(t.session.state.chat.filter((e) => e.kind === 'hit_die').at(-1)).toMatchObject({ roll: 1, healed: 4 });
    expect(rejection(t.spend(8))).toBe('rule_violation');
    t.spend();
    t.spend();
    t.spend();
    expect(t.character().hitDiceSpent).toEqual({ '10': 5 });
    expect(rejection(t.spend())).toBe('rule_violation');
    // O descanso curto não devolve os Dados de Vida.
    t.finish();
    expect(t.session.state.rest).toBeNull();
    expect(t.character().hitDiceSpent).toEqual({ '10': 5 });
    expect(t.session.state.chat.at(-1)).toMatchObject({ kind: 'rest', event: 'finished', rest: 'short' });
  });

  it('only heals and spends a manual Hit Die once, when the owner releases it', () => {
    const t = table([7, 2, 4, 5]);
    t.damage(30);
    t.start('short');
    const requestId = randomUUID();
    const prepare = { kind: 'roll.manual_hit_die_prepare', data: { requestId, characterId: t.hero, die: 10 } } as const;
    const flick = { position: { x: .2, y: .5 }, direction: { x: 1, y: 0 } };
    const rev = t.session.rev;
    expect(rejection(t.session.handle(BRUNO.playerId, prepare))).toBe('not_allowed');
    expect(t.session.handle(ANA.playerId, prepare)).toEqual({ result: { status: 'applied', rev } });
    expect(t.character().hp.damage).toBe(30);
    expect(t.character().hitDiceSpent).toEqual({});
    expect(t.session.state.chat.some(e => e.kind === 'hit_die')).toBe(false);
    expect(applied(t.session.handle(ANA.playerId, { kind: 'roll.manual_cancel', data: { requestId } }))).toBe(true);
    expect(rejection(t.session.handle(ANA.playerId, { kind: 'roll.manual_throw', data: { requestId, flick } }))).toBe('rule_violation');
    const secondId = randomUUID();
    expect(applied(t.session.handle(ANA.playerId, { ...prepare, data: { ...prepare.data, requestId: secondId } }))).toBe(true);
    const launch = { kind: 'roll.manual_throw', data: { requestId: secondId, flick } } as const;
    expect(rejection(t.session.handle(BRUNO.playerId, launch))).toBe('rule_violation');
    expect(applied(t.session.handle(ANA.playerId, launch))).toBe(true);
    expect(rejection(t.session.handle(ANA.playerId, launch))).toBe('rule_violation');
    expect(t.character().hp.damage).toBe(20);
    expect(t.character().hitDiceSpent).toEqual({ '10': 1 });
    expect(t.session.state.chat.at(-1)).toMatchObject({ kind: 'hit_die', roll: 7, healed: 10, sheetLaunch: flick,
      diceTerms: [{ sides: 10, count: 1, results: [{ face: 7 }] }],
    });
    expect(SessionStateSchema.safeParse(t.session.state).success).toBe(true);
  });

  it('rejects a manual Hit Die from an ended rest, even after a new rest starts', () => {
    const t = table([7]);
    t.damage(30);
    t.start('short');
    const requestId = randomUUID();
    expect(applied(t.session.handle(ANA.playerId, { kind: 'roll.manual_hit_die_prepare', data: {
      requestId, characterId: t.hero, die: 10,
    } }))).toBe(true);
    t.finish();
    t.start('short');
    expect(rejection(t.session.handle(ANA.playerId, { kind: 'roll.manual_throw', data: { requestId } }))).toBe('rule_violation');
    expect(t.character().hitDiceSpent).toEqual({});
    expect(t.character().hp.damage).toBe(30);
    expect(applied(t.spend())).toBe(true);
    expect(t.session.state.chat.at(-1)).toMatchObject({ kind: 'hit_die', roll: 7, healed: 10 });
  });

  it('rejects manual Hit Dice when healing becomes fixed or the pool is exhausted', () => {
    const t = table([1]);
    t.damage(30);
    t.start('short');
    const manual = (requestId: string) => ({ kind: 'roll.manual_hit_die_prepare', data: { requestId, characterId: t.hero, die: 10 } } as const);
    const requestId = randomUUID();
    expect(applied(t.session.handle(ANA.playerId, manual(requestId)))).toBe(true);
    expect(applied(t.session.handle(GM.playerId, { kind: 'adjustment.add', data: {
      characterId: t.hero, name: 'Maximum', effects: [{ type: 'hit_die_healing', maximum: true }],
    } }))).toBe(true);
    expect(rejection(t.session.handle(ANA.playerId, { kind: 'roll.manual_throw', data: { requestId } }))).toBe('rule_violation');
    expect(rejection(t.session.handle(ANA.playerId, manual(randomUUID())))).toBe('rule_violation');
    expect(t.character().hitDiceSpent).toEqual({});
    expect(t.character().hp.damage).toBe(30);
    expect(applied(t.spend())).toBe(true);
    expect(t.session.state.chat.at(-1)).toMatchObject({ kind: 'hit_die', roll: 10, fixedMaximum: true });
    const id = t.character().adjustments.find(a => a.name === 'Maximum')?.id;
    if (!id) throw new Error('Missing fixed-healing adjustment');
    expect(applied(t.session.handle(GM.playerId, { kind: 'adjustment.remove', data: { characterId: t.hero, adjustmentId: id } }))).toBe(true);
    const anotherId = randomUUID();
    expect(applied(t.session.handle(ANA.playerId, manual(anotherId)))).toBe(true);
    for (let i = 0; i < 4; i++) expect(applied(t.spend())).toBe(true);
    expect(rejection(t.session.handle(ANA.playerId, { kind: 'roll.manual_throw', data: { requestId: anotherId } }))).toBe('rule_violation');
    expect(t.character().hitDiceSpent).toEqual({ '10': 5 });
    expect(t.session.state.chat.filter(e => e.kind === 'hit_die')).toHaveLength(5);
  });

  it('a Long Rest restores HP and every Hit Point Die and lowers Exhaustion by 1', () => {
    const t = table([5]);
    t.damage(25);
    t.start('short');
    t.spend();
    t.finish();
    t.session.handle(GM.playerId, { kind: 'exhaustion.set', data: { target: { characterId: t.hero }, level: 2 } });
    t.start('long');
    t.finish();
    expect(t.character().hp.damage).toBe(0);
    expect(t.character().hitDiceSpent).toEqual({});
    expect(t.character().conditions.exhaustion).toBe(1);
    const last = t.session.state.chat.at(-1);
    expect(last).toMatchObject({ kind: 'rest', event: 'finished', rest: 'long' });
    expect(last?.kind === 'rest' && last.notes[0]).toBe('Thorin: PV cheios (+17), 1 Dado(s) de Vida, Exaustão 2 → 1');
  });

  it('damage takes the character out of the rest; rolling Initiative interrupts it for everyone', () => {
    const t = table();
    t.start('long');
    t.damage(3);
    expect(t.session.state.rest).toBeNull();
    expect(t.session.state.chat.at(-1)).toMatchObject({ kind: 'rest', event: 'interrupted', notes: ['Sofreu dano: o descanso não vale'] });
    expect(rejection(t.finish())).toBe('rule_violation');

    t.start('short');
    t.session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [t.thorin] } });
    expect(t.session.state.rest).toBeNull();
    expect(t.session.state.chat.find((e) => e.kind === 'rest' && e.event === 'interrupted' && e.notes.includes('Rolaram a iniciativa'))).toBeDefined();
  });

  it('the GM cancels a rest without benefits', () => {
    const t = table();
    t.damage(10);
    t.start('long');
    t.session.handle(GM.playerId, { kind: 'rest.cancel', data: {} });
    expect(t.session.state.rest).toBeNull();
    expect(t.character().hp.damage).toBe(10);
    expect(rejection(t.session.handle(GM.playerId, { kind: 'rest.cancel', data: {} }))).toBe('rule_violation');
  });
});

describe('HostSession: spell slots (note 0051)', () => {
  type Fixture = { character: { baseScores: SessionCharacter['baseScores']; steps: SessionCharacter['steps'] } };

  /** Um conjurador de referência da Ana. */
  function caster(fixture: Fixture) {
    const session = setup({ itemProblems: () => [] });
    session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Conjurador' } });
    const hero = Object.keys(session.state.characters)[0] ?? '';
    session.handle(ANA.playerId, {
      kind: 'character.update',
      data: { characterId: hero, baseScores: fixture.character.baseScores ?? undefined, steps: CharacterSchema.shape.steps.parse(fixture.character.steps) },
    });
    const sheet = characterSheet(session.state.characters[hero] as SessionCharacter, compendium).sheet;
    if (!sheet) throw new Error('sem ficha');
    const slot = (kind: 'spell_slot.spend' | 'spell_slot.restore', s: { level: number } | 'pact', who = ANA.playerId) =>
      session.handle(who, { kind, data: { characterId: hero, slot: s } });
    const rest = (kind: 'short' | 'long') => {
      session.handle(GM.playerId, { kind: 'rest.start', data: { kind, characterIds: [hero] } });
      session.handle(GM.playerId, { kind: 'rest.finish', data: {} });
    };
    return { session, hero, sheet, slot, rest, spent: () => (session.state.characters[hero] as SessionCharacter).spellSlotsSpent };
  }

  it('spends and restores slots of each level, as the sheet allows', () => {
    const w = caster(elfWizard as Fixture);
    const first = w.sheet.spellcasting.slots[0] ?? 0;
    expect(first).toBeGreaterThan(0);
    expect(applied(w.slot('spell_slot.spend', { level: 1 }))).toBe(true);
    expect(w.spent()).toEqual({ byLevel: { '1': 1 }, pact: 0 });
    expect(w.session.state.chat.at(-1)).toMatchObject({ kind: 'spell_slot', event: 'spent', slot: { level: 1 }, available: first - 1, total: first });
    for (let i = 1; i < first; i++) w.slot('spell_slot.spend', { level: 1 });
    expect(rejection(w.slot('spell_slot.spend', { level: 1 }))).toBe('rule_violation');
    expect(rejection(w.slot('spell_slot.spend', { level: 9 }))).toBe('rule_violation');
    expect(rejection(w.slot('spell_slot.spend', 'pact'))).toBe('rule_violation');
    expect(rejection(w.slot('spell_slot.spend', { level: 2 }, BRUNO.playerId))).toBe('not_allowed');
    w.slot('spell_slot.restore', { level: 1 });
    expect(w.spent()).toEqual({ byLevel: { '1': first - 1 }, pact: 0 });
    expect(rejection(w.slot('spell_slot.restore', { level: 2 }))).toBe('rule_violation');
    expect(SessionStateSchema.safeParse(w.session.state).success).toBe(true);
  });

  it('a Long Rest restores every slot; a Short Rest does not', () => {
    const w = caster(elfWizard as Fixture);
    w.slot('spell_slot.spend', { level: 1 });
    w.slot('spell_slot.spend', { level: 2 });
    w.rest('short');
    expect(w.spent()).toEqual({ byLevel: { '1': 1, '2': 1 }, pact: 0 });
    w.rest('long');
    expect(w.spent()).toEqual({ byLevel: {}, pact: 0 });
    const last = w.session.state.chat.at(-1);
    expect(last?.kind === 'rest' && last.notes.join(' ')).toContain('2 espaço(s) de magia');
  });

  it('Pact Magic slots come back on a Short Rest', () => {
    const k = caster(goliathWarlock as Fixture);
    const pact = k.sheet.spellcasting.pactSlots;
    expect(pact?.count).toBeGreaterThan(0);
    expect(applied(k.slot('spell_slot.spend', 'pact'))).toBe(true);
    expect(k.session.state.chat.at(-1)).toMatchObject({ kind: 'spell_slot', slot: 'pact', total: pact?.count });
    expect(rejection(k.slot('spell_slot.spend', { level: 1 }))).toBe('rule_violation');
    k.rest('short');
    expect(k.spent()).toEqual({ byLevel: {}, pact: 0 });
  });
});

describe('HostSession: class and species resources (note 0052)', () => {
  type Fixture = { character: { baseScores: SessionCharacter['baseScores']; steps: SessionCharacter['steps'] } };

  function hero(fixture: Fixture) {
    const session = setup({ itemProblems: () => [] });
    session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Herói' } });
    const id = Object.keys(session.state.characters)[0] ?? '';
    session.handle(ANA.playerId, {
      kind: 'character.update',
      data: { characterId: id, baseScores: fixture.character.baseScores ?? undefined, steps: CharacterSchema.shape.steps.parse(fixture.character.steps) },
    });
    const use = (kind: 'resource.spend' | 'resource.restore', resourceId: string, amount?: number, who = ANA.playerId) =>
      session.handle(who, { kind, data: { characterId: id, resourceId, ...(amount !== undefined ? { amount } : {}) } });
    const rest = (kind: 'short' | 'long') => {
      session.handle(GM.playerId, { kind: 'rest.start', data: { kind, characterIds: [id] } });
      session.handle(GM.playerId, { kind: 'rest.finish', data: {} });
    };
    return { session, use, rest, spent: () => (session.state.characters[id] as SessionCharacter).resourcesSpent };
  }

  it('spends and restores uses of a resource of the sheet', () => {
    const b = hero(orcBarbarian as Fixture);
    expect(applied(b.use('resource.spend', 'rage'))).toBe(true);
    expect(b.spent()).toEqual({ rage: 1 });
    expect(b.session.state.chat.at(-1)).toMatchObject({ kind: 'resource', resourceName: 'Rage', event: 'spent', amount: 1, available: 2, max: 3 });
    expect(rejection(b.use('resource.spend', 'rage', 3))).toBe('rule_violation');
    expect(rejection(b.use('resource.spend', 'lay_on_hands'))).toBe('rule_violation');
    expect(rejection(b.use('resource.spend', 'rage', 1, BRUNO.playerId))).toBe('not_allowed');
    expect(rejection(b.use('resource.restore', 'rage', 2))).toBe('rule_violation');
    b.use('resource.restore', 'rage');
    expect(b.spent()).toEqual({});
    expect(SessionStateSchema.safeParse(b.session.state).success).toBe(true);
  });

  it('a Short Rest returns one Rage use; a Long Rest returns all', () => {
    const b = hero(orcBarbarian as Fixture);
    b.use('resource.spend', 'rage', 3);
    b.use('resource.spend', 'relentless_endurance');
    b.use('resource.spend', 'adrenaline_rush', 2);
    b.rest('short');
    // Rage volta 1; Adrenaline Rush (curto) volta toda; Relentless Endurance (longo) não volta.
    expect(b.spent()).toEqual({ rage: 2, relentless_endurance: 1 });
    const notes = b.session.state.chat.at(-1);
    expect(notes?.kind === 'rest' && notes.notes.join(' ')).toContain('Rage +1');
    b.rest('long');
    expect(b.spent()).toEqual({});
  });

  it('spends a pool in amounts: Lay On Hands (5 × Paladin level)', () => {
    const p = hero(dragonbornPaladin as Fixture);
    const sheet = characterSheet(p.session.state.characters[Object.keys(p.session.state.characters)[0] ?? ''] as SessionCharacter, compendium).sheet;
    const pool = sheet?.resources.find((r) => r.id === 'lay_on_hands');
    expect(pool?.max).toBe(30);
    p.use('resource.spend', 'lay_on_hands', 12);
    expect(p.session.state.chat.at(-1)).toMatchObject({ kind: 'resource', amount: 12, available: 18, max: 30 });
    p.rest('short');
    expect(p.spent()).toEqual({ lay_on_hands: 12 });
    p.rest('long');
    expect(p.spent()).toEqual({});
  });
});

describe('HostSession: casting spells (note 0053)', () => {
  type Fixture = { character: { baseScores: SessionCharacter['baseScores']; steps: SessionCharacter['steps'] } };

  function wizard() {
    const session = setup({ itemProblems: () => [] });
    session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Elara' } });
    const id = Object.keys(session.state.characters)[0] ?? '';
    const fixture = elfWizard as Fixture;
    session.handle(ANA.playerId, {
      kind: 'character.update',
      data: { characterId: id, baseScores: fixture.character.baseScores ?? undefined, steps: CharacterSchema.shape.steps.parse(fixture.character.steps) },
    });
    const cast = (spellId: string, using: { slot: { level: number } | 'pact' } | 'free' | 'ritual', who = ANA.playerId) =>
      session.handle(who, { kind: 'spell.cast', data: { characterId: id, spellId, using } });
    const character = () => session.state.characters[id] as SessionCharacter;
    return { session, id, cast, character, last: (kind: string) => [...session.state.chat].reverse().find((e) => e.kind === kind) };
  }

  it('casts a cantrip for free and a leveled spell with a slot, the cost in the same chat entry', () => {
    const w = wizard();
    expect(applied(w.cast('fire_bolt', 'free'))).toBe(true);
    // Elara é Evoker: o Potent Cantrip dá metade do dano no erro do truque (nota 0103).
    expect(w.session.state.chat.at(-1)).toMatchObject({
      kind: 'spell_cast',
      spellName: 'Fire Bolt',
      level: 0,
      using: 'free',
      concentration: false,
      notes: ['Potent Cantrip (Evoker): metade do dano no erro ou no sucesso da salvaguarda, sem outro efeito'],
      effect: { parts: [{ kind: 'attack', onMiss: 'half' }] },
    });
    expect(w.character().spellSlotsSpent).toEqual({ byLevel: {}, pact: 0 });
    expect(applied(w.cast('magic_missile', { slot: { level: 1 } }))).toBe(true);
    expect(w.character().spellSlotsSpent).toEqual({ byLevel: { '1': 1 }, pact: 0 });
    expect(w.session.state.chat.at(-1)).toMatchObject({ kind: 'spell_cast', spellName: 'Magic Missile', using: { slot: { level: 1 } }, notes: ['Espaço de 1º círculo: 3/4'] });
    expect(w.session.state.chat.some((e) => e.kind === 'spell_slot')).toBe(false);
    // Em círculo maior.
    w.cast('magic_missile', { slot: { level: 2 } });
    expect(w.last('spell_cast')).toMatchObject({ notes: ['Espaço de 2º círculo: 2/3', 'Conjurada em círculo maior (2º)'] });
    expect(SessionStateSchema.safeParse(w.session.state).success).toBe(true);
  });

  it('refuses the wrong way to cast, a slot too low and unknown spells', () => {
    const w = wizard();
    expect(rejection(w.cast('magic_missile', 'free'))).toBe('rule_violation');
    expect(rejection(w.cast('fire_bolt', { slot: { level: 1 } }))).toBe('rule_violation');
    expect(rejection(w.cast('fly', { slot: { level: 2 } }))).toBe('rule_violation');
    expect(rejection(w.cast('fire_bolt', 'ritual'))).toBe('rule_violation');
    expect(rejection(w.cast('cure_wounds', { slot: { level: 1 } }))).toBe('rule_violation');
    expect(rejection(w.cast('fire_bolt', 'free', BRUNO.playerId))).toBe('not_allowed');
    expect(w.session.state.chat).toEqual([]);
  });

  it('a Concentration spell becomes the Concentration; recasting replaces it', () => {
    const w = wizard();
    w.cast('fly', { slot: { level: 3 } });
    expect(w.character().concentration).toMatchObject({ spellId: 'fly', name: 'Fly', castingId: expect.any(String) as unknown });
    const firstCastingId = w.character().concentration?.castingId;
    expect(w.last('concentration')).toMatchObject({ event: 'started', spellName: 'Fly' });
    w.cast('fly', { slot: { level: 3 } });
    expect(w.session.state.chat.filter((e) => e.kind === 'concentration')).toHaveLength(3);
    expect(w.character().concentration?.castingId).not.toBe(firstCastingId);
    w.cast('greater_invisibility', { slot: { level: 4 } });
    expect(w.character().concentration?.spellId).toBe('greater_invisibility');
    expect(w.session.state.chat.filter((e) => e.kind === 'concentration').at(-2)).toMatchObject({ event: 'ended', reason: 'replaced' });
  });

  it('uses the Fly spell’s granted speed only while Concentration is active', () => {
    const w = wizard();
    expect(applied(w.session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Vale', width: 10, height: 10 } }))).toBe(true);
    const mapId = w.session.state.activeMapId;
    if (!mapId) throw new Error('expected map');
    expect(applied(w.session.handle(GM.playerId, {
      kind: 'token.create',
      data: { mapId, name: 'Elara', position: { x: 100, y: 100 }, size: 'medium', characterId: w.id, ownerIds: [ANA.playerId] },
    }))).toBe(true);
    const [tokenId] = Object.keys(w.session.state.tokens);
    if (!tokenId) throw new Error('expected token');
    expect(applied(w.cast('fly', { slot: { level: 3 } }))).toBe(true);
    const entryId = w.last('spell_cast')?.id;
    if (!entryId) throw new Error('expected spell cast');
    expect(applied(w.session.handle(ANA.playerId, { kind: 'spell.effect', data: { entryId, part: 0, targetTokenIds: [tokenId] } }))).toBe(true);
    expect(applied(w.session.handle(ANA.playerId, { kind: 'token.update', data: { tokenId, elevation: 5, elevationMode: 'fly' } }))).toBe(true);
    expect(w.session.state.tokens[tokenId]?.elevation).toBe(5);
    expect(applied(w.session.handle(ANA.playerId, { kind: 'concentration.end', data: { characterId: w.id } }))).toBe(true);
    expect(rejection(w.session.handle(ANA.playerId, { kind: 'token.update', data: { tokenId, elevation: 10, elevationMode: 'fly' } }))).toBe('rule_violation');
    expect(w.session.state.tokens[tokenId]?.elevation).toBe(5);
  });

  it('a spell granted once per Long Rest is cast for free from its use, and rituals need no slot', () => {
    const w = wizard();
    expect(applied(w.cast('misty_step', 'free'))).toBe(true);
    expect(w.character().resourcesSpent).toEqual({ spell_misty_step: 1 });
    expect(w.last('spell_cast')).toMatchObject({ notes: ['Uso de Misty Step: 0/1'] });
    expect(rejection(w.cast('misty_step', 'free'))).toBe('rule_violation');
    // Também pelo grimório, com espaço.
    expect(applied(w.cast('misty_step', { slot: { level: 2 } }))).toBe(true);
    expect(applied(w.cast('detect_magic', 'ritual'))).toBe(true);
    expect(w.last('spell_cast')).toMatchObject({ using: 'ritual', notes: ['Ritual: sem espaço, 10 minutos a mais'] });
  });

  it('casting a spell other than a cantrip interrupts the rest of the caster', () => {
    const w = wizard();
    w.session.handle(GM.playerId, { kind: 'rest.start', data: { kind: 'short', characterIds: [w.id] } });
    w.cast('fire_bolt', 'free');
    expect(w.session.state.rest).not.toBeNull();
    w.cast('magic_missile', { slot: { level: 1 } });
    expect(w.session.state.rest).toBeNull();
    expect(w.last('rest')).toMatchObject({ event: 'interrupted', notes: ['Conjurou uma magia: o descanso não vale'] });
  });
});

describe('HostSession: structured spell effects (note 0055)', () => {
  type Fixture = { character: { baseScores: SessionCharacter['baseScores']; steps: SessionCharacter['steps'] } };
  const sequence = (values: number[]) => {
    let i = 0;
    return { roll: () => values[i++ % values.length] ?? 1 };
  };

  /** Elara (maga elfa 7: INT +4, CD 15, ataque +7) e dois Goblin Warriors (CA 15, DES +2) no mapa. */
  function arena(rolls: number[]) {
    const session = setup({
      rng: sequence(rolls),
      itemProblems: () => [],
      monsterExists: (id) => compendium.creatures.some((c) => c.id === id),
      monsterHpMax: (id) => compendium.creatures.find((c) => c.id === id)?.hp.average,
    });
    session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Caverna', width: 10, height: 10 } });
    const mapId = Object.keys(session.state.maps)[0] ?? '';
    session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Elara' } });
    const id = Object.keys(session.state.characters)[0] ?? '';
    const fixture = elfWizard as Fixture;
    session.handle(ANA.playerId, {
      kind: 'character.update',
      data: { characterId: id, baseScores: fixture.character.baseScores ?? undefined, steps: CharacterSchema.shape.steps.parse(fixture.character.steps) },
    });
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Elara', position: { x: 0, y: 0 }, size: 'medium', characterId: id, ownerIds: [ANA.playerId] } });
    for (const name of ['Goblin 1', 'Goblin 2']) {
      session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name, position: { x: 600, y: 0 }, size: 'small', monsterId: 'goblin_warrior' } });
    }
    const token = (name: string) => Object.values(session.state.tokens).find((t) => t.name === name)?.id ?? '';
    const cast = (spellId: string, using: { slot: { level: number } } | 'free') => {
      const outcome = session.handle(ANA.playerId, { kind: 'spell.cast', data: { characterId: id, spellId, using } });
      const entry = [...session.state.chat].reverse().find((e) => e.kind === 'spell_cast');
      return { outcome, entryId: entry?.id ?? '' };
    };
    const use = (entryId: string, targetTokenIds: string[], extra: { part?: number; damageType?: 'fire' | 'cold'; advantage?: boolean } = {}, who = ANA.playerId) =>
      session.handle(who, {
        kind: 'spell.effect',
        data: {
          entryId,
          part: extra.part ?? 0,
          targetTokenIds,
          ...(extra.damageType ? { damageType: extra.damageType } : {}),
          ...(extra.advantage !== undefined ? { advantage: extra.advantage } : {}),
        },
      });
    return { session, id, cast, use, goblin1: token('Goblin 1'), goblin2: token('Goblin 2') };
  }

  it('casts and rolls an attack with declared advantage in one accepted intent', () => {
    const a = arena([4, 15, 6, 4]);
    expect(applied(a.session.handle(ANA.playerId, { kind: 'spell.cast', data: {
      characterId: a.id, spellId: 'fire_bolt', using: 'free',
      effects: [{ part: 0, targetTokenIds: [a.goblin1], advantage: true }],
    } }))).toBe(true);
    const entry = a.session.state.chat.find(e => e.kind === 'spell_cast');
    expect(entry).toBeDefined();
    expect(a.session.state.chat.at(-1)).toMatchObject({
      kind: 'attack_roll', mode: 'advantage', targetTokenId: a.goblin1, hit: true,
      spellOf: { entryId: entry?.id, part: 0 },
    });
    expect(Object.keys(a.session.state.proposals)).toHaveLength(1);
    expect(rejection(a.use(entry?.id ?? '', [a.goblin2]))).toBe('rule_violation');
    expect(SessionStateSchema.safeParse(a.session.state).success).toBe(true);
  });

  it('spends a leveled slot once and rolls every configured projectile', () => {
    const a = arena([2, 3, 4]);
    expect(applied(a.session.handle(ANA.playerId, { kind: 'spell.cast', data: {
      characterId: a.id, spellId: 'magic_missile', using: { slot: { level: 1 } },
      effects: [{ part: 0, targetTokenIds: [a.goblin1, a.goblin1, a.goblin2] }],
    } }))).toBe(true);
    expect(a.session.state.characters[a.id]?.spellSlotsSpent).toEqual({ byLevel: { '1': 1 }, pact: 0 });
    expect(a.session.state.chat.at(-1)).toMatchObject({ kind: 'spell_damage', results: [
      { targetTokenId: a.goblin1, total: 3 }, { targetTokenId: a.goblin1, total: 4 }, { targetTokenId: a.goblin2, total: 5 },
    ] });
  });

  it('rejects an invalid combined cast without spending slots or publishing chat entries', () => {
    const a = arena([3]);
    const before = a.session.state;
    const outcome = a.session.handle(ANA.playerId, { kind: 'spell.cast', data: {
      characterId: a.id, spellId: 'magic_missile', using: { slot: { level: 1 } },
      effects: [{ part: 0, targetTokenIds: [a.goblin1, a.goblin1, a.goblin1, a.goblin2] }],
    } });
    expect(rejection(outcome)).toBe('rule_violation');
    expect(a.session.state).toEqual(before);
  });

  it('rejects immediate retaliation and still allows Fire Shield to be cast for later use', () => {
    const a = arena([4, 4]);
    const before = a.session.state;
    expect(rejection(a.session.handle(ANA.playerId, { kind: 'spell.cast', data: {
      characterId: a.id, spellId: 'fire_shield', using: { slot: { level: 4 } },
      effects: [{ part: 0, targetTokenIds: [a.goblin1], damageType: 'cold' }],
    } }))).toBe('rule_violation');
    expect(a.session.state).toEqual(before);
    const { outcome, entryId } = a.cast('fire_shield', { slot: { level: 4 } });
    expect(applied(outcome)).toBe(true);
    expect(a.session.state.chat.at(-1)).toMatchObject({ kind: 'spell_cast', spellId: 'fire_shield' });
    expect(applied(a.use(entryId, [a.goblin1], { damageType: 'cold' }))).toBe(true);
  });

  it('the cast records the caster DC, attack bonus and the parts at the slot and character level', () => {
    const a = arena([10]);
    const { entryId } = a.cast('fire_bolt', 'free');
    const entry = a.session.state.chat.find((e) => e.id === entryId);
    // Nível 7: o truque rola 2d10.
    expect(entry).toMatchObject({
      kind: 'spell_cast',
      effect: { spellId: 'fire_bolt', ability: 'int', saveDc: 15, attackBonus: 7, parts: [{ kind: 'attack', attackKind: 'ranged', count: 1, damage: [{ dice: '2d10', type: 'fire' }] }] },
    });
    a.cast('fireball', { slot: { level: 4 } });
    expect(a.session.state.chat.at(-1)).toMatchObject({ effect: { parts: [{ kind: 'save', ability: 'dex', onSuccess: 'half', damage: [{ dice: '9d6', type: 'fire' }] }] } });
    a.cast('light', 'free');
    expect(a.session.state.chat.at(-1)).not.toHaveProperty('effect');
    expect(SessionStateSchema.safeParse(a.session.state).success).toBe(true);
  });

  it('a spell attack rolls against the AC and proposes the damage; an instantaneous part is used once', () => {
    // d20 = 10 (+7 = 17 contra CA 15); 2d10 = 6 + 4.
    const a = arena([10, 6, 4]);
    const { entryId } = a.cast('fire_bolt', 'free');
    expect(applied(a.use(entryId, [a.goblin1]))).toBe(true);
    const attack = a.session.state.chat.at(-1);
    expect(attack).toMatchObject({ kind: 'attack_roll', attackerName: 'Elara', label: 'Fire Bolt', targetName: 'Goblin 1', total: 17, hit: true, spellOf: { entryId, part: 0 } });
    if (attack?.kind !== 'attack_roll') throw new Error('sem ataque');
    expect(attack.damage).toMatchObject({ total: 10, groups: [{ dice: '2d10', type: 'fire' }] });
    expect(a.session.state.proposals[attack.damage?.proposalId ?? '']).toMatchObject({ targetTokenId: a.goblin1, amount: 10 });
    expect(rejection(a.use(entryId, [a.goblin2]))).toBe('rule_violation');
  });

  it('Scorching Ray makes one attack per ray, at most the rays of the slot, repeating targets', () => {
    const a = arena([15, 1, 1, 1, 1]);
    const { entryId } = a.cast('scorching_ray', { slot: { level: 3 } });
    const many = Array.from({ length: 5 }, () => a.goblin1);
    expect(rejection(a.use(entryId, many))).toBe('rule_violation');
    expect(applied(a.use(entryId, [a.goblin1, a.goblin1, a.goblin2]))).toBe(true);
    const attacks = a.session.state.chat.flatMap((e) => (e.kind === 'attack_roll' ? [e.targetName] : []));
    expect(attacks).toEqual(['Goblin 1', 'Goblin 1', 'Goblin 2']);
  });

  it('Fireball: one damage roll, a Dexterity save per target against the caster DC, half on a success', () => {
    // 9d6 (espaço de 4º) = 9 × 3 = 27; Goblin 1 tira 5 (+2 = 7, falha), Goblin 2 tira 18 (+2 = 20, sucesso).
    const a = arena([3, 3, 3, 3, 3, 3, 3, 3, 3, 5, 18]);
    const { entryId } = a.cast('fireball', { slot: { level: 4 } });
    expect(rejection(a.use(entryId, [a.goblin1, a.goblin1]))).toBe('rule_violation');
    expect(applied(a.use(entryId, [a.goblin1, a.goblin2]))).toBe(true);
    const save = a.session.state.chat.at(-1);
    expect(save).toMatchObject({ kind: 'save_roll', actorName: 'Elara', label: 'Fireball', ability: 'dex', dc: 15, spellOf: { entryId, part: 0 } });
    if (save?.kind !== 'save_roll') throw new Error('sem salvaguarda');
    expect(save.damage?.groups[0]?.diceTerms).toMatchObject([{ sides: 6, count: 9, total: 27 }]);
    expect(save.results.map((r) => [r.success, r.damage?.total])).toEqual([
      [false, 27],
      [true, 13],
    ]);
    expect(Object.values(a.session.state.proposals).map((p) => p.amount)).toEqual([27, 13]);
  });

  it('Magic Missile rolls each dart against its target, without attack or save', () => {
    const a = arena([2, 3, 4]);
    const { entryId } = a.cast('magic_missile', { slot: { level: 1 } });
    expect(rejection(a.use(entryId, [a.goblin1, a.goblin1, a.goblin1, a.goblin2]))).toBe('rule_violation');
    expect(applied(a.use(entryId, [a.goblin1, a.goblin1, a.goblin2]))).toBe(true);
    const entry = a.session.state.chat.at(-1);
    expect(entry).toMatchObject({ kind: 'spell_damage', casterName: 'Elara', label: 'Magic Missile', spellOf: { entryId, part: 0 } });
    if (entry?.kind !== 'spell_damage') throw new Error('sem dano');
    expect(entry.results.map(r => r.groups[0]?.diceTerms?.[0]?.total)).toEqual([2, 3, 4]);
    expect(entry.results.map((r) => [r.targetName, r.total])).toEqual([
      ['Goblin 1', 3],
      ['Goblin 1', 4],
      ['Goblin 2', 5],
    ]);
    expect(Object.keys(a.session.state.proposals)).toHaveLength(3);
    expect(SessionStateSchema.safeParse(a.session.state).success).toBe(true);
  });

  it('a damage type choice is required when the spell leaves it open, and a lasting spell can be used again', () => {
    const a = arena([4, 4]);
    const { entryId } = a.cast('fire_shield', { slot: { level: 4 } });
    expect(rejection(a.use(entryId, [a.goblin1]))).toBe('rule_violation');
    expect(applied(a.use(entryId, [a.goblin1], { damageType: 'cold' }))).toBe(true);
    expect(a.session.state.chat.at(-1)).toMatchObject({ kind: 'spell_damage', label: 'Fire Shield: Retaliação', results: [{ groups: [{ type: 'cold' }] }] });
    expect(applied(a.use(entryId, [a.goblin2], { damageType: 'cold' }))).toBe(true);
  });

  it('only the caster owner or the GM uses the spell, and a text-only spell has nothing to use', () => {
    const a = arena([10, 1, 1]);
    const { entryId } = a.cast('fire_bolt', 'free');
    expect(rejection(a.use(entryId, [a.goblin1], {}, BRUNO.playerId))).toBe('not_allowed');
    expect(applied(a.use(entryId, [a.goblin1], {}, GM.playerId))).toBe(true);
    const light = a.cast('light', 'free');
    expect(rejection(a.use(light.entryId, [a.goblin1]))).toBe('rule_violation');
  });
});

describe('HostSession: spell healing and conditions (note 0058)', () => {
  type Fixture = { character: { baseScores: SessionCharacter['baseScores']; steps: SessionCharacter['steps'] } };
  const sequence = (values: number[]) => {
    let i = 0;
    return { roll: () => values[i++ % values.length] ?? 1 };
  };

  /** Morg (bruxo golias 5: Hold Person, Charm Person, Invisibility; Cure Wounds pelo Magic Initiate) e dois Goblin Warriors. */
  function table(rolls: number[]) {
    const session = setup({
      rng: sequence(rolls),
      itemProblems: () => [],
      monsterExists: (id) => compendium.creatures.some((c) => c.id === id),
      monsterHpMax: (id) => compendium.creatures.find((c) => c.id === id)?.hp.average,
    });
    session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Caverna', width: 10, height: 10 } });
    const mapId = Object.keys(session.state.maps)[0] ?? '';
    session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Morg' } });
    const id = Object.keys(session.state.characters)[0] ?? '';
    const fixture = goliathWarlock as Fixture;
    const steps = CharacterSchema.shape.steps.parse(JSON.parse(JSON.stringify(fixture.character.steps).replace('"bless"', '"cure_wounds"')));
    session.handle(ANA.playerId, { kind: 'character.update', data: { characterId: id, baseScores: fixture.character.baseScores ?? undefined, steps } });
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Morg', position: { x: 0, y: 0 }, size: 'medium', characterId: id, ownerIds: [ANA.playerId] } });
    for (const name of ['Goblin 1', 'Goblin 2']) {
      session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name, position: { x: 600, y: 0 }, size: 'small', monsterId: 'goblin_warrior' } });
    }
    const token = (name: string) => Object.values(session.state.tokens).find((t) => t.name === name)?.id ?? '';
    const cast = (spellId: string, using: { slot: 'pact' } | 'free') => {
      const outcome = session.handle(ANA.playerId, { kind: 'spell.cast', data: { characterId: id, spellId, using } });
      return { outcome, entryId: [...session.state.chat].reverse().find((e) => e.kind === 'spell_cast')?.id ?? '' };
    };
    const use = (entryId: string, targetTokenIds: string[], extra: { condition?: 'paralyzed'; advantage?: boolean } = {}) =>
      session.handle(ANA.playerId, { kind: 'spell.effect', data: { entryId, part: 0, targetTokenIds, ...extra } });
    const conditionsOf = (tokenId: string) => session.state.tokens[tokenId]?.conditions.active ?? [];
    const character = () => session.state.characters[id] as SessionCharacter;
    return { session, id, cast, use, conditionsOf, character, morg: token('Morg'), goblin1: token('Goblin 1'), goblin2: token('Goblin 2') };
  }

  it('Hold Person paralyzes on a failed save, up to the targets of the slot, and the condition ends with the Concentration', () => {
    // Espaço de Pacto de 3º: 2 alvos. Os goblins tiram 2 e 2: falham.
    const t = table([2, 2]);
    const { entryId } = t.cast('hold_person', { slot: 'pact' });
    expect(t.session.state.chat.find((e) => e.id === entryId)).toMatchObject({ effect: { parts: [{ kind: 'save', ability: 'wis', count: 2, conditionsEnd: 'spell' }] } });
    expect(rejection(t.use(entryId, [t.goblin1, t.goblin2, t.morg]))).toBe('rule_violation');
    expect(rejection(t.use(entryId, [t.goblin1], { condition: 'paralyzed' }))).toBe('rule_violation');
    expect(applied(t.use(entryId, [t.goblin1, t.goblin2]))).toBe(true);
    const link = { characterId: t.id, spellId: 'hold_person' };
    expect(t.conditionsOf(t.goblin1)).toMatchObject([{ condition: 'paralyzed', spell: link, fromSave: expect.any(String) as unknown }]);
    expect(t.conditionsOf(t.goblin2)).toMatchObject([{ condition: 'paralyzed', spell: link, fromSave: expect.any(String) as unknown }]);
    const save = t.session.state.chat.findLast(e => e.kind === 'save_roll');
    if (!save) throw new Error('Missing spell save');
    const imposed = t.session.state.chat.filter(e => e.kind === 'condition_changed');
    expect(imposed).toHaveLength(2);
    expect(imposed.map(e => e.revealWith)).toEqual([save.id, save.id]);
    expect(applied(t.session.handle(ANA.playerId, { kind: 'concentration.end', data: { characterId: t.id } }))).toBe(true);
    expect(t.conditionsOf(t.goblin1)).toEqual([]);
    expect(t.conditionsOf(t.goblin2)).toEqual([]);
    expect(t.session.state.chat.at(-1)).toMatchObject({ kind: 'condition_changed', targetName: 'Goblin 2', change: { kind: 'removed', condition: 'paralyzed' }, notes: ['Fim de Hold Person'] });
    expect(SessionStateSchema.safeParse(t.session.state).success).toBe(true);
  });

  it('links spell conditions in visible snapshots, patches and history without linking hidden results', () => {
    const t = table([2, 2]);
    t.session.handle(GM.playerId, { kind: 'token.hidden', data: { tokenId: t.goblin2, hidden: true } });
    const { entryId } = t.cast('hold_person', { slot: 'pact' });
    const result = t.session.handle(GM.playerId, { kind: 'spell.effect', data: { entryId, part: 0, targetTokenIds: [t.goblin1, t.goblin2] } });
    if (!result.change) throw new Error('Spell did not apply');
    const save = t.session.state.chat.findLast(entry => entry.kind === 'save_roll');
    if (!save) throw new Error('Missing spell save');
    const condition = t.session.state.chat.find(entry => entry.kind === 'condition_changed' && entry.targetName === 'Goblin 1');
    if (!condition) throw new Error('Missing visible condition');
    const patch = t.session.patchFor(result.change, BRUNO.playerId);
    const projectedCondition = patch.ops.flatMap(op => {
      if (op.op !== 'add' || !op.path.startsWith('/chat/')) return [];
      const parsed = ChatEntrySchema.safeParse(op.value);
      return parsed.success ? [parsed.data] : [];
    }).find(entry => entry.id === condition.id);
    expect(projectedCondition).toMatchObject({ revealWith: save.id });
    for (const chat of [t.session.snapshotFor(BRUNO.playerId).state.chat, t.session.chatHistory(BRUNO.playerId, t.session.state.chat.length, 25).entries]) {
      expect(chat.find(entry => entry.id === condition.id)).toMatchObject({ revealWith: save.id });
      expect(chat.find(entry => entry.id === save.id)).toMatchObject({ results: [{ targetTokenId: t.goblin1 }] });
      expect(chat.some(entry => entry.kind === 'condition_changed' && entry.targetName === 'Goblin 2')).toBe(false);
    }
    const viewer = { role: 'player', playerId: BRUNO.playerId } as const;
    const project = (source: typeof save) => redactEntry(condition, viewer, t.session.state.tokens, undefined, undefined, () => source);
    expect(project({ ...save, visibility: 'gm', authorId: GM.playerId })).not.toHaveProperty('revealWith');
    expect(project({ ...save, concealed: [{ tokenId: t.goblin1, name: 'Goblin 1' }] })).not.toHaveProperty('revealWith');
    expect(redactEntry(condition, viewer, t.session.state.tokens)).not.toHaveProperty('revealWith');
  });

  it('links an on-hit spell condition to its attack rather than the casting message', () => {
    const t = table([20, 1, 1, 1, 1]);
    expect(applied(t.session.handle(GM.playerId, { kind: 'adjustment.add', data: {
      characterId: t.id, name: 'Ataque de teste', effects: [{ type: 'grant_spell', spellId: 'ray_of_sickness', ability: 'cha', uses: 'at_will' }],
    } }))).toBe(true);
    const { entryId, outcome } = t.cast('ray_of_sickness', 'free');
    expect(applied(outcome)).toBe(true);
    expect(applied(t.use(entryId, [t.goblin1]))).toBe(true);
    const attack = t.session.state.chat.findLast(entry => entry.kind === 'attack_roll');
    if (!attack) throw new Error('Missing spell attack');
    expect(t.session.state.chat.findLast(entry => entry.kind === 'condition_changed')).toMatchObject({
      revealWith: attack.id, targetName: 'Goblin 1', change: { kind: 'added', condition: 'poisoned' },
    });
    expect(attack.id).not.toBe(entryId);
  });

  it('a successful save imposes nothing; a condition the target already has is not linked again', () => {
    const t = table([20, 2]);
    const { entryId } = t.cast('hold_person', { slot: 'pact' });
    t.session.handle(GM.playerId, { kind: 'condition.add', data: { target: { tokenId: t.goblin2 }, condition: 'paralyzed' } });
    t.use(entryId, [t.goblin1, t.goblin2]);
    expect(t.conditionsOf(t.goblin1)).toEqual([]);
    expect(t.conditionsOf(t.goblin2)).toEqual([{ condition: 'paralyzed' }]);
  });

  it('Invisibility needs no save; casting another Concentration spell ends it', () => {
    const t = table([2]);
    const { entryId } = t.cast('invisibility', { slot: 'pact' });
    expect(applied(t.use(entryId, [t.morg]))).toBe(true);
    expect(t.session.state.chat.at(-2)).toMatchObject({ kind: 'spell_applied', label: 'Invisibility', results: [{ targetName: 'Morg', notes: ['Invisível'] }] });
    expect(t.character().conditions.active).toMatchObject([{ condition: 'invisible', spell: { characterId: t.id, spellId: 'invisibility' } }]);
    t.cast('hold_person', { slot: 'pact' });
    expect(t.character().conditions.active).toEqual([]);
  });

  it('Agonizing Blast adds Charisma to each Eldritch Blast beam (nota 0103)', () => {
    // d20 15 + 7 acerta; o raio tira 6 no d10, +4 de Carisma.
    const t = table([15, 6]);
    const { entryId } = t.cast('eldritch_blast', 'free');
    const entry = t.session.state.chat.find((e) => e.id === entryId);
    expect(entry).toMatchObject({ kind: 'spell_cast', notes: ['Agonizing Blast (Warlock): +4 de dano'], effect: { parts: [{ kind: 'attack', count: 2, damage: [{ dice: '1d10+4', type: 'force' }] }] } });
    expect(applied(t.use(entryId, [t.goblin1]))).toBe(true);
    expect(t.session.state.chat.find((e) => e.kind === 'attack_roll')).toMatchObject({ hit: true, damage: { total: 10 } });
  });

  it('Cure Wounds heals the target directly, rolled by the Host', () => {
    const t = table([4, 5]);
    t.session.handle(GM.playerId, { kind: 'hp.change', data: { target: { characterId: t.id }, change: { kind: 'damage', amount: 20 } } });
    const { entryId } = t.cast('cure_wounds', 'free');
    expect(applied(t.use(entryId, [t.morg]))).toBe(true);
    const entry = t.session.state.chat.find((e) => e.kind === 'spell_applied');
    if (entry?.kind !== 'spell_applied') throw new Error('sem cura');
    expect(entry.healing).toMatchObject({ rolls: [{ sides: 8, value: 4 }, { sides: 8, value: 5 }], full: false, temporary: false });
    const healed = entry.healing?.total ?? 0;
    expect(healed).toBeGreaterThanOrEqual(9);
    expect(t.character().hp.damage).toBe(20 - healed);
    expect(entry.results).toEqual([{ targetTokenId: t.morg, targetName: 'Morg', notes: [`+${healed} PV`] }]);
    expect(Object.keys(t.session.state.proposals)).toHaveLength(0);
  });

  it('healing a monster token changes its own hit points; a dead character is skipped with a note', () => {
    const t = table([3, 3]);
    t.session.handle(GM.playerId, { kind: 'hp.change', data: { target: { tokenId: t.goblin1 }, change: { kind: 'damage', amount: 5 } } });
    t.session.handle(GM.playerId, { kind: 'death.set', data: { characterId: t.id, deathSaves: { successes: 0, failures: 3, stable: false, dead: true } } });
    const { entryId } = t.cast('cure_wounds', 'free');
    expect(applied(t.use(entryId, [t.goblin1, t.morg]))).toBe(true);
    expect(t.session.state.tokens[t.goblin1]?.hp?.damage).toBe(0);
    const entry = t.session.state.chat.find((e) => e.kind === 'spell_applied');
    expect(entry).toMatchObject({ results: [{ targetName: 'Goblin 1' }, { targetName: 'Morg', notes: ['Morto: o mestre o revive antes de curar'] }] });
  });
});

describe('HostSession: spell buffs on the sheet (note 0060)', () => {
  type Fixture = { character: { baseScores: SessionCharacter['baseScores']; steps: SessionCharacter['steps'] } };
  const sequence = (values: number[]) => {
    let i = 0;
    return { roll: () => values[i++ % values.length] ?? 1 };
  };

  /** Morg (bruxo golias 5, Bless e Guidance pelo Magic Initiate) e um Goblin Warrior. */
  function table(rolls: number[] = [10], resolutionOf?: string) {
    const spell = (id: string) => compendium.spells.find((s) => s.id === id);
    const session = setup({
      rng: sequence(rolls),
      itemProblems: () => [],
      monsterExists: (id) => compendium.creatures.some((c) => c.id === id),
      monsterHpMax: (id) => compendium.creatures.find((c) => c.id === id)?.hp.average,
      // Morg só conhece Bless e Guidance: o teste troca a resolução do Bless pela de outra magia.
      ...(resolutionOf !== undefined
        ? {
            item: () => undefined,
            spell: (id: string) => {
              const found = spell(id);
              return found && id === 'bless' ? { ...found, resolution: spell(resolutionOf)?.resolution ?? [] } : found;
            },
          }
        : {}),
    });
    session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Caverna', width: 10, height: 10 } });
    const mapId = Object.keys(session.state.maps)[0] ?? '';
    session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Morg' } });
    const id = Object.keys(session.state.characters)[0] ?? '';
    const fixture = goliathWarlock as Fixture;
    session.handle(ANA.playerId, {
      kind: 'character.update',
      data: { characterId: id, baseScores: fixture.character.baseScores ?? undefined, steps: CharacterSchema.shape.steps.parse(fixture.character.steps) },
    });
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Morg', position: { x: 0, y: 0 }, size: 'medium', characterId: id, ownerIds: [ANA.playerId] } });
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Goblin 1', position: { x: 600, y: 0 }, size: 'small', monsterId: 'goblin_warrior' } });
    const token = (name: string) => Object.values(session.state.tokens).find((t) => t.name === name)?.id ?? '';
    const cast = (spellId: string, using: { slot: 'pact' } | 'free') => {
      session.handle(ANA.playerId, { kind: 'spell.cast', data: { characterId: id, spellId, using } });
      return [...session.state.chat].reverse().find((e) => e.kind === 'spell_cast')?.id ?? '';
    };
    const use = (entryId: string, targetTokenIds: string[], option?: number) =>
      session.handle(ANA.playerId, { kind: 'spell.effect', data: { entryId, part: 0, targetTokenIds, ...(option !== undefined ? { option } : {}) } });
    const character = () => session.state.characters[id] as SessionCharacter;
    return { session, id, cast, use, character, morg: token('Morg'), goblin: token('Goblin 1') };
  }

  it('Bless goes on the sheet as a spell effect, adds 1d4 to saves and ends with the Concentration', () => {
    // Salvaguarda: d20 = 10, Bless 1d4 = 3.
    const t = table([10, 3]);
    const entryId = t.cast('bless', 'free');
    expect(applied(t.use(entryId, [t.morg]))).toBe(true);
    expect(t.character().adjustments).toEqual([
      {
        id: expect.any(String) as string,
        name: 'Bless (Morg)',
        effects: [
          { type: 'd20_bonus', dice: '1d4', target: 'attack.all' },
          { type: 'd20_bonus', dice: '1d4', target: 'save.all' },
        ],
        spell: { characterId: t.id, spellId: 'bless', castingId: entryId },
      },
    ]);
    t.session.handle(ANA.playerId, { kind: 'roll.d20', data: { characterId: t.id, target: { kind: 'save', ability: 'wis' }, visibility: 'public' } });
    expect(t.session.state.chat.at(-1)).toMatchObject({ kind: 'd20_roll', notes: ['Bless (Morg): +3 (1d4)'],
      modifierDice: [{ rolls: [{ sides: 4, value: 3 }], subtract: false }] });
    t.session.handle(ANA.playerId, { kind: 'concentration.end', data: { characterId: t.id } });
    expect(t.character().adjustments).toEqual([]);
    expect(t.session.state.chat.at(-1)).toMatchObject({ kind: 'spell_effect_ended', characterName: 'Morg', effectName: 'Bless (Morg)', reason: 'concentration' });
    expect(SessionStateSchema.safeParse(t.session.state).success).toBe(true);
  });

  it('recasting the same concentration spell ends the old effect before applying the new one', () => {
    const t = table();
    const first = t.cast('bless', 'free');
    expect(applied(t.use(first, [t.morg]))).toBe(true);
    expect(t.character().adjustments).toMatchObject([{ spell: { castingId: first } }]);
    const second = t.cast('bless', { slot: 'pact' });
    expect(second).not.toBe(first);
    expect(t.character().adjustments).toEqual([]);
    expect(rejection(t.use(first, [t.morg]))).toBe('rule_violation');
    expect(applied(t.use(second, [t.morg]))).toBe(true);
    expect(t.character().adjustments).toHaveLength(1);
    expect(t.character().adjustments).toMatchObject([{ spell: { castingId: second } }]);
    expect(t.session.state.chat.at(-1)).toMatchObject({ kind: 'spell_applied', results: [{ notes: ['Efeito na ficha'] }] });
    expect(applied(t.use(second, [t.morg]))).toBe(true);
    expect(t.character().adjustments).toHaveLength(1);
    expect(t.session.state.chat.at(-1)).toMatchObject({ kind: 'spell_applied', results: [{ notes: ['Efeito renovado (a mesma magia não se acumula)'] }] });
  });

  it('Guidance needs the skill to be chosen', () => {
    const t = table();
    const entryId = t.cast('guidance', 'free');
    expect(rejection(t.use(entryId, [t.morg]))).toBe('rule_violation');
    const stealth = compendium.spells.find((s) => s.id === 'guidance')?.resolution[0];
    const index = stealth?.kind === 'buff' ? stealth.options.findIndex((o) => o.label === 'Furtividade') : -1;
    expect(applied(t.use(entryId, [t.morg], index))).toBe(true);
    expect(t.character().adjustments[0]).toMatchObject({ name: 'Guidance: Furtividade (Morg)', effects: [{ type: 'd20_bonus', target: 'skill.stealth' }] });
  });

  it('a monster token holds the effect; the owner can end a spell effect but not a GM adjustment', () => {
    const t = table();
    const entryId = t.cast('bless', 'free');
    t.use(entryId, [t.goblin, t.morg]);
    expect(t.session.state.chat.at(-1)).toMatchObject({ results: [{ targetName: 'Goblin 1', notes: ['Efeito no token'] }, { targetName: 'Morg' }] });
    t.session.handle(GM.playerId, { kind: 'adjustment.add', data: { characterId: t.id, name: 'Bênção do Templo', effects: [{ type: 'flat_bonus', target: 'ac', value: 1 }] } });
    const [spellEffect, blessing] = t.character().adjustments;
    expect(rejection(t.session.handle(ANA.playerId, { kind: 'adjustment.remove', data: { characterId: t.id, adjustmentId: blessing?.id ?? '' } }))).toBe('not_allowed');
    expect(applied(t.session.handle(ANA.playerId, { kind: 'adjustment.remove', data: { characterId: t.id, adjustmentId: spellEffect?.id ?? '' } }))).toBe(true);
    expect(t.character().adjustments.map((a) => a.name)).toEqual(['Bênção do Templo']);
    expect(t.session.state.chat.at(-1)).toMatchObject({ kind: 'spell_effect_ended', reason: 'removed' });
  });

  it("Bane's failed save lowers the monster's attacks; a success leaves no effect", () => {
    // Salvaguarda 2 (falha); ataque: d20 = 15, Bane 1d4 = 3.
    const t = table([2, 15, 3], 'bane');
    t.use(t.cast('bless', 'free'), [t.goblin]);
    expect(t.session.state.tokens[t.goblin]?.spellEffects).toHaveLength(1);
    expect(t.session.state.chat.at(-1)).toMatchObject({ kind: 'spell_applied', results: [{ targetName: 'Goblin 1', notes: ['Efeito no token'] }] });
    t.session.handle(GM.playerId, { kind: 'attack.make', data: { attacker: { tokenId: t.goblin, actionId: 'scimitar' }, targetTokenId: t.morg, visibility: 'public' } });
    expect(t.session.state.chat.findLast((e) => e.kind === 'attack_roll')).toMatchObject({ natural: 15, notes: ['Bless (Morg): −3 (−1d4)'], total: 16 });

    const saved = table([20], 'bane');
    saved.use(saved.cast('bless', 'free'), [saved.goblin]);
    expect(saved.session.state.tokens[saved.goblin]?.spellEffects).toEqual([]);
  });

  it('Blur on a character gives the monster Disadvantage on the attack', () => {
    const t = table([12], 'blur');
    t.use(t.cast('bless', 'free'), [t.morg]);
    t.session.handle(GM.playerId, { kind: 'attack.make', data: { attacker: { tokenId: t.goblin, actionId: 'scimitar' }, targetTokenId: t.morg, visibility: 'public' } });
    expect(t.session.state.chat.findLast((e) => e.kind === 'attack_roll')).toMatchObject({ mode: 'disadvantage', disadvantage: ['Bless (Morg)'] });
  });

  it("Hunter's Mark moves to the new target; Hex needs the ability to be chosen", () => {
    const t = table([10], 'hunters_mark');
    const entryId = t.cast('bless', 'free');
    t.use(entryId, [t.goblin]);
    expect(t.session.state.tokens[t.goblin]?.spellEffects).toHaveLength(1);
    t.use(entryId, [t.morg]);
    expect(t.session.state.tokens[t.goblin]?.spellEffects).toEqual([]);
    // Morg marcou a si mesmo: a marca e a Vantagem para achar o alvo (nota 0142) ficam no mesmo ajuste.
    expect(t.character().adjustments).toMatchObject([{ effects: [{ type: 'target_damage', dice: '1d6', damageType: 'force' }, { type: 'advantage', target: 'skill.perception' }, { type: 'advantage', target: 'skill.survival' }] }]);
    expect(t.session.state.chat.some((e) => e.kind === 'spell_effect_ended' && e.reason === 'replaced' && e.characterName === 'Goblin 1')).toBe(true);
    // A marca do Morg só vale para ele: o ataque do goblin não rola o dado extra.
    t.session.handle(GM.playerId, { kind: 'attack.make', data: { attacker: { tokenId: t.goblin, actionId: 'scimitar' }, targetTokenId: t.morg, visibility: 'public' } });
    const attack = t.session.state.chat.findLast((e) => e.kind === 'attack_roll');
    expect(attack?.kind === 'attack_roll' ? (attack.damage?.groups ?? []).filter((g) => g.source !== undefined) : ['?']).toEqual([]);

    const hexed = table([10], 'hex');
    const hex = hexed.cast('bless', 'free');
    expect(rejection(hexed.use(hex, [hexed.goblin]))).toBe('rule_violation');
    expect(applied(hexed.use(hex, [hexed.goblin], 0))).toBe(true);
    expect(hexed.session.state.tokens[hexed.goblin]?.spellEffects).toMatchObject([{ name: 'Bless: Força (Morg)', effects: [{ type: 'target_damage' }, { type: 'disadvantage', target: 'check.str' }] }]);
  });

  it('the mark adds its damage to the hits of who cast it', () => {
    const t = table([15], 'hunters_mark');
    t.session.handle(ANA.playerId, { kind: 'inventory.add', data: { characterId: t.id, itemId: 'dagger' } });
    const item = t.character().inventory.items.find((i) => i.itemId === 'dagger');
    t.session.handle(ANA.playerId, { kind: 'inventory.update', data: { characterId: t.id, instanceId: item?.instanceId ?? '', equipped: true } });
    t.use(t.cast('bless', 'free'), [t.goblin]);
    expect(applied(t.session.handle(ANA.playerId, { kind: 'attack.make', data: { attacker: { characterId: t.id, instanceId: item?.instanceId ?? '' }, targetTokenId: t.goblin, visibility: 'public' } }))).toBe(true);
    const attack = t.session.state.chat.findLast((e) => e.kind === 'attack_roll');
    expect(attack).toMatchObject({ hit: true, damage: { groups: [{ type: 'piercing' }, { dice: '1d6', type: 'force', source: 'Bless (Morg)' }] } });

    const melee = table([10], 'magic_weapon');
    expect(rejection(melee.use(melee.cast('bless', 'free'), [melee.morg]))).toBe('rule_violation');
  });

  it('Magic Weapon goes on the chosen nonmagical weapon', () => {
    const t = table([10], 'magic_weapon');
    t.session.handle(ANA.playerId, { kind: 'inventory.add', data: { characterId: t.id, itemId: 'dagger' } });
    const weaponId = t.character().inventory.items.find((i) => i.itemId === 'dagger')?.instanceId ?? '';
    t.session.handle(ANA.playerId, { kind: 'inventory.update', data: { characterId: t.id, instanceId: weaponId, equipped: true } });
    const entryId = t.cast('bless', 'free');
    const on = (targetTokenIds: string[]) => t.session.handle(ANA.playerId, { kind: 'spell.effect', data: { entryId, part: 0, targetTokenIds, weaponId } });
    expect(rejection(on([t.goblin]))).toBe('rule_violation');
    expect(applied(on([t.morg]))).toBe(true);
    expect(t.character().adjustments).toMatchObject([{ weapon: weaponId }]);
    expect(SessionStateSchema.safeParse(t.session.state).success).toBe(true);
  });

  it("Shield ends at the start of the caster's next turn; without combat, a note says so", () => {
    const t = table([10], 'shield');
    t.use(t.cast('bless', 'free'), [t.morg]);
    expect(t.session.state.chat.at(-1)).toMatchObject({ kind: 'spell_applied', results: [{ notes: ['Efeito na ficha', 'Sem combate com quem conjurou: a duração por turno fica com o mestre'] }] });
    t.session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [t.morg, t.goblin] } });
    t.use(t.cast('bless', { slot: 'pact' }), [t.morg]);
    expect(t.character().adjustments).toMatchObject([{ until: { at: 'turn_start', tokenId: t.morg } }]);
    t.session.handle(GM.playerId, { kind: 'combat.next' , data: {} });
    t.session.handle(GM.playerId, { kind: 'combat.next' , data: {} });
    expect(t.character().adjustments).toEqual([]);
    expect(t.session.state.chat.some((e) => e.kind === 'spell_effect_ended' && e.reason === 'duration')).toBe(true);
  });

  it('on a monster token: only the GM or its controller ends the effect, and the Concentration ending lifts it', () => {
    const t = table();
    t.use(t.cast('bless', 'free'), [t.goblin]);
    const effects = () => t.session.state.tokens[t.goblin]?.spellEffects ?? [];
    expect(effects()).toMatchObject([{ name: 'Bless (Morg)', spell: { characterId: t.id, spellId: 'bless' } }]);
    const effectId = effects()[0]?.id ?? '';
    expect(rejection(t.session.handle(ANA.playerId, { kind: 'token.effect_remove', data: { tokenId: t.goblin, effectId } }))).toBe('not_allowed');
    t.session.handle(ANA.playerId, { kind: 'concentration.end', data: { characterId: t.id } });
    expect(effects()).toEqual([]);
    expect(t.session.state.chat.at(-1)).toMatchObject({ kind: 'spell_effect_ended', tokenId: t.goblin, characterName: 'Goblin 1', reason: 'concentration' });

    t.use(t.cast('bless', { slot: 'pact' }), [t.goblin]);
    expect(applied(t.session.handle(GM.playerId, { kind: 'token.effect_remove', data: { tokenId: t.goblin, effectId: effects()[0]?.id ?? '' } }))).toBe(true);
    expect(effects()).toEqual([]);
    expect(rejection(t.session.handle(GM.playerId, { kind: 'token.effect_remove', data: { tokenId: t.goblin, effectId } }))).toBe('rule_violation');
    expect(SessionStateSchema.safeParse(t.session.state).success).toBe(true);
  });
});

describe('HostSession: token.update (rotation & elevation)', () => {
  it('lets owners rotate and the GM reposition without a movement mode', () => {
    const session = setup();
    session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Arena', width: 10, height: 10 } });
    const mapId = session.state.activeMapId;
    expect(mapId).not.toBeNull();
    if (mapId === null) return;
    session.handle(GM.playerId, {
      kind: 'token.create',
      data: { mapId, name: 'Ana', position: { x: 100, y: 100 }, size: 'medium', ownerIds: [ANA.playerId] },
    });
    session.handle(GM.playerId, {
      kind: 'token.create',
      data: { mapId, name: 'Goblin', position: { x: 300, y: 300 }, size: 'small' },
    });
    const tokens = Object.values(session.state.tokens);
    const anaToken = tokens.find((t) => t.name === 'Ana');
    const goblinToken = tokens.find((t) => t.name === 'Goblin');
    expect(anaToken).toBeDefined();
    expect(goblinToken).toBeDefined();
    if (!anaToken || !goblinToken) return;

    expect(anaToken.rotation).toBe(0);
    expect(anaToken.elevation).toBe(0);

    expect(applied(session.handle(ANA.playerId, { kind: 'token.update', data: { tokenId: anaToken.id, rotation: 135 } }))).toBe(true);
    expect(session.state.tokens[anaToken.id]).toMatchObject({ rotation: 135, elevation: 0 });

    expect(rejection(session.handle(ANA.playerId, { kind: 'token.update', data: { tokenId: goblinToken.id, rotation: 90 } }))).toBe('not_allowed');
    expect(applied(session.handle(GM.playerId, { kind: 'token.update', data: { tokenId: goblinToken.id, rotation: 270, elevation: -10 } }))).toBe(true);
    expect(session.state.tokens[goblinToken.id]).toMatchObject({ rotation: 270, elevation: -10 });
  });
});


describe('HostSession: NPC inventory', () => {
  it('persists distinct instance identity, restricts owners, and rejects stale revisions', () => {
    const session = setup({ item: id => compendium.items.find(item => item.id === id) });
    const { mapId } = withMap(session);
    expect(applied(session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Goblin', position: { x: 100, y: 0 }, size: 'small', monsterId: 'goblin', ownerIds: [ANA.playerId] } }))).toBe(true);
    const tokenId = Object.values(session.state.tokens).find(token => token.monsterId === 'goblin')?.id ?? '';
    const run = (playerId: string, expectedRevision: number, action: Extract<Intent, { kind: 'npc.inventory' }>['data']['action']) =>
      session.handle(playerId, { kind: 'npc.inventory', data: { tokenId, expectedRevision, action } });
    expect(rejection(run(BRUNO.playerId, 0, { kind: 'add', itemId: 'rope', quantity: 2 }))).toBe('not_allowed');
    expect(applied(run(ANA.playerId, 0, { kind: 'add', itemId: 'rope', quantity: 2 }))).toBe(true);
    const entry = session.state.tokens[tokenId]?.npcInventory?.inventory.items[0];
    if (!entry) throw new Error('missing NPC inventory entry');
    expect(entry.quantity).toBe(2);
    expect(applied(run(ANA.playerId, 0, { kind: 'remove', instanceId: entry.instanceId }))).toBe(false);
    expect(applied(run(GM.playerId, 1, { kind: 'update', instanceId: entry.instanceId, quantity: 3, equipped: false, attuned: false }))).toBe(true);
    expect(session.state.tokens[tokenId]?.npcInventory?.inventory.items[0]).toMatchObject({ instanceId: entry.instanceId, quantity: 3 });
    expect(session.viewFor(BRUNO.playerId).tokens[tokenId]?.npcInventory).toBeUndefined();
    expect(session.viewFor(ANA.playerId).tokens[tokenId]?.npcInventory?.revision).toBe(2);
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });
  it('edits identification on NPC container items only for the GM and preserves the inventory revision', () => {
    const session = setup({ item: id => compendium.items.find(item => item.id === id), itemProblems: () => [] });
    const { mapId } = withMap(session);
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Goblin', position: { x: 100, y: 0 }, size: 'small', monsterId: 'goblin', ownerIds: [ANA.playerId] } });
    const tokenId = Object.values(session.state.tokens).find(token => token.monsterId === 'goblin')?.id ?? '';
    const run = (expectedRevision: number, action: Extract<Intent, { kind: 'npc.inventory' }>['data']['action']) => session.handle(GM.playerId, { kind: 'npc.inventory', data: { tokenId, expectedRevision, action } });
    expect(applied(run(0, { kind: 'add', itemId: 'backpack', quantity: 1 }))).toBe(true);
    expect(applied(run(1, { kind: 'add', itemId: 'rope', quantity: 2 }))).toBe(true);
    const items = session.state.tokens[tokenId]?.npcInventory?.inventory.items ?? [];
    const bag = items.find(item => item.itemId === 'backpack')?.instanceId ?? '';
    const rope = items.find(item => item.itemId === 'rope')?.instanceId ?? '';
    expect(applied(run(2, { kind: 'container.open', instanceId: bag }))).toBe(true);
    expect(applied(run(3, { kind: 'container.transfer', instanceId: rope, sourceId: null, destinationId: bag, quantity: 2, expectedQuantity: 2 }))).toBe(true);
    const identification = { identified: false, name: 'Bobina velha', description: 'Fibra escura.' };
    const intent: Intent = { kind: 'inventory.identification', data: { holder: { kind: 'npc', id: tokenId, revision: 4 }, instanceId: rope, expectedIdentification: null, identification } };
    expect(rejection(session.handle(ANA.playerId, intent))).toBe('not_allowed');
    expect(applied(session.handle(GM.playerId, intent))).toBe(true);
    expect(session.state.tokens[tokenId]?.npcInventory).toMatchObject({ revision: 5, inventory: { containers: [{ items: [{ instanceId: rope, quantity: 2, itemId: 'rope', identification }] }] } });
    expect(rejection(session.handle(GM.playerId, intent))).toBe('rule_violation');
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });
  it('shares validated container operations without affecting character inventories', () => {
    const session = setup({ item: id => compendium.items.find(item => item.id === id), itemProblems: () => [] });
    const { mapId } = withMap(session);
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Goblin', position: { x: 100, y: 0 }, size: 'small', monsterId: 'goblin' } });
    const tokenId = Object.values(session.state.tokens).find(token => token.monsterId === 'goblin')?.id ?? '';
    const run = (expectedRevision: number, action: Extract<Intent, { kind: 'npc.inventory' }>['data']['action']) => session.handle(GM.playerId, { kind: 'npc.inventory', data: { tokenId, expectedRevision, action } });
    expect(applied(run(0, { kind: 'add', itemId: 'backpack', quantity: 1 }))).toBe(true);
    expect(applied(run(1, { kind: 'add', itemId: 'rope', quantity: 2 }))).toBe(true);
    const items = session.state.tokens[tokenId]?.npcInventory?.inventory.items ?? [];
    const bag = items.find(item => item.itemId === 'backpack')?.instanceId ?? '';
    const rope = items.find(item => item.itemId === 'rope')?.instanceId ?? '';
    expect(applied(run(2, { kind: 'container.open', instanceId: bag }))).toBe(true);
    expect(applied(run(3, { kind: 'container.transfer', instanceId: rope, sourceId: null, destinationId: bag, quantity: 1, expectedQuantity: 2 }))).toBe(true);
    expect(session.state.tokens[tokenId]?.npcInventory?.inventory.containers?.[0]?.items[0]?.quantity).toBe(1);
    expect(applied(run(4, { kind: 'container.move', containerId: bag, destinationId: bag }))).toBe(false);
    expect(applied(run(4, { kind: 'container.close', containerId: bag }))).toBe(false);
    expect(session.state.characters).toEqual({});
  });
});

describe('HostSession: NPC actor transfers', () => {
  it('transfers items and coins atomically, conserves quantities, and rejects other owners and stale state', () => {
    const session = setup({ item: id => compendium.items.find(item => item.id === id) });
    const { mapId } = withMap(session);
    for (const name of ['First', 'Second']) {
      expect(applied(session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name, position: { x: name === 'First' ? 100 : 200, y: 0 }, size: 'small', monsterId: 'goblin', ownerIds: [ANA.playerId] } }))).toBe(true);
    }
    expect(applied(session.handle(BRUNO.playerId, { kind: 'character.create', data: { name: 'Hero' } }))).toBe(true);
    const first = Object.values(session.state.tokens).find(token => token.name === 'First')?.id ?? '';
    const second = Object.values(session.state.tokens).find(token => token.name === 'Second')?.id ?? '';
    const characterId = Object.keys(session.state.characters)[0] ?? '';
    const run = (playerId: string, revision: number, action: Extract<Intent, { kind: 'npc.inventory' }>['data']['action']) =>
      session.handle(playerId, { kind: 'npc.inventory', data: { tokenId: first, expectedRevision: revision, action } });
    expect(applied(run(GM.playerId, 0, { kind: 'add', itemId: 'rope', quantity: 4 }))).toBe(true);
    const entry = session.state.tokens[first]?.npcInventory?.inventory.items[0];
    if (!entry) throw new Error('missing rope');
    const action = { kind: 'actor.transfer' as const, peer: { kind: 'character' as const, characterId }, direction: 'withdraw' as const, instanceId: entry.instanceId, quantity: 2, expectedQuantity: 4 };
    expect(rejection(run(ANA.playerId, 1, action))).toBe('not_allowed');
    expect(applied(run(GM.playerId, 1, action))).toBe(true);
    expect(session.state.tokens[first]?.npcInventory?.inventory.items[0]?.quantity).toBe(2);
    expect(session.state.characters[characterId]?.inventory.items[0]?.quantity).toBe(2);
    expect(session.state.characters[characterId]?.inventory.items[0]?.instanceId).not.toBe(entry.instanceId);
    const after = session.state;
    expect(applied(run(GM.playerId, 2, action))).toBe(false);
    expect(session.state).toEqual(after);
    expect(applied(run(GM.playerId, 2, { ...action, expectedQuantity: 2, peer: { kind: 'npc', tokenId: second, expectedRevision: 0 } }))).toBe(true);
    expect(session.state.tokens[second]?.npcInventory?.inventory.items[0]?.instanceId).toBe(entry.instanceId);
    expect(session.state.tokens[first]?.npcInventory?.inventory.items).toEqual([]);
    expect(applied(run(GM.playerId, 3, { kind: 'currency', currency: { cp: 0, sp: 0, ep: 0, gp: 5, pp: 0 } }))).toBe(true);
    const coins = { kind: 'actor.coins' as const, peer: { kind: 'npc' as const, tokenId: second, expectedRevision: 0 }, direction: 'withdraw' as const, coin: 'gp' as const, quantity: 3, expectedQuantity: 5 };
    expect(applied(run(GM.playerId, 4, coins))).toBe(false);
    expect(applied(run(GM.playerId, 4, { ...coins, peer: { ...coins.peer, expectedRevision: 1 } }))).toBe(true);
    expect(session.state.tokens[first]?.npcInventory?.inventory.currency.gp).toBe(2);
    expect(session.state.tokens[second]?.npcInventory?.inventory.currency.gp).toBe(3);
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });
});


describe('HostSession: NPC consumables and defensive accessories', () => {
  function npc() {
    const session = setup({ item: id => compendium.items.find(item => item.id === id), itemProblems: () => [], monsterExists: id => id === 'goblin_warrior', monsterHpMax: () => 7 });
    const { mapId } = withMap(session);
    expect(applied(session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Goblin', position: { x: 100, y: 0 }, size: 'small', monsterId: 'goblin_warrior', ownerIds: [ANA.playerId] } }))).toBe(true);
    const tokenId = Object.values(session.state.tokens).find(token => token.monsterId === 'goblin_warrior')?.id ?? '';
    const token = () => {
      const value = session.state.tokens[tokenId];
      if (!value) throw new Error('missing NPC');
      return value;
    };
    const run = (playerId: string, revision: number, action: Extract<Intent, { kind: 'npc.inventory' }>['data']['action']) =>
      session.handle(playerId, { kind: 'npc.inventory', data: { tokenId, expectedRevision: revision, action } });
    return { session, token, run, tokenId };
  }
  it('consumes one supported healing potion, logs the use, and rejects stale or unauthorized requests', () => {
    const { session, token, run, tokenId } = npc();
    expect(applied(session.handle(GM.playerId, { kind: 'hp.change', data: { target: { tokenId }, change: { kind: 'damage', amount: 4 } } }))).toBe(true);
    expect(token().hp?.damage).toBe(4);
    expect(applied(run(GM.playerId, 0, { kind: 'add', itemId: 'potion_of_healing', variantId: 'healing', quantity: 2 }))).toBe(true);
    const instanceId = token().npcInventory?.inventory.items[0]?.instanceId ?? '';
    const use = { kind: 'use.heal' as const, instanceId };
    expect(rejection(run(BRUNO.playerId, 1, use))).toBe('not_allowed');
    expect(applied(run(ANA.playerId, 1, use))).toBe(true);
    expect(token().npcInventory?.inventory.items[0]?.quantity).toBe(1);
    expect(token().hp?.damage).toBe(0);
    expect(session.state.chat.slice(-2).map(entry => entry.kind)).toEqual(['monster_action', 'spell_applied']);
    expect(applied(run(ANA.playerId, 1, use))).toBe(false);
    expect(applied(run(ANA.playerId, 2, use))).toBe(true);
    expect(token().npcInventory?.inventory.items).toEqual([]);
    expect(applied(run(ANA.playerId, 3, use))).toBe(false);
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });
  it('uses explicit GM approval for additional armor-class effects and preserves the original block', () => {
    const { session, token, run } = npc();
    const original = session.creatureOf(token())?.ac;
    expect(original).toBeDefined();
    expect(applied(run(GM.playerId, 0, { kind: 'add', itemId: 'ring_of_protection', quantity: 1 }))).toBe(true);
    const instanceId = token().npcInventory?.inventory.items[0]?.instanceId ?? '';
    expect(applied(run(GM.playerId, 1, { kind: 'update', instanceId, quantity: 1, equipped: true, attuned: true }))).toBe(true);
    expect(session.creatureOf(token())?.ac).toBe(original);
    const approve = { kind: 'defense.approve' as const, instanceId, approved: true };
    expect(rejection(run(ANA.playerId, 2, approve))).toBe('not_allowed');
    expect(applied(run(GM.playerId, 2, approve))).toBe(true);
    expect(session.creatureOf(token())?.ac).toBe((original ?? 0) + 1);
    expect(session.blockOf(token())?.ac).toBe(original);
    expect(applied(run(GM.playerId, 3, { ...approve, approved: false }))).toBe(true);
    expect(session.creatureOf(token())?.ac).toBe(original);
  });
  it('applies variant damage resistance only when approved and active', () => {
    const { session, token, run } = npc();
    expect(applied(run(GM.playerId, 0, { kind: 'add', itemId: 'ring_of_resistance', variantId: 'acid', quantity: 1 }))).toBe(true);
    const instanceId = token().npcInventory?.inventory.items[0]?.instanceId ?? '';
    const resistsAcid = () => session.creatureOf(token())?.defenses.resistances.some(r => r.damageType === 'acid');
    expect(resistsAcid()).toBe(false);
    expect(applied(run(GM.playerId, 1, { kind: 'update', instanceId, quantity: 1, equipped: true, attuned: false }))).toBe(true);
    expect(applied(run(GM.playerId, 2, { kind: 'defense.approve', instanceId, approved: true }))).toBe(true);
    expect(resistsAcid()).toBe(true);
    expect(applied(run(GM.playerId, 3, { kind: 'update', instanceId, quantity: 1, equipped: false, attuned: false }))).toBe(true);
    expect(resistsAcid()).toBe(false);
  });
});


describe('HostSession: NPC equipped weapon attacks', () => {
  it('authorizes a melee attack at the declared reach and rejects a target beyond it', () => {
    const base = compendium.items.find(item => item.id === 'scimitar');
    if (!base || base.kind !== 'weapon') throw new Error('missing weapon');
    const custom = { ...base, id: 'homebrew_extended_reach', reach: 15 };
    const session = setup({ item: id => id === custom.id ? custom : compendium.items.find(item => item.id === id), itemProblems: () => [], monsterExists: id => id === 'goblin_warrior', monsterHpMax: () => 7 });
    const { mapId } = withMap(session);
    for (const [name, x] of [['Attacker', 100], ['Within', 400], ['Outside', 900]] as const) {
      expect(applied(session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name, position: { x, y: 0 }, size: 'small', monsterId: 'goblin_warrior', ownerIds: name === 'Attacker' ? [ANA.playerId] : [] } }))).toBe(true);
    }
    const find = (name: string) => {
      const token = Object.values(session.state.tokens).find(token => token.name === name);
      if (!token) throw new Error('Missing token ' + name);
      return token;
    };
    const tokenId = find('Attacker').id;
    const run = (who: string, expectedRevision: number, action: Extract<Intent, { kind: 'npc.inventory' }>['data']['action']) =>
      session.handle(who, { kind: 'npc.inventory', data: { tokenId, expectedRevision, action } });
    expect(applied(run(GM.playerId, 0, { kind: 'add', itemId: custom.id, quantity: 1 }))).toBe(true);
    const instanceId = find('Attacker').npcInventory?.inventory.items[0]?.instanceId ?? '';
    expect(applied(run(GM.playerId, 1, { kind: 'update', instanceId, quantity: 1, equipped: true, attuned: false }))).toBe(true);
    const attack = { kind: 'weapon.attack' as const, instanceId, twoHanded: false, visibility: 'public' as const };
    expect(applied(run(ANA.playerId, 2, { ...attack, targetTokenId: find('Outside').id }))).toBe(false);
    expect(applied(run(ANA.playerId, 2, { ...attack, targetTokenId: find('Within').id }))).toBe(true);
  });
  it('validates ownership, proficiency, reach, equipped state and revisions before rolling', () => {
    const session = setup({ item: id => compendium.items.find(item => item.id === id), itemProblems: () => [], monsterExists: id => id === 'goblin_warrior', monsterHpMax: () => 7 });
    const { mapId } = withMap(session);
    for (const [name, x] of [['Attacker', 100], ['Near', 200], ['Far', 700]] as const) {
      expect(applied(session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name, position: { x, y: 0 }, size: 'small', monsterId: 'goblin_warrior', ownerIds: name === 'Attacker' ? [ANA.playerId] : [] } }))).toBe(true);
    }
    const find = (name: string) => {
      const token = Object.values(session.state.tokens).find(t => t.name === name);
      if (!token) throw new Error('Missing token ' + name);
      return token;
    };
    const tokenId = find('Attacker').id;
    const targetTokenId = find('Near').id;
    const run = (who: string, expectedRevision: number, action: Extract<Intent, { kind: 'npc.inventory' }>['data']['action']) =>
      session.handle(who, { kind: 'npc.inventory', data: { tokenId, expectedRevision, action } });
    expect(applied(run(GM.playerId, 0, { kind: 'add', itemId: 'scimitar', quantity: 1 }))).toBe(true);
    const instanceId = find('Attacker').npcInventory?.inventory.items[0]?.instanceId ?? '';
    const attack = { kind: 'weapon.attack' as const, instanceId, targetTokenId, twoHanded: false, visibility: 'public' as const };
    expect(applied(run(ANA.playerId, 1, attack))).toBe(false);
    expect(applied(run(GM.playerId, 1, { kind: 'update', instanceId, quantity: 1, equipped: true, attuned: false }))).toBe(true);
    const proficiency = { kind: 'weapon.proficiency' as const, instanceId, proficient: true };
    expect(rejection(run(ANA.playerId, 2, proficiency))).toBe('not_allowed');
    expect(applied(run(GM.playerId, 2, proficiency))).toBe(true);
    const before = session.state.chat.length;
    expect(rejection(run(BRUNO.playerId, 3, attack))).toBe('not_allowed');
    expect(applied(run(ANA.playerId, 2, attack))).toBe(false);
    expect(applied(run(ANA.playerId, 3, { ...attack, targetTokenId: find('Far').id }))).toBe(false);
    expect(applied(run(ANA.playerId, 3, { ...attack, twoHanded: true }))).toBe(false);
    expect(session.state.chat.length).toBe(before);
    const uses = find('Attacker').uses;
    expect(applied(run(ANA.playerId, 3, attack))).toBe(true);
    const roll = session.state.chat.slice(before).find(entry => entry.kind === 'attack_roll');
    expect(roll).toMatchObject({ label: 'Scimitar', attackerTokenId: tokenId, targetTokenId, modifier: 4 });
    expect(find('Attacker').uses).toEqual(uses);
    expect(find('Attacker').npcInventory?.revision).toBe(3);
    expect(applied(session.handle(ANA.playerId, { kind: 'attack.make', data: { attacker: { tokenId, actionId: 'npc_inventory_weapon' }, targetTokenId, visibility: 'public' } }))).toBe(false);
    expect(applied(session.handle(ANA.playerId, { kind: 'attack.make', data: { attacker: { tokenId, actionId: 'scimitar' }, targetTokenId, visibility: 'public' } }))).toBe(true);
    expect(applied(run(GM.playerId, 3, { kind: 'remove', instanceId }))).toBe(true);
    expect(find('Attacker').npcInventory?.weaponProficientIds).toBeUndefined();
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });
});


describe('HostSession: NPC ranged weapons', () => {
  function encounter() {
    const session = setup({ item: id => compendium.items.find(item => item.id === id), itemProblems: () => [], monsterExists: id => id === 'goblin_warrior', monsterHpMax: () => 7 });
    session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Range', width: 100, height: 10 } });
    const mapId = Object.keys(session.state.maps)[0] ?? '';
    for (const [name, x] of [['Archer', 100], ['Close', 200], ['Normal', 400], ['Long', 2000], ['Too far', 7000]] as const) {
      expect(applied(session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name, position: { x, y: 0 }, size: 'small', monsterId: 'goblin_warrior', ownerIds: name === 'Archer' ? [ANA.playerId] : [] } }))).toBe(true);
    }
    const find = (name: string) => {
      const token = Object.values(session.state.tokens).find(t => t.name === name);
      if (!token) throw new Error('Missing ' + name);
      return token;
    };
    const run = (action: Extract<Intent, { kind: 'npc.inventory' }>['data']['action'], who = GM.playerId, revision = find('Archer').npcInventory?.revision ?? 0) =>
      session.handle(who, { kind: 'npc.inventory', data: { tokenId: find('Archer').id, expectedRevision: revision, action } });
    const inventory = () => find('Archer').npcInventory?.inventory.items ?? [];
    const equip = (itemId: string) => {
      expect(applied(run({ kind: 'add', itemId, quantity: 1 }))).toBe(true);
      const id = inventory().find(e => e.itemId === itemId)?.instanceId ?? '';
      expect(applied(run({ kind: 'update', instanceId: id, quantity: 1, equipped: true, attuned: false }))).toBe(true);
      return id;
    };
    const roll = () => session.state.chat.filter(entry => entry.kind === 'attack_roll').at(-1);
    const shot = (instanceId: string, target: string) => ({ kind: 'weapon.attack' as const, instanceId, targetTokenId: find(target).id, mode: 'ranged' as const, twoHanded: false, visibility: 'public' as const });
    return { session, find, run, inventory, equip, roll, shot };
  }
  it('requires compatible ammunition, rejects excessive range without consuming, and deducts on hit or miss', () => {
    const { run, inventory, equip, roll, shot, find } = encounter();
    const bow = equip('shortbow');
    expect(applied(run(shot(bow, 'Normal'), ANA.playerId))).toBe(false);
    expect(applied(run({ kind: 'add', itemId: 'bolts', quantity: 1 }))).toBe(true);
    expect(applied(run(shot(bow, 'Normal'), ANA.playerId))).toBe(false);
    expect(applied(run({ kind: 'add', itemId: 'arrows', quantity: 2 }))).toBe(true);
    const rev = find('Archer').npcInventory?.revision ?? 0;
    expect(applied(run(shot(bow, 'Too far'), ANA.playerId))).toBe(false);
    expect(find('Archer').npcInventory?.revision).toBe(rev);
    expect(inventory().find(i => i.itemId === 'arrows')?.quantity).toBe(2);
    expect(applied(run(shot(bow, 'Long'), ANA.playerId))).toBe(true);
    expect(roll()).toMatchObject({ label: 'Shortbow', range: 'ranged' });
    expect(roll()?.disadvantage).toContain('Alcance longo');
    expect(inventory().find(i => i.itemId === 'arrows')?.quantity).toBe(1);
    expect(applied(run(shot(bow, 'Normal'), ANA.playerId, rev))).toBe(false);
    expect(applied(run(shot(bow, 'Close'), ANA.playerId))).toBe(true);
    expect(roll()?.disadvantage).toContain('Ataque à distância contra alvo adjacente');
    expect(inventory().some(i => i.itemId === 'arrows')).toBe(false);
    expect(inventory().find(i => i.itemId === 'bolts')?.quantity).toBe(1);
    expect(inventory().some(i => i.instanceId === bow)).toBe(true);
    expect(applied(run(shot(bow, 'Normal'), ANA.playerId))).toBe(false);
  });
  it('removes a thrown instance and its proficiency approval only for a valid ranged attack', () => {
    const { run, inventory, equip, shot, find, roll } = encounter();
    const spear = equip('javelin');
    expect(applied(run({ kind: 'weapon.proficiency', instanceId: spear, proficient: true }))).toBe(true);
    expect(applied(run(shot(spear, 'Too far'), ANA.playerId))).toBe(false);
    expect(inventory().some(i => i.instanceId === spear)).toBe(true);
    expect(applied(run(shot(spear, 'Normal'), ANA.playerId))).toBe(true);
    expect(roll()).toMatchObject({ label: 'Javelin', range: 'ranged' });
    expect(inventory().some(i => i.instanceId === spear)).toBe(false);
    expect(find('Archer').npcInventory?.weaponProficientIds).toBeUndefined();
    expect(applied(run(shot(spear, 'Normal'), ANA.playerId))).toBe(false);
  });
});


describe('HostSession: NPC magic weapon attacks', () => {
  it('derives enhancement from the selected base and variant and consumes base weapon ammunition', () => {
    const session = setup({ item: id => compendium.items.find(item => item.id === id), itemProblems: () => [], monsterExists: id => id === 'goblin_warrior', monsterHpMax: () => 7 });
    const { mapId } = withMap(session);
    for (const [name, x] of [['Mage archer', 100], ['Target', 400]] as const) {
      expect(applied(session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name, position: { x, y: 0 }, size: 'small', monsterId: 'goblin_warrior', ownerIds: name === 'Mage archer' ? [ANA.playerId] : [] } }))).toBe(true);
    }
    const tokenId = Object.values(session.state.tokens).find(t => t.name === 'Mage archer')?.id ?? '';
    const targetTokenId = Object.values(session.state.tokens).find(t => t.name === 'Target')?.id ?? '';
    const inv = () => session.state.tokens[tokenId]?.npcInventory;
    const run = (action: Extract<Intent, { kind: 'npc.inventory' }>['data']['action'], who = GM.playerId) =>
      session.handle(who, { kind: 'npc.inventory', data: { tokenId, expectedRevision: inv()?.revision ?? 0, action } });
    expect(applied(run({ kind: 'add', itemId: 'weapon_plus', baseItemId: 'shortbow', variantId: 'plus_2', quantity: 1 }))).toBe(true);
    const instanceId = inv()?.inventory.items[0]?.instanceId ?? '';
    expect(applied(run({ kind: 'update', instanceId, quantity: 1, equipped: true, attuned: false }))).toBe(true);
    expect(applied(run({ kind: 'weapon.proficiency', instanceId, proficient: true }))).toBe(true);
    expect(applied(run({ kind: 'add', itemId: 'arrows', quantity: 1 }))).toBe(true);
    expect(applied(run({ kind: 'weapon.attack', instanceId, targetTokenId, mode: 'ranged', twoHanded: false, visibility: 'public' }, ANA.playerId))).toBe(true);
    expect(session.state.chat.filter(e => e.kind === 'attack_roll').at(-1)).toMatchObject({ label: 'Weapon, +2 (Shortbow)', modifier: 6, range: 'ranged' });
    expect(inv()?.inventory.items.map(e => e.itemId)).toEqual(['weapon_plus']);
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });
});


describe('HostSession: NPC armor loadout', () => {
  it('requires GM selection, replaces rather than stacks AC, and clears inactive slots', () => {
    const session = setup({ item: id => compendium.items.find(item => item.id === id), itemProblems: () => [], monsterExists: id => id === 'goblin_warrior', monsterHpMax: () => 7 });
    const { mapId } = withMap(session);
    expect(applied(session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Guard', position: { x: 100, y: 0 }, size: 'small', monsterId: 'goblin_warrior', ownerIds: [ANA.playerId] } }))).toBe(true);
    const id = Object.values(session.state.tokens).find(t => t.name === 'Guard')?.id ?? '';
    const token = () => {
      const t = session.state.tokens[id];
      if (!t) throw new Error('Missing token');
      return t;
    };
    const run = (action: Extract<Intent, { kind: 'npc.inventory' }>['data']['action'], who = GM.playerId, revision = token().npcInventory?.revision ?? 0) => session.handle(who, { kind: 'npc.inventory', data: { tokenId: id, expectedRevision: revision, action } });
    const original = session.blockOf(token())?.ac;
    const dex = session.blockOf(token())?.abilities.dex ?? 10;
    const unarmored = 10 + Math.floor((dex - 10) / 2);
    const add = (itemId: string, extra: { baseItemId?: string; variantId?: string } = {}) => {
      expect(applied(run({ kind: 'add', itemId, quantity: 1, ...extra }))).toBe(true);
      const instanceId = token().npcInventory?.inventory.items.find(e => e.itemId === itemId)?.instanceId ?? '';
      expect(applied(run({ kind: 'update', instanceId, quantity: 1, equipped: true, attuned: false }))).toBe(true);
      return instanceId;
    };
    const armorId = add('armor_plus', { baseItemId: 'plate_armor', variantId: 'plus_2' });
    const shieldId = add('shield_plus', { variantId: 'plus_1' });
    const select = { kind: 'armor.select' as const, loadout: { armorId, shieldId } };
    expect(session.creatureOf(token())?.ac).toBe(original);
    expect(rejection(run(select, ANA.playerId))).toBe('not_allowed');
    expect(applied(run({ ...select, loadout: { armorId: shieldId, shieldId: armorId } }))).toBe(false);
    expect(applied(run(select))).toBe(true);
    expect(session.creatureOf(token())?.ac).toBe(23);
    expect(session.blockOf(token())?.ac).toBe(original);
    const trainedDex = saveOf(session, token(), 'dex', undefined);
    expect(applied(run({ ...select, loadout: { armorId, shieldId, armorTrained: false, shieldTrained: false } }))).toBe(true);
    expect(session.creatureOf(token())?.ac).toBe(20);
    expect(saveOf(session, token(), 'dex', undefined).disadvantage).toContain('Armadura sem treinamento');
    expect(saveOf(session, token(), 'str', undefined).disadvantage).toContain('Armadura sem treinamento');
    expect(saveOf(session, token(), 'wis', undefined).disadvantage).not.toContain('Armadura sem treinamento');
    expect(saveOf(session, token(), 'dex', undefined).input.modifier).toBe(trainedDex.input.modifier);
    const item = (key: string) => compendium.items.find(i => i.id === key);
    expect(tokenEquipmentRollEffects(session.blockOf(token()), token(), item, 'initiative')).toEqual([{ name: 'Armadura sem treinamento', effects: [{ type: 'disadvantage', target: 'initiative' }] }]);
    expect(tokenEquipmentRollEffects(session.blockOf(token()), token(), item, 'weapon')).toEqual([{ name: 'Armadura sem treinamento', effects: [{ type: 'disadvantage', target: 'attack.all' }] }]);
    expect(tokenEquipmentRollEffects(session.blockOf(token()), token(), item, 'other')).toEqual([]);
    expect(applied(run(select))).toBe(true);
    expect(applied(run({ kind: 'update', instanceId: armorId, quantity: 1, equipped: false, attuned: false }))).toBe(true);
    expect(token().npcInventory?.armorLoadout).toEqual({ armorId: null, shieldId });
    expect(session.creatureOf(token())?.ac).toBe(unarmored + 3);
    expect(applied(run({ kind: 'remove', instanceId: shieldId }))).toBe(true);
    expect(session.creatureOf(token())?.ac).toBe(unarmored);
    expect(applied(run({ kind: 'armor.select', loadout: null }))).toBe(true);
    expect(token().npcInventory?.armorLoadout).toBeUndefined();
    expect(session.creatureOf(token())?.ac).toBe(original);
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });
});


describe('HostSession: NPC saving throw equipment', () => {
  it('requires a separate GM approval and only applies active distinct equipment bonuses', () => {
    const session = setup({ item: id => compendium.items.find(item => item.id === id), itemProblems: () => [], monsterExists: id => id === 'goblin_warrior', monsterHpMax: () => 7 });
    const { mapId } = withMap(session);
    expect(applied(session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Guard', position: { x: 100, y: 0 }, size: 'small', monsterId: 'goblin_warrior', ownerIds: [ANA.playerId] } }))).toBe(true);
    const id = Object.values(session.state.tokens).find(t => t.name === 'Guard')?.id ?? '';
    const token = () => {
      const t = session.state.tokens[id];
      if (!t) throw new Error('Missing token');
      return t;
    };
    const run = (action: Extract<Intent, { kind: 'npc.inventory' }>['data']['action'], who = GM.playerId) => session.handle(who, { kind: 'npc.inventory', data: { tokenId: id, expectedRevision: token().npcInventory?.revision ?? 0, action } });
    const modifier = () => saveOf(session, token(), 'wis', undefined).input.modifier;
    const initial = modifier();
    expect(applied(run({ kind: 'add', itemId: 'ring_of_protection', quantity: 1 }))).toBe(true);
    const instanceId = token().npcInventory?.inventory.items[0]?.instanceId ?? '';
    expect(applied(run({ kind: 'update', instanceId, quantity: 1, equipped: true, attuned: true }))).toBe(true);
    expect(applied(run({ kind: 'defense.approve', instanceId, approved: true }))).toBe(true);
    expect(modifier()).toBe(initial);
    expect(rejection(run({ kind: 'save.approve', instanceId, approved: true }, ANA.playerId))).toBe('not_allowed');
    expect(applied(run({ kind: 'save.approve', instanceId, approved: true }))).toBe(true);
    expect(modifier()).toBe(initial + 1);
    expect(applied(run({ kind: 'update', instanceId, quantity: 1, equipped: false, attuned: false }))).toBe(true);
    expect(modifier()).toBe(initial);
    expect(applied(run({ kind: 'remove', instanceId }))).toBe(true);
    expect(token().npcInventory?.saveItemIds).toBeUndefined();
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });
});


describe('HostSession: NPC item spells and charges', () => {
  function fixture() {
    const session = setup({ item: id => compendium.items.find(item => item.id === id), itemProblems: () => [], monsterExists: id => id === 'goblin_warrior', monsterHpMax: () => 7 });
    const { mapId } = withMap(session);
    expect(applied(session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Caster', position: { x: 100, y: 0 }, size: 'small', monsterId: 'goblin_warrior', ownerIds: [ANA.playerId] } }))).toBe(true);
    const tokenId = Object.values(session.state.tokens).find(t => t.name === 'Caster')?.id ?? '';
    const token = () => {
      const t = session.state.tokens[tokenId];
      if (!t) throw new Error('Missing NPC');
      return t;
    };
    const run = (action: Extract<Intent, { kind: 'npc.inventory' }>['data']['action'], who = GM.playerId, revision = token().npcInventory?.revision ?? 0) => session.handle(who, { kind: 'npc.inventory', data: { tokenId, expectedRevision: revision, action } });
    const add = (itemId: string, attuned = false) => {
      expect(applied(run({ kind: 'add', itemId, quantity: 1 }))).toBe(true);
      const instanceId = token().npcInventory?.inventory.items.find(e => e.itemId === itemId)?.instanceId ?? '';
      expect(applied(run({ kind: 'update', instanceId, quantity: 1, equipped: true, attuned }))).toBe(true);
      return instanceId;
    };
    return { session, tokenId, token, run, add };
  }
  it('casts with fixed item attack bonus and recovers charges at dawn without revealing private inventory', () => {
    const { session, tokenId, token, run, add } = fixture();
    const instanceId = add('circlet_of_blasting');
    const cast = { kind: 'item.cast' as const, instanceId, spellId: 'scorching_ray', charges: 1 };
    const rev = token().npcInventory?.revision ?? 0;
    expect(rejection(run(cast, BRUNO.playerId))).toBe('not_allowed');
    expect(applied(run({ ...cast, charges: 0 }, ANA.playerId))).toBe(false);
    expect(applied(run(cast, ANA.playerId))).toBe(true);
    expect(session.state.chat.filter(e => e.kind === 'spell_cast').at(-1)).toMatchObject({ tokenId, spellId: 'scorching_ray', using: { item: 'Circlet of Blasting' }, effect: { attackBonus: 5 } });
    expect(token().npcInventory?.inventory.items[0]?.chargesSpent).toBe(1);
    expect(applied(run(cast, ANA.playerId, rev))).toBe(false);
    expect(applied(run(cast, ANA.playerId))).toBe(false);
    expect(rejection(run({ kind: 'item.charges', instanceId, change: 'restore', amount: 1 }, ANA.playerId))).toBe('not_allowed');
    expect(applied(session.handle(GM.playerId, { kind: 'items.dawn', data: {} }))).toBe(true);
    expect(token().npcInventory?.inventory.items[0]?.chargesSpent).toBe(0);
    const recovery = session.state.chat.findLast(e => e.kind === 'monster_action' && e.privateInventory);
    expect(recovery).toMatchObject({ actionName: 'Cargas ao amanhecer', tokenId });
    expect(recovery).not.toHaveProperty('inventoryRolls'); // Circlet recovers a fixed amount.
    expect(session.viewFor(BRUNO.playerId).chat.find(e => e.id === recovery?.id)?.kind).toBe('hidden_roll');
    expect(session.viewFor(ANA.playerId).chat.find(e => e.id === recovery?.id)?.kind).toBe('monster_action');
    expect(applied(run(cast, ANA.playerId))).toBe(true);
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });
  it('records the exact last charge roll for a cast and for a manual spend, without exposing inventory dice', () => {
    const { session, token, run, add } = fixture();
    const instanceId = add('wand_of_magic_missiles');
    expect(applied(run({ kind: 'item.charges', instanceId, change: 'spend', amount: 6 }))).toBe(true);
    expect(session.state.chat.findLast(e => e.kind === 'monster_action')?.inventoryRolls).toBeUndefined();
    expect(applied(run({ kind: 'item.cast', instanceId, spellId: 'magic_missile', charges: 1 }, ANA.playerId))).toBe(true);
    const cast = session.state.chat.findLast(e => e.kind === 'spell_cast');
    const charge = cast?.itemChargeRoll;
    expect(charge?.rolls).toEqual([{ sides: 20, value: charge?.total }]);
    expect(cast?.notes).toContain(`Última carga: d20 = ${charge?.total}`);
    expect(session.viewFor(ANA.playerId).chat.find(e => e.id === cast?.id)).toHaveProperty('itemChargeRoll');
    expect(session.viewFor(BRUNO.playerId).chat.find(e => e.id === cast?.id)).not.toHaveProperty('itemChargeRoll');

    if (token().npcInventory?.inventory.items.some(item => item.instanceId === instanceId)) {
      expect(applied(run({ kind: 'remove', instanceId }))).toBe(true);
    }
    const manualId = add('wand_of_magic_missiles');
    expect(applied(run({ kind: 'item.charges', instanceId: manualId, change: 'spend', amount: 7 }))).toBe(true);
    const manual = session.state.chat.findLast(e => e.kind === 'monster_action');
    const roll = manual?.inventoryRolls?.[0];
    expect(roll?.rolls).toEqual([{ sides: 20, value: roll?.total }]);
    expect(session.viewFor(ANA.playerId).chat.find(e => e.id === manual?.id)).toHaveProperty('inventoryRolls');
    expect(session.viewFor(BRUNO.playerId).chat.find(e => e.id === manual?.id)?.kind).toBe('hidden_roll');
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });
  it('requires attunement, preserves concentration and supports GM charge corrections', () => {
    const { session, token, run, add } = fixture();
    const instanceId = add('wand_of_binding');
    const cast = { kind: 'item.cast' as const, instanceId, spellId: 'hold_person', charges: 2 };
    expect(applied(run(cast, ANA.playerId))).toBe(false);
    expect(applied(run({ kind: 'update', instanceId, quantity: 1, equipped: true, attuned: true }))).toBe(true);
    expect(applied(run(cast, ANA.playerId))).toBe(true);
    expect(token().concentration?.spellId).toBe('hold_person');
    expect(session.state.chat.filter(e => e.kind === 'spell_cast').at(-1)).toMatchObject({ effect: { saveDc: 17 }, concentration: true });
    expect(token().npcInventory?.inventory.items[0]?.chargesSpent).toBe(2);
    expect(applied(run({ kind: 'item.charges', instanceId, change: 'restore', amount: 3 }))).toBe(false);
    expect(applied(run({ kind: 'item.charges', instanceId, change: 'restore', amount: 1 }))).toBe(true);
    expect(token().npcInventory?.inventory.items[0]?.chargesSpent).toBe(1);
    expect(applied(run({ kind: 'item.charges', instanceId, change: 'spend', amount: 7 }))).toBe(false);
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });
});


describe('HostSession: contextual NPC d20', () => {
  it('resolves the current block and conditions, checks ownership and preserves secret roll visibility', () => {
    const creature = compendium.creatures.find(c => c.id === 'goblin_warrior');
    if (!creature) throw new Error('Goblin Warrior ausente');
    const session = setup({
      monsterExists: id => id === creature.id,
      monsterHpMax: id => id === creature.id ? creature.hp.average : undefined,
      creature: id => id === creature.id ? creature : undefined,
    });
    const { mapId } = withMap(session);
    expect(applied(session.handle(GM.playerId, { kind: 'token.create', data: {
      mapId, name: 'Goblin', position: { x: 100, y: 0 }, size: 'small',
      monsterId: creature.id, ownerIds: [ANA.playerId],
    } }))).toBe(true);
    const tokenId = Object.values(session.state.tokens).find(t => t.monsterId === creature.id)?.id ?? '';
    const roll = (playerId: string, target: Extract<Intent, { kind: 'roll.npc_d20' }>['data']['target'], advantage = false, visibility: 'public' | 'gm' = 'public') =>
      session.handle(playerId, { kind: 'roll.npc_d20', data: { tokenId, target, advantage, visibility } });
    expect(rejection(roll(BRUNO.playerId, { kind: 'ability', ability: 'str' }))).toBe('not_allowed');
    expect(applied(session.handle(GM.playerId, { kind: 'condition.add', data: { target: { tokenId }, condition: 'poisoned' } }))).toBe(true);
    expect(applied(session.handle(GM.playerId, { kind: 'exhaustion.set', data: { target: { tokenId }, level: 1 } }))).toBe(true);
    const before = session.state;
    const token = before.tokens[tokenId];
    if (!token) throw new Error('Missing NPC token');
    const previews = npcRollPreviews(session, token);
    expect(previews).toHaveLength(31);
    expect(session.state).toBe(before);
    const preview = previews.find(row => row.target.kind === 'skill' && row.target.skill === 'stealth');
    expect(preview).toMatchObject({
      mode: 'disadvantage', modifier: (creature.skills.stealth ?? abilityModifier(creature.abilities.dex)) - 2,
    });
    expect(preview?.parts.some(part => part.value === -2)).toBe(true);
    expect(applied(roll(ANA.playerId, { kind: 'skill', skill: 'stealth' }))).toBe(true);
    expect(session.state.chat.at(-1)).toMatchObject({ modifier: preview?.modifier, mode: preview?.mode, parts: preview?.parts });
    expect(session.state.chat.at(-1)).toMatchObject({
      kind: 'npc_d20_roll', tokenId, mode: 'disadvantage',
      diceTerms: [{ sides: 20, count: 2, keep: 'kl1' }],
      modifier: (creature.skills.stealth ?? abilityModifier(creature.abilities.dex)) - 2,
    });
    expect(applied(roll(ANA.playerId, { kind: 'ability', ability: 'str' }, true, 'gm'))).toBe(true);
    expect(session.state.chat.at(-1)).toMatchObject({ kind: 'npc_d20_roll', tokenId, mode: 'normal', visibility: 'gm' });
    expect(session.viewFor(BRUNO.playerId).chat.at(-1)?.kind).toBe('hidden_roll');
    expect(session.viewFor(ANA.playerId).chat.at(-1)?.kind).toBe('npc_d20_roll');
    expect(applied(roll(GM.playerId, { kind: 'save', ability: 'dex' }))).toBe(true);
    expect(session.state.chat.at(-1)).toMatchObject({
      kind: 'npc_d20_roll', modifier: (creature.saves.dex ?? abilityModifier(creature.abilities.dex)) - 2,
      critical: false, fumble: false,
    });
    expect(applied(roll(GM.playerId, { kind: 'initiative' }))).toBe(true);
    expect(session.state.chat.at(-1)).toMatchObject({ kind: 'npc_d20_roll', modifier: creature.initiative - 2 });
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });

  it('applies ability- and skill-specific effects without leaking them into unrelated checks', () => {
    const effects = [{ name: 'Teste', effects: [
      { type: 'flat_bonus' as const, target: 'check.dex' as const, value: 2 },
      { type: 'advantage' as const, target: 'skill.stealth' as const },
      { type: 'd20_bonus' as const, target: 'skill.stealth' as const, dice: '1d4' },
    ] }];
    const state = { conditions: new Set<never>(), exhaustion: 0 };
    const dex = creatureD20({ label: 'base', modifier: 1 }, state, { kind: 'check', ability: 'dex', skill: 'stealth' }, {}, effects);
    expect(dex.input).toMatchObject({ modifier: 3, mode: 'advantage', bonusDice: [{ dice: '1d4' }] });
    const str = creatureD20({ label: 'base', modifier: 1 }, state, { kind: 'check', ability: 'str', skill: 'athletics' }, {}, effects);
    expect(str.input).toMatchObject({ modifier: 1, mode: 'normal' });
    expect(str.input.bonusDice).toBeUndefined();
  });
});


describe('HostSession: private NPC biography', () => {
  it('checks control, applies edits atomically and redacts private fields from views and patches', () => {
    const session = setup();
    const { mapId } = withMap(session);
    expect(applied(session.handle(GM.playerId, { kind: 'token.create', data: {
      mapId, name: 'Goblin', position: { x: 100, y: 0 }, size: 'small', monsterId: 'goblin', ownerIds: [ANA.playerId],
    } }))).toBe(true);
    const tokenId = Object.values(session.state.tokens).find(token => token.monsterId === 'goblin')?.id;
    if (!tokenId) throw new Error('Missing goblin token');
    const edit = (playerId: string, edits: Extract<Intent, { kind: 'npc.biography' }>['data']['edits']) =>
      session.handle(playerId, { kind: 'npc.biography', data: { tokenId, edits } });
    const first = [{ field: 'biography' as const, expected: '', value: 'Private history' }];
    expect(rejection(edit(BRUNO.playerId, first))).toBe('not_allowed');
    const saved = edit(ANA.playerId, first);
    expect(applied(saved)).toBe(true);
    expect(session.viewFor(ANA.playerId).tokens[tokenId]?.npcBiography).toEqual({ biography: 'Private history' });
    expect(session.viewFor(BRUNO.playerId).tokens[tokenId]?.npcBiography).toBeUndefined();
    if (!saved.change) throw new Error('Missing biography change');
    expect(JSON.stringify(session.patchFor(saved.change, BRUNO.playerId).ops)).not.toContain('Private history');
    expect(JSON.stringify(session.patchFor(saved.change, ANA.playerId).ops)).toContain('Private history');
    expect(applied(edit(GM.playerId, [{ field: 'appearance', expected: '', value: 'Green cloak' }, { field: 'biography', expected: '', value: 'Stale' }]))).toBe(false);
    expect(session.state.tokens[tokenId]?.npcBiography).toEqual({ biography: 'Private history' });
    const publish = (playerId: string, expected: string, value: string) =>
      session.handle(playerId, { kind: 'npc.public_biography', data: { tokenId, expected, value } });
    expect(rejection(publish(BRUNO.playerId, '', 'Unauthorized'))).toBe('not_allowed');
    expect(applied(publish(ANA.playerId, '', 'Known history'))).toBe(true);
    expect(session.state.tokens[tokenId]?.npcBiography).toEqual({ biography: 'Private history' });
    expect(session.state.tokens[tokenId]?.npcPublicBiography).toBe('Known history');
    expect(applied(publish(GM.playerId, '', 'Stale'))).toBe(false);
    expect(applied(publish(GM.playerId, 'Known history', ''))).toBe(true);
    expect(session.state.tokens[tokenId]?.npcPublicBiography).toBe('');
    expect(applied(edit(GM.playerId, [{ field: 'biography', expected: 'Private history', value: '' }]))).toBe(true);
    expect(session.state.tokens[tokenId]?.npcBiography).toEqual({});
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });
});

describe('HostSession: NPC journal pages', () => {
  it('uses per-page revisions, validates ownership and ordering, and projects shared pages only', () => {
    const session = setup();
    const { mapId } = withMap(session);
    expect(applied(session.handle(GM.playerId, { kind: 'token.create', data: {
      mapId, name: 'Goblin', position: { x: 100, y: 0 }, size: 'small', monsterId: 'goblin', ownerIds: [ANA.playerId],
    } }))).toBe(true);
    const tokenId = Object.values(session.state.tokens).find(token => token.monsterId === 'goblin')?.id;
    if (!tokenId) throw new Error('Missing goblin token');
    const privatePage = { title: 'Secret', content: 'Private journal', visibility: 'private' as const };
    const sharedPage = { title: 'Public', content: 'Known fact', visibility: 'shared' as const };
    const create = (who: string, entry: typeof privatePage | typeof sharedPage) =>
      session.handle(who, { kind: 'npc.journal.create', data: { tokenId, entry } });
    expect(rejection(create(BRUNO.playerId, privatePage))).toBe('not_allowed');
    const saved = create(ANA.playerId, privatePage);
    expect(applied(saved)).toBe(true);
    const first = session.state.tokens[tokenId]?.npcJournal?.[0];
    if (!first || !saved.change) throw new Error('Missing journal change');
    expect(first).toMatchObject({ ...privatePage, revision: 1 });
    expect(JSON.stringify(session.patchFor(saved.change, BRUNO.playerId).ops)).not.toContain('Private journal');
    expect(JSON.stringify(session.patchFor(saved.change, ANA.playerId).ops)).toContain('Private journal');
    expect(applied(create(GM.playerId, sharedPage))).toBe(true);
    const second = session.state.tokens[tokenId]?.npcJournal?.[0];
    if (!second) throw new Error('Missing public page');
    const update = (who: string, entryId: string, expectedRevision: number, entry: typeof privatePage | typeof sharedPage) =>
      session.handle(who, { kind: 'npc.journal.update', data: { tokenId, entryId, expectedRevision, entry } });
    expect(applied(update(GM.playerId, first.id, 1, { ...privatePage, content: 'New revision' }))).toBe(true);
    expect(applied(update(ANA.playerId, first.id, 1, privatePage))).toBe(false);
    const reorder = (expectedOrder: string[], order: string[]) => session.handle(GM.playerId, { kind: 'npc.journal.reorder', data: { tokenId, expectedOrder, order } });
    expect(applied(reorder([first.id, second.id], [second.id, first.id]))).toBe(false);
    expect(applied(reorder([second.id, first.id], [first.id, second.id]))).toBe(true);
    expect(session.state.tokens[tokenId]?.npcJournal?.map(entry => entry.id)).toEqual([first.id, second.id]);
    expect(session.state.tokens[tokenId]?.npcJournal?.[0]).toMatchObject({ content: 'New revision', revision: 2 });
    expect(applied(session.handle(GM.playerId, { kind: 'npc.journal.remove', data: { tokenId, entryId: first.id, expectedRevision: 1 } }))).toBe(false);
    expect(applied(session.handle(GM.playerId, { kind: 'npc.journal.remove', data: { tokenId, entryId: first.id, expectedRevision: 2 } }))).toBe(true);
    expect(session.state.tokens[tokenId]?.npcJournal).toEqual([second]);
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });
});

describe('HostSession: private homebrew item definition drafts', () => {
  const definition = {
    id: 'homebrew_training_sword', name: 'Training sword', kind: 'weapon' as const,
    category: 'martial' as const, attackKind: 'melee' as const,
    damage: { dice: '1d8', type: 'slashing' as const }, mastery: 'sap' as const,
    properties: ['versatile' as const], versatileDice: '1d10', activation: 'equipped' as const, effects: [],
  };
  it('authorizes only the GM and never sends private draft operations to players', () => {
    const session = setup();
    const create: Intent = { kind: 'item_definition.create', data: { definition } };
    expect(rejection(session.handle(ANA.playerId, create))).toBe('not_allowed');
    const result = session.handle(GM.playerId, create);
    expect(applied(result)).toBe(true);
    expect(Object.values(itemDrafts(session.state))).toHaveLength(1);
    expect(itemDrafts(session.viewFor(ANA.playerId))).toEqual({});
    if (!result.change) throw new Error('missing change');
    expect(session.patchFor(result.change, ANA.playerId).ops).toEqual([]);
    expect(rejection(session.handle(GM.playerId, create))).toBe('rule_violation');
  });
  it('validates translated native fields, preserves unedited data and rejects stale writes', () => {
    const session = setup();
    expect(applied(session.handle(GM.playerId, { kind: 'item_definition.create', data: { definition } }))).toBe(true);
    const draft = Object.values(itemDrafts(session.state))[0];
    if (!draft) throw new Error('missing draft');
    const request = { draftId: draft.id, expectedRevision: 1 };
    expect(rejection(session.handle(GM.playerId, { kind: 'item_definition.patch', data: { ...request, patch: { details: { damage: 'invalid' } } } }))).toBe('rule_violation');
    expect(itemDrafts(session.state)[draft.id]).toEqual(draft);
    expect(applied(session.handle(GM.playerId, { kind: 'item_definition.patch', data: { ...request, patch: { name: 'Edited', details: { damage: '2d6', mastery: 'graze' } } } }))).toBe(true);
    expect(itemDrafts(session.state)[draft.id]).toMatchObject({ revision: 2, definition: { name: 'Edited', damage: { dice: '2d6', type: 'slashing' }, versatileDice: '1d10', mastery: 'graze' } });
    expect(rejection(session.handle(GM.playerId, { kind: 'item_definition.remove', data: request }))).toBe('rule_violation');
    expect(applied(session.handle(GM.playerId, { kind: 'item_definition.remove', data: { ...request, expectedRevision: 2 } }))).toBe(true);
    expect(itemDrafts(session.state)).toEqual({});
  });
});

describe('HostSession: publication of homebrew items', () => {
  it('publishes an immutable native weapon atomically and exposes it to players', () => {
    const session = setup({
      item: (id, state) => campaignCompendium(compendium, state?.content).items.find(item => item.id === id),
      itemProblems: (entry, state) => inventoryEntryProblems(entry, campaignCompendium(compendium, state?.content)),
      characterSheet: (character, state) => characterSheet(character, campaignCompendium(compendium, state?.content)).sheet ?? undefined,
    });
    const definition = {
      id: 'homebrew_wooden_sword', name: 'Wooden sword', kind: 'weapon' as const,
      category: 'simple' as const, attackKind: 'melee' as const,
      damage: { dice: '1d6', type: 'bludgeoning' as const }, mastery: 'sap' as const,
      properties: [], activation: 'equipped' as const, effects: [],
    };
    expect(applied(session.handle(GM.playerId, { kind: 'item_definition.create', data: { definition } }))).toBe(true);
    const draft = Object.values(itemDrafts(session.state))[0];
    if (!draft) throw new Error('missing draft');
    const publish: Intent = { kind: 'item_definition.publish', data: { draftId: draft.id, expectedRevision: 1 } };
    expect(session.deps.item(definition.id)).toBeUndefined();
    expect(applied(session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Test character' } }))).toBe(true);
    const characterId = Object.keys(session.state.characters)[0] ?? '';
    const add: Intent = { kind: 'inventory.add', data: { characterId, itemId: definition.id } };
    expect(rejection(session.handle(ANA.playerId, add))).toBe('rule_violation');
    expect(rejection(session.handle(ANA.playerId, publish))).toBe('not_allowed');
    const result = session.handle(GM.playerId, publish);
    expect(applied(result)).toBe(true);
    expect(itemDrafts(session.state)).toEqual({});
    expect(session.deps.item(definition.id)).toEqual(definition);
    expect(session.deps.itemProblems({ itemId: definition.id })).toEqual([]);
    expect(publishedItems(session.viewFor(ANA.playerId))[draft.id]?.definition).toEqual(definition);
    if (!result.change) throw new Error('missing change');
    expect(session.patchFor(result.change, ANA.playerId).ops).toContainEqual({ op: 'add', path: `/content/${draft.id}`, value: session.state.content?.[draft.id] });
    expect(applied(session.handle(ANA.playerId, add))).toBe(true);
    expect(session.state.characters[characterId]?.inventory.items).toMatchObject([{ itemId: definition.id, quantity: 1 }]);
    expect(rejection(session.handle(GM.playerId, publish))).toBe('rule_violation');
    expect(rejection(session.handle(GM.playerId, { kind: 'item_definition.create', data: { definition } }))).toBe('rule_violation');
    expect(compendium.items.some(item => item.id === definition.id)).toBe(false);
  });
  it('publishes fixed magic equipment with native base resolution and rejects a mismatched base', () => {
    const session = setup({
      item: (id, state) => campaignCompendium(compendium, state?.content).items.find(item => item.id === id),
      itemProblems: (entry, state) => inventoryEntryProblems(entry, campaignCompendium(compendium, state?.content)),
      characterSheet: (character, state) => characterSheet(character, campaignCompendium(compendium, state?.content)).sheet ?? undefined,
    });
    const definition = DraftItemDefinitionSchema.parse({
      id: 'homebrew_enchanted_sword', name: 'Enchanted sword', kind: 'magic_item', category: 'weapon',
      rarity: 'rare', activation: 'equipped', base: { kind: 'weapon', ids: ['longsword'] },
      effects: [{ type: 'flat_bonus', target: 'attack.weapon', value: 2 }, { type: 'flat_bonus', target: 'damage.weapon', value: 2 }],
    });
    expect(applied(session.handle(GM.playerId, { kind: 'item_definition.create', data: { definition } }))).toBe(true);
    const draft = Object.values(itemDrafts(session.state))[0];
    if (!draft) throw new Error('missing draft');
    const publish: Intent = { kind: 'item_definition.publish', data: { draftId: draft.id, expectedRevision: 1 } };
    expect(rejection(session.handle(ANA.playerId, publish))).toBe('not_allowed');
    expect(applied(session.handle(GM.playerId, publish))).toBe(true);
    expect(session.deps.itemProblems({ itemId: definition.id })).toEqual([]);
    expect(session.deps.itemProblems({ itemId: definition.id, baseItemId: 'handaxe' })).not.toEqual([]);
    expect(applied(session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Owner' } }))).toBe(true);
    const characterId = Object.keys(session.state.characters)[0] ?? '';
    expect(rejection(session.handle(ANA.playerId, { kind: 'inventory.add', data: { characterId, itemId: definition.id, baseItemId: 'handaxe' } }))).toBe('rule_violation');
    expect(applied(session.handle(ANA.playerId, { kind: 'inventory.add', data: { characterId, itemId: definition.id } }))).toBe(true);
    expect(session.state.characters[characterId]?.inventory.items).toMatchObject([{ itemId: definition.id, quantity: 1 }]);
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
    expect(compendium.items.some(item => item.id === definition.id)).toBe(false);
  });
  it('rejects out-of-scope or excessive damage definitions without consuming their draft', () => {
    const session = setup();
    const definition = {
      id: 'homebrew_unsafe_weapon', name: 'Test', kind: 'weapon' as const,
      category: 'simple' as const, attackKind: 'melee' as const,
      damage: { dice: '999999d6', type: 'slashing' as const }, mastery: 'sap' as const,
      properties: [], activation: 'equipped' as const, effects: [],
    };
    expect(applied(session.handle(GM.playerId, { kind: 'item_definition.create', data: { definition } }))).toBe(true);
    const draft = Object.values(itemDrafts(session.state))[0];
    if (!draft) throw new Error('missing draft');
    expect(rejection(session.handle(GM.playerId, { kind: 'item_definition.publish', data: { draftId: draft.id, expectedRevision: 1 } }))).toBe('rule_violation');
    expect(itemDrafts(session.state)[draft.id]).toEqual(draft);
    expect(publishedItems(session.state)).toEqual({});
  });
});

describe('HostSession: revision and copying of published homebrew items', () => {
  it('updates public text and preserves identity, mechanics and existing inventory; forks private rules', () => {
    const session = setup({
      item: (id, state) => campaignCompendium(compendium, state?.content).items.find(item => item.id === id),
      itemProblems: (entry, state) => inventoryEntryProblems(entry, campaignCompendium(compendium, state?.content)),
      characterSheet: (character, state) => characterSheet(character, campaignCompendium(compendium, state?.content)).sheet ?? undefined,
    });
    const definition = {
      id: 'homebrew_revision_sword', name: 'Sword', kind: 'weapon' as const, category: 'simple' as const, attackKind: 'melee' as const,
      damage: { dice: '1d6', type: 'slashing' as const }, mastery: 'sap' as const, properties: [], activation: 'equipped' as const, effects: [],
    };
    expect(applied(session.handle(GM.playerId, { kind: 'item_definition.create', data: { definition } }))).toBe(true);
    const draft = Object.values(itemDrafts(session.state))[0];
    if (!draft) throw new Error('missing draft');
    expect(applied(session.handle(GM.playerId, { kind: 'item_definition.publish', data: { draftId: draft.id, expectedRevision: 1 } }))).toBe(true);
    expect(applied(session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Owner' } }))).toBe(true);
    const characterId = Object.keys(session.state.characters)[0] ?? '';
    expect(applied(session.handle(ANA.playerId, { kind: 'inventory.add', data: { characterId, itemId: definition.id } }))).toBe(true);
    const before = structuredClone(session.state.characters[characterId]?.inventory);
    const revise: Intent = { kind: 'item_definition.revise', data: { publishedId: draft.id, expectedRevision: 1, patch: { name: 'Revised sword' } } };
    expect(rejection(session.handle(ANA.playerId, revise))).toBe('not_allowed');
    const result = session.handle(GM.playerId, revise);
    expect(applied(result)).toBe(true);
    expect(session.state.characters[characterId]?.inventory).toEqual(before);
    expect(session.deps.item(definition.id)).toEqual({ ...definition, name: 'Revised sword' });
    expect(publishedItems(session.viewFor(ANA.playerId))[draft.id]).toMatchObject({ revision: 2, definition: { name: 'Revised sword' } });
    if (!result.change) throw new Error('missing revision change');
    expect(session.patchFor(result.change, ANA.playerId).ops).toContainEqual({ op: 'add', path: `/content/${draft.id}`, value: session.state.content?.[draft.id] });
    expect(rejection(session.handle(GM.playerId, revise))).toBe('rule_violation');
    const fork: Intent = { kind: 'item_definition.fork', data: { publishedId: draft.id, expectedRevision: 2 } };
    expect(rejection(session.handle(ANA.playerId, fork))).toBe('not_allowed');
    expect(rejection(session.handle(GM.playerId, { ...fork, data: { ...fork.data, expectedRevision: 1 } }))).toBe('rule_violation');
    const copied = session.handle(GM.playerId, fork);
    expect(applied(copied)).toBe(true);
    if (!copied.change) throw new Error('missing fork change');
    expect(session.patchFor(copied.change, ANA.playerId).ops).toEqual([]);
    const copy = Object.values(itemDrafts(session.state))[0];
    if (!copy) throw new Error('missing copied draft');
    expect(copy.definition.id).not.toBe(definition.id);
    expect(copy.revision).toBe(1);
    expect(session.deps.item(copy.definition.id)).toBeUndefined();
    expect(applied(session.handle(GM.playerId, { kind: 'item_definition.patch', data: { draftId: copy.id, expectedRevision: 1, patch: { details: { damage: '2d6' } } } }))).toBe(true);
    expect(applied(session.handle(GM.playerId, { kind: 'item_definition.publish', data: { draftId: copy.id, expectedRevision: 2 } }))).toBe(true);
    expect(session.deps.item(copy.definition.id)).toMatchObject({ damage: { dice: '2d6' } });
    expect(session.deps.item(definition.id)).toMatchObject({ damage: { dice: '1d6' } });
    expect(session.state.characters[characterId]?.inventory).toEqual(before);
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });
});

describe('HostSession: NPC published fixed magical equipment', () => {
  it('uses campaign definitions for a native ranged attack and explicit armor selection', () => {
    const session = setup({
      item: (id, state) => campaignCompendium(compendium, state?.content).items.find(i => i.id === id),
      itemProblems: (entry, state) => inventoryEntryProblems(entry, campaignCompendium(compendium, state?.content)),
      monsterExists: id => id === 'goblin_warrior', monsterHpMax: () => 7,
    });
    const { mapId } = withMap(session);
    for (const [name, x] of [['Custom guard', 100], ['Target', 400]] as const) {
      expect(applied(session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name, position: { x, y: 0 },
        size: 'small', monsterId: 'goblin_warrior', ownerIds: name === 'Custom guard' ? [ANA.playerId] : [] } }))).toBe(true);
    }
    const tokenId = Object.values(session.state.tokens).find(t => t.name === 'Custom guard')?.id ?? '';
    const targetTokenId = Object.values(session.state.tokens).find(t => t.name === 'Target')?.id ?? '';
    const token = () => {
      const value = session.state.tokens[tokenId];
      if (!value) throw new Error('Missing guard');
      return value;
    };
    const run = (action: Extract<Intent, { kind: 'npc.inventory' }>['data']['action'], who = GM.playerId) =>
      session.handle(who, { kind: 'npc.inventory', data: { tokenId, expectedRevision: token().npcInventory?.revision ?? 0, action } });
    const publish = (definition: ReturnType<typeof DraftItemDefinitionSchema.parse>) => {
      expect(applied(session.handle(GM.playerId, { kind: 'item_definition.create', data: { definition } }))).toBe(true);
      const draft = Object.values(itemDrafts(session.state)).find(d => d.definition.id === definition.id);
      if (!draft) throw new Error('Missing draft');
      expect(applied(session.handle(GM.playerId, { kind: 'item_definition.publish', data: { draftId: draft.id, expectedRevision: draft.revision } }))).toBe(true);
      expect(applied(run({ kind: 'add', itemId: definition.id, quantity: 1 }))).toBe(true);
      const instanceId = token().npcInventory?.inventory.items.find(e => e.itemId === definition.id)?.instanceId ?? '';
      expect(applied(run({ kind: 'update', instanceId, quantity: 1, equipped: true, attuned: false }))).toBe(true);
      return instanceId;
    };
    const bow = publish(DraftItemDefinitionSchema.parse({ id: 'homebrew_guard_bow', name: 'Guard bow', kind: 'magic_item',
      category: 'weapon', rarity: 'uncommon', activation: 'equipped', base: { kind: 'weapon', ids: ['shortbow'] },
      effects: [{ type: 'flat_bonus', target: 'attack.weapon', value: 2 }, { type: 'flat_bonus', target: 'damage.weapon', value: 2 }] }));
    expect(applied(run({ kind: 'weapon.proficiency', instanceId: bow, proficient: true }))).toBe(true);
    expect(applied(run({ kind: 'add', itemId: 'arrows', quantity: 1 }))).toBe(true);
    expect(applied(run({ kind: 'weapon.attack', instanceId: bow, targetTokenId, mode: 'ranged', twoHanded: false, visibility: 'public' }, ANA.playerId))).toBe(true);
    expect(session.state.chat.filter(e => e.kind === 'attack_roll').at(-1)).toMatchObject({ label: 'Guard bow (Shortbow)', modifier: 6, range: 'ranged' });
    expect(token().npcInventory?.inventory.items.some(e => e.itemId === 'arrows')).toBe(false);
    const armorId = publish(DraftItemDefinitionSchema.parse({ id: 'homebrew_guard_plate', name: 'Guard plate', kind: 'magic_item',
      category: 'armor', rarity: 'uncommon', activation: 'equipped', base: { kind: 'armor', ids: ['plate_armor'] },
      effects: [{ type: 'flat_bonus', target: 'ac', value: 2 }] }));
    const shieldId = publish(DraftItemDefinitionSchema.parse({ id: 'homebrew_guard_shield', name: 'Guard shield', kind: 'magic_item',
      category: 'armor', rarity: 'uncommon', activation: 'equipped', base: { kind: 'armor', ids: ['shield'] },
      effects: [{ type: 'flat_bonus', target: 'ac', value: 1 }] }));
    const original = session.blockOf(token())?.ac;
    const select = { kind: 'armor.select' as const, loadout: { armorId, shieldId } };
    expect(rejection(run(select, ANA.playerId))).toBe('not_allowed');
    expect(applied(run(select))).toBe(true);
    expect(session.creatureOf(token())?.ac).toBe(23);
    expect(session.blockOf(token())?.ac).toBe(original);
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });
});

describe('HostSession: NPC published homebrew restoration', () => {
  it('uses a bounded restoration on self, preserving unrelated conditions and rejecting stale or unauthorized use', () => {
    const session = setup({
      item: (id, state) => campaignCompendium(compendium, state?.content).items.find(i => i.id === id),
      itemProblems: (entry, state) => inventoryEntryProblems(entry, campaignCompendium(compendium, state?.content)),
      monsterExists: id => id === 'goblin_warrior', monsterHpMax: () => 7,
    });
    const { mapId } = withMap(session);
    expect(applied(session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Guard', position: { x: 100, y: 0 },
      size: 'small', monsterId: 'goblin_warrior', ownerIds: [ANA.playerId] } }))).toBe(true);
    const tokenId = Object.values(session.state.tokens).find(t => t.name === 'Guard')?.id ?? '';
    const token = () => {
      const value = session.state.tokens[tokenId];
      if (!value) throw new Error('Missing guard');
      return value;
    };
    const run = (action: Extract<Intent, { kind: 'npc.inventory' }>['data']['action'], who = GM.playerId, revision = token().npcInventory?.revision ?? 0) =>
      session.handle(who, { kind: 'npc.inventory', data: { tokenId, expectedRevision: revision, action } });
    const definition = DraftItemDefinitionSchema.parse({ id: 'homebrew_npc_restore', name: 'Restore', kind: 'magic_item',
      category: 'potion', rarity: 'rare', activation: 'carried', consumable: true,
      use: { targets: 'one', parts: [{ kind: 'restore', conditions: ['poisoned'], exhaustion: true }] } });
    expect(applied(session.handle(GM.playerId, { kind: 'item_definition.create', data: { definition } }))).toBe(true);
    const draft = Object.values(itemDrafts(session.state))[0];
    if (!draft) throw new Error('Missing draft');
    expect(applied(session.handle(GM.playerId, { kind: 'item_definition.publish', data: { draftId: draft.id, expectedRevision: draft.revision } }))).toBe(true);
    expect(applied(run({ kind: 'add', itemId: definition.id, quantity: 2 }))).toBe(true);
    const instanceId = token().npcInventory?.inventory.items[0]?.instanceId ?? '';
    const use = { kind: 'use.restore' as const, instanceId };
    const quantity = () => token().npcInventory?.inventory.items.find(e => e.instanceId === instanceId)?.quantity;
    for (const condition of ['poisoned', 'prone'] as const) expect(applied(session.handle(GM.playerId, { kind: 'condition.add', data: { target: { tokenId }, condition } }))).toBe(true);
    expect(applied(session.handle(GM.playerId, { kind: 'exhaustion.set', data: { target: { tokenId }, level: 2 } }))).toBe(true);
    const revision = token().npcInventory?.revision ?? 0;
    expect(rejection(run(use, BRUNO.playerId))).toBe('not_allowed');
    expect(applied(run(use, ANA.playerId, revision - 1))).toBe(false);
    expect(applied(run({ kind: 'use.heal', instanceId }, ANA.playerId))).toBe(false);
    expect(quantity()).toBe(2);
    const hp = token().hp;
    expect(applied(run(use, ANA.playerId))).toBe(true);
    expect(quantity()).toBe(1);
    expect(token().conditions.active.map(c => c.condition)).toEqual(['prone']);
    expect(token().conditions.exhaustion).toBe(0);
    expect(token().hp).toEqual(hp);
    expect(applied(run(use, ANA.playerId, revision))).toBe(false);
    expect(quantity()).toBe(1);
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });
});

describe('HostSession: NPC published homebrew passive effects', () => {
  it('requires separate GM approval and activation for initiative and condition immunity', () => {
    const session = setup({
      item: (id, state) => campaignCompendium(compendium, state?.content).items.find(i => i.id === id),
      itemProblems: (entry, state) => inventoryEntryProblems(entry, campaignCompendium(compendium, state?.content)),
      monsterExists: id => id === 'goblin_warrior', monsterHpMax: () => 7,
    });
    const { mapId } = withMap(session);
    expect(applied(session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Guard', position: { x: 100, y: 0 },
      size: 'small', monsterId: 'goblin_warrior', ownerIds: [ANA.playerId] } }))).toBe(true);
    const tokenId = Object.values(session.state.tokens).find(t => t.name === 'Guard')?.id ?? '';
    const token = () => {
      const value = session.state.tokens[tokenId];
      if (!value) throw new Error('Missing guard');
      return value;
    };
    const run = (action: Extract<Intent, { kind: 'npc.inventory' }>['data']['action'], who = GM.playerId) =>
      session.handle(who, { kind: 'npc.inventory', data: { tokenId, expectedRevision: token().npcInventory?.revision ?? 0, action } });
    const definition = DraftItemDefinitionSchema.parse({ id: 'homebrew_guard_charm', name: 'Charm', kind: 'magic_item',
      category: 'wondrous', rarity: 'uncommon', activation: 'equipped', effects: [
        { type: 'flat_bonus', target: 'initiative', value: 2 }, { type: 'immunity', condition: 'poisoned' }, { type: 'flat_bonus', target: 'ac', value: 1 }] });
    expect(applied(session.handle(GM.playerId, { kind: 'item_definition.create', data: { definition } }))).toBe(true);
    const draft = Object.values(itemDrafts(session.state))[0];
    if (!draft) throw new Error('Missing draft');
    expect(applied(session.handle(GM.playerId, { kind: 'item_definition.publish', data: { draftId: draft.id, expectedRevision: draft.revision } }))).toBe(true);
    expect(applied(run({ kind: 'add', itemId: definition.id, quantity: 1 }))).toBe(true);
    const instanceId = token().npcInventory?.inventory.items[0]?.instanceId ?? '';
    const equip = (equipped: boolean) => run({ kind: 'update', instanceId, quantity: 1, equipped, attuned: false });
    const approve = { kind: 'passive.approve' as const, instanceId, approved: true };
    const initiative = () => npcRollPreviews(session, token()).find(row => row.target.kind === 'initiative')?.modifier ?? 0;
    const immune = () => session.creatureOf(token())?.defenses.conditionImmunities.some(row => row.condition === 'poisoned');
    const initial = initiative(), ac = session.creatureOf(token())?.ac;
    expect(applied(run(approve))).toBe(false);
    expect(applied(equip(true))).toBe(true);
    expect(applied(run({ kind: 'defense.approve', instanceId, approved: true }))).toBe(true);
    expect(initiative()).toBe(initial);
    expect(immune()).toBe(false);
    expect(rejection(run(approve, ANA.playerId))).toBe('not_allowed');
    expect(applied(run(approve))).toBe(true);
    expect(initiative()).toBe(initial + 2);
    expect(immune()).toBe(true);
    expect(session.creatureOf(token())?.ac).toBe((ac ?? 0) + 1);
    expect(rejection(session.handle(ANA.playerId, { kind: 'condition.add', data: { target: { tokenId }, condition: 'poisoned' } }))).toBe('rule_violation');
    expect(applied(session.handle(ANA.playerId, { kind: 'roll.npc_d20', data: { tokenId, target: { kind: 'initiative' }, visibility: 'public' } }))).toBe(true);
    expect(session.state.chat.at(-1)).toMatchObject({ kind: 'npc_d20_roll', modifier: initial + 2 });
    expect(applied(equip(false))).toBe(true);
    expect(initiative()).toBe(initial);
    expect(immune()).toBe(false);
    expect(applied(equip(true))).toBe(true);
    expect(applied(run({ ...approve, approved: false }))).toBe(true);
    expect(initiative()).toBe(initial);
    expect(immune()).toBe(false);
    expect(applied(run(approve))).toBe(true);
    expect(applied(run({ kind: 'remove', instanceId }))).toBe(true);
    expect(token().npcInventory?.passiveItemIds).toBeUndefined();
    expect(session.blockOf(token())?.initiative).toBe(initial);
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });
});

describe('Encounter summary and description', () => {
  it('edits private narrative only, rejects stale or unauthorized writes and copies it to instantiated encounters', () => {
    const session=setup({monsterExists:id=>id==='goblin_warrior',monsterHpMax:()=>7});
    const {mapId}=withMap(session);
    const run=(intent:Intent)=>session.handle(GM.playerId,intent);
    expect(applied(run({kind:'encounter.create',data:{name:'Patrulha',description:'Antigo',mapId,tokenIds:[]}}))).toBe(true);
    const source=Object.values(session.state.encounters??{})[0];
    if(!source)throw new Error('No encounter');
    expect(source.summary).toBeUndefined();
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
    const blueprint={variants:[{name:'Normal',loot:[],enemies:[{monsterId:'goblin_warrior',min:1,positions:[{x:0,y:0}],equipment:[]}]}]};
    expect(applied(run({kind:'encounter.blueprint.save',data:{encounterId:source.id,expectedRevision:1,blueprint}}))).toBe(true);
    const prior=session.state.encounters?.[source.id];
    const intent:Intent={kind:'encounter.description',data:{encounterId:source.id,expectedRevision:2,summary:'**Emboscada**',description:'Segredo do mestre'}};
    expect(rejection(session.handle(ANA.playerId,intent))).toBe('not_allowed');
    expect(applied(run(intent))).toBe(true);
    expect(session.state.encounters?.[source.id]).toEqual({...prior,revision:3,summary:'**Emboscada**',description:'Segredo do mestre'});
    expect(rejection(run(intent))).toBe('rule_violation');
    expect(session.viewFor(ANA.playerId).encounters).toEqual({});
    expect(applied(run({kind:'encounter.update',data:{encounterId:source.id,expectedRevision:3,name:'Guardas',description:'Segredo do mestre',mapId,tokenIds:[]}}))).toBe(true);
    expect(session.state.encounters?.[source.id]?.summary).toBe('**Emboscada**');
    expect(applied(run({kind:'encounter.instantiate',data:{encounterId:source.id,expectedRevision:4,mapId,variant:'Normal',origin:{x:0,y:200}}}))).toBe(true);
    const placed=Object.values(session.state.encounters??{}).find(e=>e.id!==source.id);
    expect(placed).toMatchObject({summary:'**Emboscada**',description:'Segredo do mestre'});
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });
});

describe('Shared inventory identification', () => {
  it('lets the character owner customize only identified copies, including stored items, without altering rules', () => {
    const session = setup({ item: id => compendium.items.find(item => item.id === id), itemProblems: () => [] });
    const owner = (intent: Intent) => session.handle(ANA.playerId, intent);
    const gm = (intent: Intent) => session.handle(GM.playerId, intent);
    expect(applied(owner({ kind: 'character.create', data: { name: 'Ana' } }))).toBe(true);
    const characterId = Object.keys(session.state.characters)[0] ?? '';
    expect(applied(owner({ kind: 'inventory.add', data: { characterId, itemId: 'rope' } }))).toBe(true);
    expect(applied(owner({ kind: 'inventory.add', data: { characterId, itemId: 'backpack' } }))).toBe(true);
    const inventory = () => session.state.characters[characterId]?.inventory;
    const rope = inventory()?.items.find(entry => entry.itemId === 'rope');
    const backpack = inventory()?.items.find(entry => entry.itemId === 'backpack');
    if (!rope || !backpack) throw new Error('Missing items');
    const holder = { kind: 'character', id: characterId } as const;
    const appearance = { name: 'Minha corda', description: '**Resistente**' };
    const intent: Intent = { kind:'inventory.appearance', data:{holder,instanceId:rope.instanceId,appearance,expectedAppearance:null} };
    expect(rejection(session.handle(BRUNO.playerId,intent))).toBe('not_allowed');
    expect(applied(owner(intent))).toBe(true);
    expect(inventory()?.items.find(entry => entry.instanceId === rope.instanceId)).toEqual({...rope,appearance});
    expect(rejection(owner(intent))).toBe('rule_violation');
    const identification = { identified:false,name:'Corda antiga',description:'Desconhecida' };
    const identify: Intent = {kind:'inventory.identification',data:{holder,instanceId:rope.instanceId,identification,expectedIdentification:null}};
    expect(rejection(owner(identify))).toBe('not_allowed');
    expect(applied(gm(identify))).toBe(true);
    const clear: Intent = {...intent,data:{...intent.data,appearance:null,expectedAppearance:appearance}};
    expect(rejection(owner(clear))).toBe('rule_violation');
    expect(applied(gm({...identify,data:{...identify.data,expectedIdentification:identification,identification:{...identification,identified:true}}}))).toBe(true);
    expect(applied(owner({kind:'container.open',data:{characterId,instanceId:backpack.instanceId}}))).toBe(true);
    expect(applied(owner({kind:'container.transfer',data:{characterId,instanceId:rope.instanceId,sourceId:null,destinationId:backpack.instanceId,quantity:1,expectedQuantity:1}}))).toBe(true);
    expect(rejection(session.handle(BRUNO.playerId,clear))).toBe('not_allowed');
    expect(applied(owner(clear))).toBe(true);
    expect(inventory()?.containers?.[0]?.items[0]).toMatchObject({instanceId:rope.instanceId,itemId:'rope',quantity:1});
    expect(inventory()?.containers?.[0]?.items[0]?.appearance).toBeUndefined();
    expect(applied(owner({...intent,data:{...intent.data,instanceId:backpack.instanceId,appearance:{name:'Minha mochila'}}}))).toBe(true);
    expect(inventory()?.containers?.[0]?.shell.appearance).toEqual({name:'Minha mochila'});
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });

  it('validates and persists an identified copy appearance, then retains it through stock transfer', () => {
    const session = setup({ item: id => compendium.items.find(item => item.id === id), itemProblems: () => [],
      readAsset: sha => sha === KNOWN_IMAGE ? Buffer.from([137,80,78,71,13,10,26,10]) : undefined });
    const run = (intent: Intent) => session.handle(GM.playerId, intent);
    expect(applied(run({ kind: 'character.create', data: { name: 'Hero' } }))).toBe(true);
    const characterId = Object.keys(session.state.characters)[0] ?? '';
    expect(applied(run({ kind: 'inventory.add', data: { characterId, itemId: 'rope' } }))).toBe(true);
    const instanceId = session.state.characters[characterId]?.inventory.items[0]?.instanceId ?? '';
    const appearance = { name: 'Corda da alvorada', description: '**Linda**', artwork: KNOWN_IMAGE };
    const intent: Intent = { kind: 'inventory.appearance', data: { holder: {kind:'character',id:characterId}, instanceId, expectedAppearance: null, appearance } };
    expect(rejection(session.handle(ANA.playerId, intent))).toBe('not_allowed');
    expect(rejection(run({ ...intent, data: { ...intent.data, appearance: {...appearance, artwork: UNKNOWN_IMAGE} } }))).toBe('rule_violation');
    expect(applied(run(intent))).toBe(true);
    expect(rejection(run(intent))).toBe('rule_violation');
    expect(session.state.characters[characterId]?.inventory.items[0]).toMatchObject({ itemId:'rope', instanceId, appearance });
    expect(sessionAssets(session.state)).toContain(KNOWN_IMAGE);
    const concealed = structuredClone(session.state);
    const concealedEntry = concealed.characters[characterId]?.inventory.items[0];
    if (!concealedEntry) throw new Error('Missing concealed copy');
    concealedEntry.identification = { identified:false, name:'Corda antiga', description:'' };
    expect(sessionAssets(concealed, false)).not.toContain(KNOWN_IMAGE);
    expect(applied(run({ kind: 'inventory.add', data: { characterId, itemId: 'rope' } }))).toBe(true);
    expect(session.state.characters[characterId]?.inventory.items).toHaveLength(2);
    expect(applied(run({ kind: 'group.create', data: { name: 'Grupo', description: '', memberIds: [characterId] } }))).toBe(true);
    const groupId = Object.keys(session.state.groups ?? {})[0] ?? '';
    expect(applied(run({ kind: 'group.transfer', data: { groupId, characterId, instanceId, quantity: 1, expectedQuantity: 1, expectedRevision: 1, direction: 'deposit' } }))).toBe(true);
    expect(session.state.groups?.[groupId]?.inventory.items[0]).toMatchObject({ instanceId, appearance });
    const editGroup: Intent = { kind: 'inventory.appearance', data: { holder: { kind:'group',id:groupId,revision:2 }, instanceId, expectedAppearance:appearance, appearance:null } };
    expect(rejection(session.handle(ANA.playerId, editGroup))).toBe('not_allowed');
    expect(applied(run(editGroup))).toBe(true);
    expect(session.state.groups?.[groupId]?.inventory.items[0]?.appearance).toBeUndefined();
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });

  it('preserves the same item through group, vehicle, and encounter stock while protecting revisions', () => {
    const session = setup({ item: id => compendium.items.find(item => item.id === id), itemProblems: () => [] });
    const { mapId } = withMap(session);
    const run = (intent: Intent) => session.handle(GM.playerId, intent);
    expect(applied(run({ kind: 'character.create', data: { name: 'Hero' } }))).toBe(true);
    const characterId = Object.keys(session.state.characters)[0] ?? '';
    expect(applied(run({ kind: 'inventory.add', data: { characterId, itemId: 'rope' } }))).toBe(true);
    const instanceId = session.state.characters[characterId]?.inventory.items[0]?.instanceId ?? '';
    expect(applied(run({ kind: 'group.create', data: { name: 'Grupo', description: '', memberIds: [characterId] } }))).toBe(true);
    const groupId = Object.keys(session.state.groups ?? {})[0] ?? '';
    const groupData = { groupId, characterId, instanceId, quantity: 1, expectedQuantity: 1 };
    expect(applied(run({ kind: 'group.transfer', data: { ...groupData, expectedRevision: 1, direction: 'deposit' } }))).toBe(true);
    const identification = { identified: false, name: 'Corda estranha', description: 'Fibra escura.' };
    const groupIntent: Intent = { kind: 'inventory.identification', data: { holder: { kind: 'group', id: groupId, revision: 2 }, instanceId, expectedIdentification: null, identification } };
    expect(rejection(session.handle(ANA.playerId, groupIntent))).toBe('not_allowed');
    expect(applied(run(groupIntent))).toBe(true);
    expect(rejection(run(groupIntent))).toBe('rule_violation');
    expect(session.state.groups?.[groupId]?.inventory.items[0]).toMatchObject({ instanceId, itemId: 'rope', identification });
    expect(applied(run({ kind: 'group.transfer', data: { ...groupData, expectedRevision: 3, direction: 'withdraw' } }))).toBe(true);
    expect(applied(run({ kind: 'vehicle.create', data: { name: 'Navio', itemId: 'sailing_ship' } }))).toBe(true);
    const vehicleId = Object.keys(session.state.vehicles ?? {})[0] ?? '';
    expect(applied(run({ kind: 'vehicle.update', data: { vehicleId, expectedRevision: 1, name: 'Navio', description: '', hiredCrew: 0, occupants: [{ characterId, role: 'crew', station: '' }] } }))).toBe(true);
    const cargoData = { vehicleId, characterId, instanceId, quantity: 1, expectedQuantity: 1 };
    expect(applied(run({ kind: 'vehicle.transfer', data: { ...cargoData, expectedRevision: 2, direction: 'load' } }))).toBe(true);
    const reveal = { ...identification, identified: true };
    expect(applied(run({ kind: 'inventory.identification', data: { holder: { kind: 'vehicle', id: vehicleId, revision: 3 }, instanceId, expectedIdentification: identification, identification: reveal } }))).toBe(true);
    expect(session.state.vehicles?.[vehicleId]?.cargo.items[0]).toMatchObject({ instanceId, itemId: 'rope', identification: reveal });
    expect(applied(run({ kind: 'vehicle.transfer', data: { ...cargoData, expectedRevision: 4, direction: 'unload' } }))).toBe(true);
    expect(applied(run({ kind: 'encounter.create', data: { name: 'Tesouro', description: '', mapId, tokenIds: [] } }))).toBe(true);
    const encounterId = Object.keys(session.state.encounters ?? {})[0] ?? '';
    expect(applied(run({ kind: 'encounter.transfer', data: { encounterId, characterId, expectedRevision: 1, direction: 'deposit', instanceId, quantity: 1, expectedQuantity: 1 } }))).toBe(true);
    expect(applied(run({ kind: 'inventory.identification', data: { holder: { kind: 'encounter', id: encounterId, revision: 2 }, instanceId, expectedIdentification: reveal, identification } }))).toBe(true);
    expect(session.state.encounters?.[encounterId]?.inventory.items[0]).toMatchObject({ instanceId, itemId: 'rope', identification });
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });
});

describe('Encounter treasure entry quantity', () => {
  it('changes only the existing stock instance, rejects stale and player requests, and preserves magic identity', () => {
    const session = setup({item:id=>compendium.items.find(item=>item.id===id),itemProblems:()=>[]});
    const {mapId}=withMap(session);
    const run=(intent:Intent)=>session.handle(GM.playerId,intent);
    expect(applied(run({kind:'encounter.create',data:{name:'Tesouro',description:'',mapId,tokenIds:[]}}))).toBe(true);
    const encounter=Object.values(session.state.encounters??{})[0];
    if(!encounter)throw new Error('No encounter');
    expect(applied(run({kind:'encounter.loot.add',data:{encounterId:encounter.id,expectedRevision:1,itemId:'weapon_plus',baseItemId:'longsword',variantId:'plus_1',quantity:1}}))).toBe(true);
    const item=session.state.encounters?.[encounter.id]?.inventory.items[0];
    if(!item)throw new Error('No item');
    const update:Intent={kind:'encounter.loot.update',data:{encounterId:encounter.id,expectedRevision:2,instanceId:item.instanceId,expectedQuantity:1,quantity:3}};
    expect(rejection(session.handle(ANA.playerId,update))).toBe('not_allowed');
    expect(rejection(run({...update,data:{...update.data,expectedQuantity:2}}))).toBe('rule_violation');
    expect(applied(run(update))).toBe(true);
    expect(session.state.encounters?.[encounter.id]?.inventory.items[0]).toEqual({...item,quantity:3});
    expect(rejection(run(update))).toBe('rule_violation');
    expect(session.viewFor(ANA.playerId).encounters).toEqual({});
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
    const chargedId='wand_of_magic_missiles';
    expect(applied(run({kind:'encounter.loot.add',data:{encounterId:encounter.id,expectedRevision:3,itemId:chargedId,quantity:1}}))).toBe(true);
    const stock=session.state.encounters?.[encounter.id]?.inventory.items.find(e=>e.itemId===chargedId);
    if(!stock)throw new Error('No charged item');
    expect(rejection(run({kind:'encounter.loot.update',data:{encounterId:encounter.id,expectedRevision:4,instanceId:stock.instanceId,expectedQuantity:1,quantity:2}}))).toBe('rule_violation');
  });
});

describe('Encounter coin splitting', () => {
  function prepare(currency = { cp: 5, sp: 2, ep: 1, gp: 11, pp: 8 }) {
    const session = setup();
    const { mapId, tokenId } = withMap(session);
    const run = (intent: Intent) => session.handle(GM.playerId, intent);
    for (const name of ['Lia', 'Nim', 'Bia']) expect(applied(run({ kind: 'character.create', data: { name } }))).toBe(true);
    const [first, second, other] = Object.values(session.state.characters);
    if (!first || !second || !other) throw new Error('Missing characters');
    expect(applied(run({ kind: 'encounter.create', data: { name: 'Patrulha', description: '', mapId, tokenIds: [] } }))).toBe(true);
    const encounterId = Object.keys(session.state.encounters ?? {})[0] ?? '';
    expect(applied(run({ kind: 'encounter.loot.currency', data: { encounterId, expectedRevision: 1, currency } }))).toBe(true);
    const split = (characterIds = [first.id, second.id], expectedRevision = 2): Intent => ({
      kind: 'encounter.coins.split', data: { encounterId, expectedRevision, characterIds },
    });
    function expectRejected(intent: Intent, playerId = GM.playerId) {
      const before = structuredClone(session.state);
      const rev = session.rev;
      const outcome = session.handle(playerId, intent);
      expect(rejection(outcome)).toBe(playerId === GM.playerId ? 'rule_violation' : 'not_allowed');
      expect(outcome.change).toBeUndefined();
      expect(session.rev).toBe(rev);
      expect(session.state).toEqual(before);
    }
    return { session, run, tokenId, first, second, other, encounterId, split, expectRejected };
  }

  it('commits one patch, adds to existing balances, keeps remainders private and rejects replay', () => {
    const { session, run, first, second, other, encounterId, split, expectRejected } = prepare();
    expect(applied(run({ kind: 'inventory.currency', data: { characterId: first.id, currency: { cp: 1, sp: 2, ep: 3, gp: 4, pp: 5 } } }))).toBe(true);
    expect(applied(run({ kind: 'inventory.add', data: { characterId: first.id, itemId: 'rope' } }))).toBe(true);
    const before = structuredClone(session.state);
    const rev = session.rev;
    const intent = split();
    expect(IntentSchema.safeParse(intent).success).toBe(true);
    const { change } = run(intent);
    if (!change) throw new Error('Expected a single state change');
    expect(session.rev).toBe(rev + 1);
    expect(applyPatch(before, change.ops)).toEqual(session.state);
    expect(session.state.encounters?.[encounterId]).toMatchObject({ revision: 3, inventory: { currency: { cp: 1, sp: 0, ep: 1, gp: 1, pp: 0 } } });
    expect(session.state.characters[first.id]?.inventory.currency).toEqual({ cp: 3, sp: 3, ep: 3, gp: 9, pp: 9 });
    expect(session.state.characters[first.id]?.inventory.items).toEqual(before.characters[first.id]?.inventory.items);
    expect(session.state.characters[second.id]?.inventory.currency).toEqual({ cp: 2, sp: 1, ep: 0, gp: 5, pp: 4 });
    expect(session.state.characters[other.id]).toEqual(before.characters[other.id]);
    expect(session.patchFor(change, ANA.playerId).ops.some(op => op.path.startsWith('/encounters'))).toBe(false);
    expectRejected(intent);
  });

  it('rejects players, duplicate, empty, oversized and missing recipients without changing state', () => {
    const { first, split, expectRejected } = prepare();
    expectRejected(split(), ANA.playerId);
    expectRejected(split(undefined, 1));
    for (const ids of [[], [first.id, first.id], Array.from({ length: MAX_COMBATANTS + 1 }, () => randomUUID())]) {
      expect(IntentSchema.safeParse(split(ids)).success).toBe(false);
      expectRejected(split(ids));
    }
    expectRejected(split([first.id, randomUUID()]));
  });

  it('rolls back the whole distribution if the last recipient would overflow or is transformed', () => {
    const { session, run, second, split, expectRejected } = prepare();
    const balance = (pp: number) => run({ kind: 'inventory.currency', data: { characterId: second.id, currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp } } });
    expect(applied(balance(MAX_COINS))).toBe(true);
    expectRejected(split());
    expect(applied(balance(0))).toBe(true);
    const recipient = session.state.characters[second.id];
    if (!recipient) throw new Error('Missing recipient');
    recipient.form = { monsterId: 'wolf', name: 'Lobo', source: { featureId: 'wild_shape' }, sourceName: 'Wild Shape', keepItems: false, keepMental: true, spells: false };
    expectRejected(split());
  });

  it('refuses combat and a distribution with no whole coins per character', () => {
    const { run, tokenId, split, expectRejected } = prepare();
    expect(applied(run({ kind: 'combat.start', data: { tokenIds: [tokenId] } }))).toBe(true);
    expectRejected(split());
    const tiny = prepare({ cp: 1, sp: 1, ep: 1, gp: 1, pp: 1 });
    tiny.expectRejected(tiny.split());
  });
});

describe('Linked encounter placeholders', () => {
  it('reserves individual slots idempotently, hides private links and materializes in place during an active combat',()=>{
    const session=setup({monsterExists:id=>id==='goblin_warrior',monsterHpMax:()=>7,rng:{roll:sides=>Math.min(2,sides)}});
    const {mapId}=withMap(session);
    const prior=structuredClone(session.state.tokens);
    const run=(intent:Intent)=>session.handle(GM.playerId,intent);
    expect(applied(run({kind:'encounter.create',data:{name:'Patrulha',description:'',mapId,tokenIds:[]}}))).toBe(true);
    const source=Object.values(session.state.encounters??{})[0];
    if(!source)throw new Error('Missing saved encounter');
    const blueprint={variants:[{name:'Normal',enemies:[{monsterId:'goblin_warrior',min:2,positions:[{x:0,y:0},{x:100,y:0}],equipment:[]}],loot:[]}]};
    expect(applied(run({kind:'encounter.blueprint.save',data:{encounterId:source.id,expectedRevision:1,blueprint}}))).toBe(true);
    expect(applied(run({kind:'encounter.plan.save',data:{encounterId:source.id,expectedRevision:2,variant:'Normal',members:[{key:'0:0',include:true,surprised:false,hidden:false,manualInitiative:18},{key:'0:1',include:true,surprised:true,hidden:true,manualInitiative:12}],events:[]}}))).toBe(true);
    const reserve:Intent={kind:'encounter.plan.placeholders',data:{encounterId:source.id,expectedRevision:3,variant:'Normal',memberKeys:['0:0']}};
    expect(rejection(session.handle(ANA.playerId,reserve))).toBe('not_allowed');
    const playerBeforeReserve=session.viewFor(ANA.playerId);
    const reserved=run(reserve);
    expect(applied(reserved)).toBe(true);
    if(!reserved.change)throw new Error('Missing reservation patch');
    const reservePatch=session.patchFor(reserved.change,ANA.playerId);
    expect(JSON.stringify(reservePatch.ops)).not.toContain('placeholder');
    expect(applyPatch(playerBeforeReserve,reservePatch.ops)).toEqual(session.viewFor(ANA.playerId));
    expect(session.state.combat?.combatants).toHaveLength(1);
    expect(rejection(run(reserve))).toBe('rule_violation');
    expect(applied(run({kind:'encounter.plan.placeholders',data:{encounterId:source.id,expectedRevision:3,variant:'Normal'}}))).toBe(true);
    expect(session.state.combat?.combatants).toHaveLength(2);
    expect(session.state.tokens).toEqual(prior);
    const markers=session.state.combat?.combatants;
    const visible=markers?.find(c=>c.placeholder?.slot===0);
    const hidden=markers?.find(c=>c.placeholder?.slot===1);
    if(!visible||!hidden)throw new Error('Missing markers');
    expect(visible).toMatchObject({initiative:18,placeholder:{encounterId:source.id,variant:'Normal',row:0,slot:0},event:{name:'Goblin Warrior 1'}});
    expect(hidden).toMatchObject({initiative:12,hidden:true,surprised:true});
    const player=session.viewFor(ANA.playerId).combat?.combatants;
    expect(player).toHaveLength(1);
    expect(player?.[0]?.placeholder).toBeUndefined();
    expect(player?.[0]?.initiative).toBeNull();
    expect(rejection(run({kind:'encounter.blueprint.save',data:{encounterId:source.id,expectedRevision:3,blueprint}}))).toBe('rule_violation');
    expect(rejection(run({kind:'encounter.remove',data:{encounterId:source.id,expectedRevision:3}}))).toBe('rule_violation');
    expect(applied(run({kind:'combat.remove',data:{tokenId:hidden.tokenId}}))).toBe(true);
    expect(session.state.combat?.combatants).toHaveLength(1);
    expect(applied(run({kind:'encounter.plan.placeholders',data:{encounterId:source.id,expectedRevision:3,variant:'Normal'}}))).toBe(true);
    expect(applied(run({kind:'combat.set_initiative',data:{tokenId:visible.tokenId,initiative:20}}))).toBe(true);
    expect(applied(run({kind:'combat.begin',data:{}}))).toBe(true);
    const before=structuredClone(session.state.combat);
    expect(before?.combatants[before.turn]?.tokenId).toBe(visible.tokenId);
    const place:Intent={kind:'encounter.instantiate',data:{encounterId:source.id,expectedRevision:3,variant:'Normal',mapId,origin:{x:0,y:0}}};
    expect(rejection(run(place))).toBe('rule_violation');
    expect(session.state.tokens).toEqual(prior);
    expect(session.state.combat).toEqual(before);
    const playerBeforePlacement=session.viewFor(ANA.playerId);
    const placed=run({...place,data:{...place.data,origin:{x:0,y:200}}});
    expect(applied(placed)).toBe(true);
    if(!placed.change)throw new Error('Missing placement patch');
    expect(applyPatch(playerBeforePlacement,session.patchFor(placed.change,ANA.playerId).ops)).toEqual(session.viewFor(ANA.playerId));
    const instance=Object.values(session.state.encounters??{}).find(e=>e.id!==source.id);
    if(!instance)throw new Error('No materialized instance');
    expect(instance.tokenIds).toHaveLength(2);
    const after=session.state.combat;
    expect(after?.combatants.map(c=>c.tokenId)).toEqual(before?.combatants.map(c=>instance.tokenIds[c.placeholder?.slot??-1]));
    expect(after?.combatants.map(c=>[c.initiative,c.modifier,c.hidden,c.surprised])).toEqual(before?.combatants.map(c=>[c.initiative,c.modifier,c.hidden,c.surprised]));
    expect(after?.combatants.every(c=>!c.event&&!c.placeholder)).toBe(true);
    expect(after?.round).toBe(before?.round);
    expect(after?.turn).toBe(before?.turn);
    expect(instance.combatPlan?.members.find(m=>m.key===instance.tokenIds[0])?.initiative?.total).toBe(20);
    expect(rejection(run({...place,data:{...place.data,origin:{x:0,y:400}}}))).toBe('rule_violation');
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });
});

describe('Reusable encounter blueprints', () => {
  it('rolls and stores independent HP before placement and applies them without modifying the published block', () => {
    let face = 2;
    const session = setup({monsterExists:id=>id==='goblin_warrior',monsterHpMax:()=>7,rng:{roll:sides=>Math.min(face,sides)}});
    const { mapId } = withMap(session);
    const run = (intent: Intent) => session.handle(GM.playerId,intent);
    expect(applied(run({kind:'encounter.create',data:{name:'Patrulha',description:'',mapId,tokenIds:[]}}))).toBe(true);
    const source = Object.values(session.state.encounters ?? {})[0];
    if (!source) throw new Error('Missing encounter');
    const blueprint = {variants:[{name:'Normal',loot:[],enemies:[{monsterId:'goblin_warrior',min:2,positions:[{x:0,y:0},{x:100,y:0}],equipment:[]}]}]};
    expect(applied(run({kind:'encounter.blueprint.save',data:{encounterId:source.id,expectedRevision:1,blueprint}}))).toBe(true);
    const intent:Intent={kind:'encounter.blueprint.roll_hp',data:{encounterId:source.id,expectedRevision:2,variant:'Normal',row:0,mode:'roll'}};
    expect(rejection(session.handle(ANA.playerId,intent))).toBe('not_allowed');
    const tokens = structuredClone(session.state.tokens);
    expect(applied(run(intent))).toBe(true);
    const prepared = session.state.encounters?.[source.id]?.blueprint?.variants[0]?.preparedHp;
    expect(prepared).toHaveLength(2);
    expect(session.state.tokens).toEqual(tokens);
    expect(session.state.chat.slice(-2).every(row=>row.kind==='roll'&&row.visibility==='gm')).toBe(true);
    expect(session.viewFor(ANA.playerId).chat.slice(-2).every(row=>row.kind==='hidden_roll')).toBe(true);
    face=6;
    expect(applied(run({kind:'encounter.instantiate',data:{encounterId:source.id,expectedRevision:3,variant:'Normal',mapId,origin:{x:0,y:200}}}))).toBe(true);
    const placed=Object.values(session.state.encounters??{}).find(e=>e.id!==source.id);
    expect(placed?.tokenIds.map(id=>session.state.tokens[id]?.hp?.max)).toEqual(prepared?.map(h=>h.max));
    expect(session.state.encounters?.[source.id]?.blueprint?.variants[0]?.preparedHp).toEqual(prepared);
    expect(rejection(run(intent))).toBe('rule_violation');
    expect(applied(run({...intent,data:{...intent.data,expectedRevision:3,mode:'average'}}))).toBe(true);
    expect(session.state.encounters?.[source.id]?.blueprint?.variants[0]?.preparedHp).toBeUndefined();
    expect(placed?.tokenIds.map(id=>session.state.tokens[id]?.hp?.max)).toEqual(prepared?.map(h=>h.max));
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });

  it('persists private per-slot initiative plans and remaps them to independent placed tokens', () => {
    let face = 2, rolls = 0;
    const session = setup({ monsterExists: id => id === 'goblin_warrior', monsterHpMax: () => 7, rng: { roll: sides => { rolls++; return Math.min(face, sides); } } });
    const { mapId } = withMap(session);
    const run = (intent: Intent) => session.handle(GM.playerId, intent);
    expect(applied(run({kind:'encounter.create',data:{name:'Patrulha',description:'',mapId,tokenIds:[]}}))).toBe(true);
    const source = Object.values(session.state.encounters ?? {})[0];
    if (!source) throw new Error('Missing encounter');
    const blueprint = { variants: [{ name:'Normal', loot:[], enemies:[{monsterId:'goblin_warrior', min:1, quantityFormula:'1d3', positions:[{x:0,y:0},{x:100,y:0},{x:200,y:0}],equipment:[]}] }] };
    expect(applied(run({kind:'encounter.blueprint.save',data:{encounterId:source.id,expectedRevision:1,blueprint}}))).toBe(true);
    const priorTokens = structuredClone(session.state.tokens);
    const plan: Intent = { kind:'encounter.plan.save', data:{ encounterId:source.id,expectedRevision:2,variant:'Normal',preRoll:true,
      members:[{key:'0:0',include:true,surprised:true,hidden:false},{key:'0:1',include:true,surprised:false,hidden:true,manualInitiative:15},{key:'0:2',include:false,surprised:false,hidden:false}],
      events:[{name:'Segredo',initiative:20,duration:2,hidden:true,image:KNOWN_IMAGE}] } };
    expect(rejection(session.handle(ANA.playerId,plan))).toBe('not_allowed');
    expect(rejection(run({...plan,data:{...plan.data,members:[{key:'8:0',include:true,surprised:false,hidden:false}]}}))).toBe('rule_violation');
    expect(applied(run(plan))).toBe(true);
    const saved = session.state.encounters?.[source.id]?.blueprint?.variants[0];
    expect(saved?.rolledQuantities).toEqual([2]);
    expect(saved?.combatPlan?.members[0]?.initiative?.source).toBe('roll');
    expect(saved?.combatPlan?.members[1]?.initiative).toMatchObject({total:15,source:'manual'});
    expect(saved?.combatPlan?.members[2]?.initiative).toBeUndefined();
    expect(session.state.tokens).toEqual(priorTokens);
    expect(session.state.combat).toBeNull();
    expect(session.viewFor(ANA.playerId).encounters).toEqual({});
    const snapshot = structuredClone(saved?.combatPlan);
    face = 3;
    expect(applied(run({kind:'encounter.instantiate',data:{encounterId:source.id,expectedRevision:3,mapId,variant:'Normal',origin:{x:0,y:200}}}))).toBe(true);
    const placed = Object.values(session.state.encounters ?? {}).find(e=>e.id!==source.id);
    if (!placed || !snapshot) throw new Error('Missing instance or source plan');
    expect(placed.tokenIds).toHaveLength(2);
    expect(placed.combatPlan?.events).toEqual(snapshot.events);
    expect(placed.combatPlan?.members.map(m=>m.key)).toEqual(placed.tokenIds);
    expect(placed.combatPlan?.members.map(m=>m.initiative)).toEqual(snapshot.members.slice(0,2).map(m=>m.initiative));
    const before = rolls;
    expect(applied(run({kind:'encounter.plan.prepare',data:{encounterId:placed.id,expectedRevision:1,preRoll:true}}))).toBe(true);
    expect(rolls).toBe(before);
    expect(session.state.combat?.preparing).toBe(true);
    expect(session.state.combat?.combatants).toHaveLength(3);
    expect(session.state.combat?.combatants.find(c=>c.tokenId===placed.tokenIds[1])).toMatchObject({initiative:15,hidden:true,pendingRoll:false});
    expect(session.state.combat?.combatants.find(c=>c.event?.name==='Segredo')).toMatchObject({initiative:20,hidden:true});
    expect(session.state.encounters?.[source.id]?.blueprint?.variants[0]?.combatPlan).toEqual(snapshot);
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
    expect(applied(run({kind:'combat.end',data:{}}))).toBe(true);
    expect(applied(run({kind:'encounter.blueprint.roll_quantities',data:{encounterId:source.id,expectedRevision:3,variant:'Normal'}}))).toBe(true);
    const rerolled = session.state.encounters?.[source.id]?.blueprint?.variants[0];
    expect(rerolled?.combatPlan?.members[0]?.initiative).toBeUndefined();
    expect(rerolled?.combatPlan?.members[1]?.initiative?.source).toBe('manual');
    expect(rerolled?.combatPlan?.events).toEqual(snapshot.events);
  });

  it('retains quantity-only pre-rolls in untouched variants but clears them when the composition changes', () => {
    const session=setup({monsterExists:id=>id==='goblin_warrior',monsterHpMax:()=>7,rng:{roll:sides=>Math.min(2,sides)}});
    const {mapId}=withMap(session);
    const priorTokens=structuredClone(session.state.tokens);
    const run=(intent:Intent)=>session.handle(GM.playerId,intent);
    expect(applied(run({kind:'encounter.create',data:{name:'Patrulha',description:'',mapId,tokenIds:[]}}))).toBe(true);
    const source=Object.values(session.state.encounters??{})[0];
    if(!source)throw new Error('Missing encounter');
    const enemy={monsterId:'goblin_warrior',min:1,quantityFormula:'1d4',positions:Array.from({length:4},(_,i)=>({x:i*100,y:0})),equipment:[]};
    const blueprint={variants:[{name:'Normal',enemies:[enemy],loot:[]},{name:'Difícil',enemies:[enemy],loot:[]}]};
    expect(applied(run({kind:'encounter.blueprint.save',data:{encounterId:source.id,expectedRevision:1,blueprint}}))).toBe(true);
    for(const [index,variant] of blueprint.variants.entries())expect(applied(run({kind:'encounter.blueprint.roll_quantities',data:{encounterId:source.id,expectedRevision:2+index,variant:variant.name}}))).toBe(true);
    expect(applied(run({kind:'encounter.blueprint.save',data:{encounterId:source.id,expectedRevision:4,blueprint:{variants:blueprint.variants.map(v=>v.name==='Difícil'?{...v,enemies:[...v.enemies,{monsterId:'goblin_warrior',min:1,positions:[{x:800,y:0}],equipment:[]}]}:v)}}}))).toBe(true);
    const revised=session.state.encounters?.[source.id]?.blueprint;
    expect(revised?.variants[0]?.rolledQuantities).toEqual([2]);
    expect(revised?.variants[1]?.rolledQuantities).toBeUndefined();
    expect(session.state.tokens).toEqual(priorTokens);
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });

  it('pre-rolls quantities privately, preserves them during placement, and inherits independent artwork', () => {
    let face = 2;
    const session = setup({ monsterExists: id => id === 'goblin_warrior', monsterHpMax: () => 7, rng: { roll: sides => Math.min(face, sides) } });
    const { mapId } = withMap(session);
    const run = (intent: Intent) => session.handle(GM.playerId, intent);
    expect(applied(run({ kind: 'encounter.create', data: { name: 'Patrulha', description: '', mapId, tokenIds: [] } }))).toBe(true);
    const source = Object.values(session.state.encounters ?? {})[0];
    if (!source) throw new Error('Expected saved encounter');
    const current = () => session.state.encounters?.[source.id];
    const blueprint = { variants: [{ name: 'Normal', enemies: [{ monsterId: 'goblin_warrior', min: 1, quantityFormula: '1d4', positions: Array.from({length: 4}, (_, i) => ({ x: 100 * i, y: 0 })), equipment: [] }], loot: [] }] };
    expect(applied(run({kind: 'encounter.blueprint.save', data: {encounterId: source.id, expectedRevision: 1, blueprint}}))).toBe(true);
    const roll: Intent = {kind: 'encounter.blueprint.roll_quantities', data: {encounterId: source.id, expectedRevision: 2, variant: 'Normal'}};
    expect(rejection(session.handle(ANA.playerId, roll))).toBe('not_allowed');
    expect(applied(run(roll))).toBe(true);
    expect(current()?.blueprint?.variants[0]?.rolledQuantities).toEqual([2]);
    expect(rejection(run(roll))).toBe('rule_violation');
    const portrait: Intent = {kind: 'encounter.portrait', data: {encounterId: source.id, expectedRevision: 3, image: KNOWN_IMAGE}};
    expect(rejection(session.handle(ANA.playerId, portrait))).toBe('not_allowed');
    expect(rejection(run({...portrait, data: {...portrait.data, image: 'f'.repeat(64)}}))).toBe('rule_violation');
    expect(applied(run(portrait))).toBe(true);
    expect(session.viewFor(ANA.playerId).encounters).toEqual({});
    face = 4;
    expect(applied(run({kind: 'encounter.instantiate', data: {encounterId: source.id, expectedRevision: 4, mapId, variant: 'Normal', origin: {x: 0, y: 200}}}))).toBe(true);
    const instance = Object.values(session.state.encounters ?? {}).find(e => e.id !== source.id);
    expect(instance?.tokenIds).toHaveLength(2);
    expect(instance?.image).toBe(KNOWN_IMAGE);
    expect(instance?.tokenIds.every(id => session.state.tokens[id]?.image !== KNOWN_IMAGE)).toBe(true);
    expect(current()?.blueprint?.variants[0]?.rolledQuantities).toEqual([2]);
    const forged = {variants: [{...blueprint.variants[0], name: 'Normal', enemies: blueprint.variants[0]?.enemies ?? [], loot: [], rolledQuantities: [4]}]};
    expect(applied(run({kind: 'encounter.blueprint.save', data: {encounterId: source.id, expectedRevision: 4, blueprint: forged}}))).toBe(true);
    // Never trust forged rolls: an unchanged composition retains the Host's actual result.
    expect(current()?.blueprint?.variants[0]?.rolledQuantities).toEqual([2]);
    expect(current()?.image).toBe(KNOWN_IMAGE);
    expect(applied(run({kind: 'encounter.portrait', data: {encounterId: source.id, expectedRevision: 5, image: null}}))).toBe(true);
    expect(current()?.image).toBeNull();
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });

  it('deploys independent fresh rosters and loot, rejects occupied positions and player edits', () => {
    const session = setup({ monsterExists: id => id === 'goblin_warrior', monsterHpMax: () => 7, item: id => compendium.items.find(item => item.id === id), itemProblems: () => [], rng: { roll: sides => sides } });
    const { mapId } = withMap(session);
    const run = (intent: Intent) => session.handle(GM.playerId, intent);
    expect(applied(run({ kind: 'encounter.create', data: { name: 'Patrulha', description: '', mapId, tokenIds: [] } }))).toBe(true);
    const source = Object.values(session.state.encounters ?? {})[0];
    if (!source) throw new Error('Expected saved encounter');
    const blueprint = { variants: [{ name: 'Normal', enemies: [{ monsterId: 'goblin_warrior', min: 1, positions: [{ x: 0, y: 0 }, { x: 100, y: 0 }], equipment: [{ itemId: 'rope', quantity: 1 }] }], loot: [{ itemId: 'rope', quantity: 1, chance: 100 }] }] };
    const save: Intent = { kind: 'encounter.blueprint.save', data: { encounterId: source.id, expectedRevision: source.revision, blueprint } };
    expect(rejection(session.handle(ANA.playerId, save))).toBe('not_allowed');
    expect(applied(run(save))).toBe(true);
    const deploy = (x: number): Intent => ({ kind: 'encounter.instantiate', data: { encounterId: source.id, expectedRevision: 2, mapId, variant: 'Normal', origin: { x, y: 200 } } });
    expect(applied(run(deploy(0)))).toBe(true);
    const before = session.state;
    expect(rejection(run(deploy(0)))).toBe('rule_violation');
    expect(session.state).toEqual(before);
    expect(applied(run(deploy(400)))).toBe(true);
    const records = Object.values(session.state.encounters ?? {});
    const instances = records.filter(e => e.id !== source.id);
    expect(instances).toHaveLength(2);
    expect(instances.map(e => e.tokenIds.length)).toEqual([2, 2]);
    expect(new Set(instances.flatMap(e => e.tokenIds)).size).toBe(4);
    expect(new Set(instances.map(e => e.inventory.items[0]?.instanceId)).size).toBe(2);
    expect(instances.every(e => e.tokenIds.every(id => session.state.tokens[id]?.npcInventory?.inventory.items.length === 1))).toBe(true);
    expect(session.state.encounters?.[source.id]?.tokenIds).toEqual([]);
    expect(session.state.encounters?.[source.id]?.blueprint).toEqual(blueprint);
    expect(instances.every(e => e.tokenIds.every(id => !session.state.tokens[id]?.hidden))).toBe(true);
    const hidden = run({ kind: 'encounter.instantiate', data: {
      encounterId: source.id, expectedRevision: 2, mapId, variant: 'Normal', origin: { x: 0, y: 400 }, hidden: true,
    } });
    const ambush = Object.values(session.state.encounters ?? {}).find(e => !records.some(old => old.id === e.id));
    if (!ambush || !hidden.change) throw new Error('missing hidden group');
    const patch = session.patchFor(hidden.change, ANA.playerId);
    for (const id of ambush.tokenIds) {
      expect(session.state.tokens[id]?.hidden).toBe(true);
      expect(session.viewFor(ANA.playerId).tokens[id]).toBeUndefined();
      expect(JSON.stringify(patch)).not.toContain(id);
    }
    const reveal: Intent = { kind: 'encounter.reveal', data: { encounterId: ambush.id, expectedRevision: ambush.revision } };
    expect(rejection(session.handle(ANA.playerId, reveal))).toBe('not_allowed');
    expect(rejection(run({ ...reveal, data: { ...reveal.data, expectedRevision: 5 } }))).toBe('rule_violation');
    expect(applied(run(reveal))).toBe(true);
    for (const id of ambush.tokenIds) expect(session.viewFor(ANA.playerId).tokens[id]?.hidden).toBe(false);
    expect(session.state.combat).toBeNull();
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });
});

describe('HostSession: entry-level journal patches', () => {
  it('synchronizes changes at authorized indices without exposing private notes', () => {
    const session = setup();
    expect(applied(session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Journal owner' } }))).toBe(true);
    const characterId = Object.keys(session.state.characters)[0] ?? '';
    const path = `/characters/${characterId}/journal`;
    let owner = session.viewFor(ANA.playerId);
    let observer = session.viewFor(BRUNO.playerId);
    let gm = session.viewFor(GM.playerId);
    function step(intent: Intent, ownerOp: { op: string; path: string }, publicOp?: { op: string; path: string }) {
      const result = session.handle(ANA.playerId, intent);
      if (!result.change) throw new Error('missing journal change');
      const ownerOps = session.patchFor(result.change, ANA.playerId).ops;
      const publicOps = session.patchFor(result.change, BRUNO.playerId).ops;
      const gmOps = session.patchFor(result.change, GM.playerId).ops;
      expect(ownerOps).toEqual([expect.objectContaining(ownerOp)]);
      expect(gmOps).toEqual(ownerOps);
      expect(publicOps).toEqual(publicOp ? [expect.objectContaining(publicOp)] : []);
      expect(JSON.stringify(publicOps)).not.toContain('secret text');
      owner = applyPatch(owner, ownerOps);
      observer = applyPatch(observer, publicOps);
      gm = applyPatch(gm, gmOps);
      expect(owner).toEqual(session.viewFor(ANA.playerId));
      expect(observer).toEqual(session.viewFor(BRUNO.playerId));
      expect(gm).toEqual(session.viewFor(GM.playerId));
      expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
    }
    const shared = { title: 'Shared', content: 'public text', visibility: 'shared' as const };
    const hidden = { title: 'Private', content: 'secret text', visibility: 'private' as const };
    const create = (entry: typeof shared | typeof hidden): Intent => ({ kind: 'journal.create', data: { characterId, entry } });
    step(create(shared), { op: 'add', path: path + '/0' }, { op: 'add', path: path + '/0' });
    const publicId = session.state.characters[characterId]?.journal?.[0]?.id ?? '';
    step(create(hidden), { op: 'add', path: path + '/0' });
    const privateId = session.state.characters[characterId]?.journal?.[0]?.id ?? '';
    step(create({ ...shared, title: 'Newest' }), { op: 'add', path: path + '/0' }, { op: 'add', path: path + '/0' });

    const update = (entryId: string, expectedRevision: number, entry: typeof shared | typeof hidden): Intent => ({
      kind: 'journal.update', data: { characterId, entryId, expectedRevision, entry },
    });
    const remove = (entryId: string, expectedRevision: number): Intent => ({
      kind: 'journal.remove', data: { characterId, entryId, expectedRevision },
    });
    step(update(publicId, 1, { ...shared, title: 'Edited' }), { op: 'replace', path: path + '/2' }, { op: 'replace', path: path + '/1' });
    step(update(privateId, 1, hidden), { op: 'replace', path: path + '/1' });
    step(update(privateId, 2, shared), { op: 'replace', path: path + '/1' }, { op: 'add', path: path + '/1' });
    step(update(publicId, 2, hidden), { op: 'replace', path: path + '/2' }, { op: 'remove', path: path + '/2' });

    const before = session.state;
    expect(rejection(session.handle(ANA.playerId, remove(privateId, 1)))).toBe('rule_violation');
    expect(rejection(session.handle(ANA.playerId, update(privateId, 1, shared)))).toBe('rule_violation');
    expect(rejection(session.handle(BRUNO.playerId, remove(privateId, 3)))).toBe('not_allowed');
    expect(session.state).toBe(before);
    step(remove(publicId, 3), { op: 'remove', path: path + '/2' });
    step(remove(privateId, 3), { op: 'remove', path: path + '/1' }, { op: 'remove', path: path + '/1' });
  });

  it('initializes a missing legacy journal before using entry patches', () => {
    const session = setup();
    expect(applied(session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Legacy owner' } }))).toBe(true);
    const characterId = Object.keys(session.state.characters)[0] ?? '';
    const path = `/characters/${characterId}/journal`;
    session.current = applyPatch(session.state, [{ op: 'remove', path }]);
    const observer = session.viewFor(BRUNO.playerId);
    const entry = { title: 'Legacy', content: 'secret text', visibility: 'private' as const };
    const first = session.handle(ANA.playerId, { kind: 'journal.create', data: { characterId, entry } });
    if (!first.change) throw new Error('missing journal initialization');
    expect(first.change.ops).toMatchObject([{ op: 'add', path, value: [entry] }]);
    const publicOps = session.patchFor(first.change, BRUNO.playerId).ops;
    expect(publicOps).toEqual([{ op: 'add', path, value: [] }]);
    expect(applyPatch(observer, publicOps)).toEqual(session.viewFor(BRUNO.playerId));
    const second = session.handle(ANA.playerId, { kind: 'journal.create', data: { characterId, entry } });
    expect(second.change?.ops).toMatchObject([{ op: 'add', path: path + '/0', value: entry }]);
  });
});

describe('scene pins', () => {
  it('sends only explicitly revealed pins, including when a private pin precedes a public one', () => {
    const session = setup();
    const { mapId } = withMap(session);
    const position = { x: 123, y: 99 };
    const content = { kind: 'text' as const, text: 'Passagem secreta' };
    const create = { kind: 'pin.create' as const, data: { mapId, position, content } };
    expect(rejection(session.handle(ANA.playerId, create))).toBe('not_allowed');
    const change = session.handle(GM.playerId, create).change;
    if (!change) throw new Error('missing pin');
    expect(session.patchFor(change, ANA.playerId).ops).toEqual([]);
    expect(session.snapshotFor(ANA.playerId).state.maps[mapId]?.pins).toEqual([]);
    const first = session.state.maps[mapId]?.pins[0];
    if (!first) throw new Error('missing pin');
    expect(first.revealed).toBe(false);
    const data = { mapId, pinId: first.id };
    for (const kind of ['pin.reveal', 'pin.remove'] as const) {
      expect(rejection(session.handle(ANA.playerId, { kind, data }))).toBe('not_allowed');
    }
    expect(rejection(session.handle(ANA.playerId, { kind: 'pin.edit', data: { ...data, content } }))).toBe('not_allowed');
    session.handle(GM.playerId, { kind: 'pin.create', data: { mapId, position, content: { kind: 'text', text: 'Farol' } } });
    const second = session.state.maps[mapId]?.pins[1];
    if (!second) throw new Error('missing second pin');
    const before = session.viewFor(ANA.playerId);
    const reveal = session.handle(GM.playerId, { kind: 'pin.reveal', data: { mapId, pinId: second.id } }).change;
    if (!reveal) throw new Error('missing change');
    const ops = session.patchFor(reveal, ANA.playerId).ops;
    expect(JSON.stringify(ops)).not.toContain(first.id);
    const after = applyPatch(before, ops);
    expect(after.maps[mapId]?.pins).toEqual([{ ...second, revealed: true }]);
    expect(after).toEqual(session.viewFor(ANA.playerId));
    const edit = session.handle(GM.playerId, { kind: 'pin.edit', data: { ...data, content: { kind: 'text', text: 'Alçapão' } } }).change;
    if (!edit) throw new Error('missing edit');
    expect(session.patchFor(edit, ANA.playerId).ops).toEqual([]);
    expect(session.state.maps[mapId]?.pins[0]?.content).toEqual({ kind: 'text', text: 'Alçapão' });
    const remove = session.handle(GM.playerId, { kind: 'pin.remove', data: { mapId, pinId: second.id } }).change;
    if (!remove) throw new Error('missing removal');
    expect(applyPatch(after, session.patchFor(remove, ANA.playerId).ops).maps[mapId]?.pins).toEqual([]);
  });

  it('rejects malformed content, implicit reveals, invalid assets and out-of-map points', () => {
    const session = setup({ readAsset: sha => sha === KNOWN_IMAGE ? Buffer.from('{}') : undefined });
    const { mapId } = withMap(session);
    const position = { x: 10, y: 10 };
    const content = { kind: 'text' as const, text: 'Pista' };
    for (const text of [' ', 'a'.repeat(501)]) {
      expect(IntentSchema.safeParse({ kind: 'pin.create', data: { mapId, position, content: { kind: 'text', text } } }).success).toBe(false);
    }
    expect(IntentSchema.safeParse({ kind: 'pin.create', data: { mapId, position, content, revealed: true } }).success).toBe(false);
    for (const image of [KNOWN_IMAGE, UNKNOWN_IMAGE]) {
      expect(rejection(session.handle(GM.playerId, { kind: 'pin.create', data: { mapId, position, content: { kind: 'image', image } } }))).toBe('rule_violation');
    }
    expect(rejection(session.handle(GM.playerId, { kind: 'pin.create', data: { mapId, position: { x: 1000, y: 0 }, content } }))).toBe('rule_violation');
  });
});

describe('HostSession: party transfer between scenes', () => {
  function scenes() {
    const session = setup();
    const { mapId, tokenId } = withMap(session);
    const sourceToken = session.state.tokens[tokenId];
    if (!sourceToken) throw new Error('Missing source token');
    expect(applied(session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Pousada', width: 8, height: 6 } }))).toBe(true);
    const toMapId = Object.keys(session.state.maps).find(id => id !== mapId) ?? '';
    const create = (mapId: string, name: string, position: { x: number; y: number }, ownerIds: string[] = []) => {
      expect(applied(session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name, position, size: 'medium', ownerIds } }))).toBe(true);
      return Object.values(session.state.tokens).find(t => t.name === name)?.id ?? '';
    };
    const bruno = create(mapId, 'Bruno', { x: 100, y: 0 }, [BRUNO.playerId]);
    const npc = create(mapId, 'Carcereiro', { x: 200, y: 0 });
    const arrival = { x: 200, y: 200 };
    const intent: Intent = { kind: 'map.transfer_party', data: {
      fromMapId: mapId, toMapId, arrival,
      placements: [{ tokenId, position: arrival }, { tokenId: bruno, position: { x: 200, y: 100 } }],
    } };
    return { session, sourceToken, mapId, toMapId, tokenId, bruno, npc, create, intent };
  }

  it('moves original tokens and their attached lights in one revision without moving NPCs', () => {
    const { session, sourceToken, mapId, toMapId, tokenId, bruno, npc, intent } = scenes();
    expect(applied(session.handle(GM.playerId, {
      kind: 'light.add', data: { mapId, light: { name: 'Lanterna', kind: 'light', attach: { kind: 'token', tokenId } } },
    }))).toBe(true);
    const oldView = session.viewFor(ANA.playerId);
    const rev = session.rev;
    const result = session.handle(GM.playerId, intent);
    expect(result.result).toEqual({ status: 'applied', rev: rev + 1 });
    expect(session.state.activeMapId).toBe(toMapId);
    expect(session.state.tokens[tokenId]).toEqual({ ...sourceToken, mapId: toMapId, position: { x: 200, y: 200 } });
    expect(session.state.tokens[bruno]).toMatchObject({ mapId: toMapId, position: { x: 200, y: 100 } });
    expect(session.state.tokens[npc]?.mapId).toBe(mapId);
    expect(session.state.maps[mapId]?.lights).toEqual([]);
    expect(session.state.maps[toMapId]?.lights[0]?.attach).toEqual({ kind: 'token', tokenId });
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
    if (!result.change) throw new Error('Missing transfer patch');
    expect(applyPatch(oldView, session.patchFor(result.change, ANA.playerId).ops)).toEqual(session.viewFor(ANA.playerId));
  });

  it('rejects player requests and an obstructed preview without changing the session', () => {
    const { session, mapId, toMapId, intent, create } = scenes();
    expect(rejection(session.handle(ANA.playerId, intent))).toBe('not_allowed');
    create(toMapId, 'Barril', { x: 200, y: 100 });
    const state = session.state;
    const rev = session.rev;
    const result = session.handle(GM.playerId, intent).result;
    expect(result.status).toBe('rejected');
    if (result.status === 'rejected') expect(result.message).toContain('prévia');
    expect(session.rev).toBe(rev);
    expect(session.state).toEqual(state);
    expect(session.state.activeMapId).toBe(mapId);
  });

  it('rejects a transfer during initiative preparation', () => {
    const { session, tokenId, bruno, intent } = scenes();
    expect(applied(session.handle(GM.playerId, { kind: 'combat.prepare', data: { tokenIds: [tokenId, bruno] } }))).toBe(true);
    const rev = session.rev;
    const result = session.handle(GM.playerId, intent).result;
    expect(result.status).toBe('rejected');
    if (result.status === 'rejected') expect(result.message).toContain('combate');
    expect(session.rev).toBe(rev);
  });
});

describe('HostSession: named NPC item activities', () => {
  it('consumes actual NPC resources and materials atomically and recovers independent uses', () => {
    const session = setup({
      item: (id, state) => campaignCompendium(compendium, state?.content).items.find(i => i.id === id),
      itemProblems: (entry, state) => inventoryEntryProblems(entry, campaignCompendium(compendium, state?.content)),
      monsterExists: id => id === 'adult_red_dragon' || id === 'goblin_warrior', monsterHpMax: id => id === 'adult_red_dragon' ? 150 : 7,
    });
    const { mapId } = withMap(session);
    expect(applied(session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Guard', position: { x: 100, y: 0 },
      size: 'huge', monsterId: 'adult_red_dragon', ownerIds: [ANA.playerId] } }))).toBe(true);
    const tokenId = Object.values(session.state.tokens).find(t => t.name === 'Guard')?.id ?? '';
    expect(applied(session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Target', position: { x: 200, y: 0 }, size: 'small', monsterId: 'goblin_warrior' } }))).toBe(true);
    const targetId = Object.values(session.state.tokens).find(t => t.name === 'Target')?.id ?? '';
    const token = () => { const value = session.state.tokens[tokenId]; if (!value) throw new Error('Missing guard'); return value; };
    const run = (action: Extract<Intent, { kind: 'npc.inventory' }>['data']['action'], who = GM.playerId, revision = token().npcInventory?.revision ?? 0) =>
      session.handle(who, { kind: 'npc.inventory', data: { tokenId, expectedRevision: revision, action } });
    const definition = DraftItemDefinitionSchema.parse({ id: 'homebrew_npc_activity', name: 'Kit', kind: 'gear', activation: 'carried',
      activities: [
        { id: 'heal', name: 'Curar', activation: 'equipped', uses: { max: 2, recovery: 'short_rest' }, costs: [{ kind: 'material', itemId: 'rope', quantity: 2 }, { kind: 'resource', resourceId: 'legendary_resistance', amount: 1 }], use: { parts: [{ kind: 'heal', dice: '1d4' }, { kind: 'restore', conditions: ['poisoned'] }] } },
        { id: 'dawn', name: 'Reserva', uses: { max: 1, recovery: 'dawn' }, use: { parts: [{ kind: 'heal', dice: '1d4' }] } },
        { id: 'attack', name: 'Golpear', use: { parts: [{ kind: 'attack', range: 'melee', bonus: 20, damage: [{ dice: '1d4', type: 'bludgeoning' }] }] } },
        { id: 'save', name: 'Afastar', use: { parts: [{ kind: 'save', ability: 'wis', dc: { ability: 'str' }, onFailConditions: ['frightened'] }] } },
        { id: 'damage', name: 'Dano', use: { parts: [{ kind: 'damage', damage: [{ dice: '1d4', type: 'fire' }] }] } },
        { id: 'table', name: 'Sortear', use: { parts: [{ kind: 'table', dice: '1d4', rows: [{ min: 1, max: 2, text: 'A' }, { min: 3, max: 4, text: 'B' }] }] } },
        { id: 'slot', name: 'Espaço', costs: [{ kind: 'spell_slot', level: 1, quantity: 1 }], use: { parts: [{ kind: 'heal', dice: '1d4' }] } },
      ] });
    expect(applied(session.handle(GM.playerId, { kind: 'item_definition.create', data: { definition } }))).toBe(true);
    const draft = Object.values(itemDrafts(session.state))[0];
    if (!draft) throw new Error('Missing draft');
    expect(applied(session.handle(GM.playerId, { kind: 'item_definition.publish', data: { draftId: draft.id, expectedRevision: draft.revision } }))).toBe(true);
    expect(applied(run({ kind: 'add', itemId: definition.id, quantity: 2 }))).toBe(true);
    const instanceId = token().npcInventory?.inventory.items[0]?.instanceId ?? '';
    const use = (activityId: string) => ({ kind: 'activity.use' as const, instanceId, activityId, self: true, targetTokenIds: [] });
    expect(rejection(run(use('heal'), BRUNO.playerId))).toBe('not_allowed');
    expect(rejection(run(use('heal'), ANA.playerId))).toBe('rule_violation');
    expect(applied(run({ kind: 'update', instanceId, quantity: 1, equipped: true, attuned: false }))).toBe(true);
    expect(applied(run({ kind: 'add', itemId: 'rope', quantity: 3 }))).toBe(true);
    expect(applied(session.handle(GM.playerId, { kind: 'hp.change', data: { target: { tokenId }, change: { kind: 'damage', amount: 15 } } }))).toBe(true);
    expect(applied(session.handle(GM.playerId, { kind: 'condition.add', data: { target: { tokenId }, condition: 'poisoned' } }))).toBe(true);
    const revision = token().npcInventory?.revision ?? 0;
    expect(applied(run(use('heal'), ANA.playerId))).toBe(true);
    expect(token().npcInventory?.inventory.items[0]?.activityUsesSpent).toEqual({ heal: 1 });
    expect(token().npcInventory?.inventory.items[1]?.activityUsesSpent).toBeUndefined();
    expect(token().npcInventory?.inventory.items.find(row => row.itemId === 'rope')?.quantity).toBe(1);
    expect(token().uses.spent.legendary_resistance).toBe(1);
    expect(token().conditions.active.some(row => row.condition === 'poisoned')).toBe(false);
    expect(token().hp?.damage).toBeLessThan(15);
    expect(applied(run(use('heal'), ANA.playerId, revision))).toBe(false);
    const before = token();
    expect(rejection(run(use('heal'), ANA.playerId))).toBe('rule_violation');
    expect(rejection(run(use('slot'), ANA.playerId))).toBe('rule_violation');
    expect(token()).toEqual(before);
    expect(applied(run(use('dawn'), ANA.playerId))).toBe(true);
    expect(applied(session.handle(GM.playerId, { kind: 'monster.rest', data: { tokenId, kind: 'short' } }))).toBe(true);
    expect(token().npcInventory?.inventory.items[0]?.activityUsesSpent).toEqual({ dawn: 1 });
    expect(applied(session.handle(GM.playerId, { kind: 'items.dawn', data: {} }))).toBe(true);
    expect(token().npcInventory?.inventory.items[0]?.activityUsesSpent).toEqual({});
    const targeted = (activityId: string) => ({ ...use(activityId), self: false, targetTokenIds: [targetId] });
    expect(applied(run(targeted('attack')))).toBe(true);
    expect(session.state.chat.findLast(row => row.kind === 'attack_roll')).toMatchObject({ attackerTokenId: tokenId, targetTokenId: targetId, modifier: 20 });
    expect(applied(run(targeted('save')))).toBe(true);
    const save = session.state.chat.findLast(row => row.kind === 'save_roll');
    expect(save).toMatchObject({ actorName: 'Guard', dc: 22, failure: { item: { origin: { creatureType: 'dragon', magical: false } } } });
    expect(applied(run(targeted('damage')))).toBe(true);
    expect(session.state.chat.findLast(row => row.kind === 'spell_damage')).toMatchObject({ casterName: 'Guard', results: [{ targetTokenId: targetId }] });
    expect(applied(run(use('table')))).toBe(true);
    const tableLog = session.state.chat.findLast(row => row.kind === 'monster_action');
    expect(tableLog).toMatchObject({ privateInventory: true });
    expect(tableLog?.inventoryRolls?.[0]?.total).toBeGreaterThan(0);
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });
});
