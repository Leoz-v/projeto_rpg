import { randomUUID } from 'node:crypto';
import { loadSrdCompendium } from 'rules-engine';
import { describe, expect, it } from 'vitest';
import { IntentSchema, SessionStateSchema, type TokenLook } from '../../shared/protocol';
import { HostSession } from './executor';
import { sessionAssets } from '../assets/session-assets';
import { makeGlb } from '../assets/test-glb';

const creature = loadSrdCompendium().creatures.find(c => c.id === 'goblin_warrior');
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const OWNER = { playerId: randomUUID(), displayName: 'Ana' };
const STRANGER = { playerId: randomUUID(), displayName: 'Bruno' };
const IMAGE = 'a'.repeat(64);
const IMAGE_B = 'b'.repeat(64);
const JSON_ASSET = 'c'.repeat(64);
const MISSING = 'd'.repeat(64);
const MODEL = 'e'.repeat(64);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function setup() {
  if (!creature) throw new Error('Missing Goblin Warrior');
  const source = creature;
  const assets = new Map([[IMAGE, PNG], [IMAGE_B, PNG], [JSON_ASSET, Buffer.from('{}')], [MODEL, makeGlb()]]);
  const session = new HostSession({ id: randomUUID(), name: 'Mesa' }, GM, {
    rng: { roll: sides => sides }, now: Date.now, newId: randomUUID,
    monsterExists: id => id === source.id,
    monsterHpMax: id => id === source.id ? source.hp.average : undefined,
    creature: id => id === source.id ? source : undefined,
    assetExists: sha => assets.has(sha), readAsset: sha => assets.get(sha),
    pruneSteps: steps => steps, itemProblems: () => [], characterSheet: () => undefined,
    item: () => undefined, spell: () => undefined,
  });
  session.connect(OWNER);
  session.connect(STRANGER);
  session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Mapa', width: 10, height: 10 } });
  const mapId = session.state.activeMapId ?? '';
  for (const [name, x] of [['A', 0], ['B', 100]] as const) {
    expect(session.handle(GM.playerId, { kind: 'token.create', data: { name, mapId, position: { x, y: 0 }, size: 'small', monsterId: source.id, image: IMAGE_B, ownerIds: [name === 'A' ? OWNER.playerId : STRANGER.playerId] } }).result.status).toBe('applied');
  }
  expect(session.handle(OWNER.playerId, { kind: 'character.create', data: { name: 'Personagem' } }).result.status).toBe('applied');
  const characterId = Object.keys(session.state.characters)[0] ?? '';
  expect(session.handle(GM.playerId, { kind: 'token.create', data: { name: 'PC', mapId, position: { x: 200, y: 0 }, size: 'medium', characterId, ownerIds: [OWNER.playerId] } }).result.status).toBe('applied');
  expect(session.handle(GM.playerId, { kind: 'token.create', data: { name: 'Generic', mapId, position: { x: 300, y: 0 }, size: 'medium', ownerIds: [OWNER.playerId] } }).result.status).toBe('applied');
  const id = (name: string) => Object.values(session.state.tokens).find(t => t.name === name)?.id ?? '';
  function update(who: string, tokenId: string, expectedImage: string | null, image: string | null, rotation?: number) {
    return session.handle(who, { kind: 'token.update', data: { tokenId, expectedImage, image, rotation } }).result;
  }
  return { session, id, update, characterId };
}

describe('NPC portrait token update', () => {
  it('requires both image and expectedImage, including explicit null', () => {
    const tokenId = randomUUID();
    const parse = (data: Record<string, unknown>) => IntentSchema.safeParse({ kind: 'token.update', data: { tokenId, ...data } }).success;
    expect(parse({ image: IMAGE })).toBe(false);
    expect(parse({ expectedImage: null, rotation: 40 })).toBe(false);
    expect(parse({ expectedImage: null, image: IMAGE })).toBe(true);
    expect(parse({ expectedImage: IMAGE, image: null })).toBe(true);
    expect(parse({ expectedImage: 'invalid', image: IMAGE })).toBe(false);
    expect(parse({ rotation: 40 })).toBe(true);
    expect(parse({ npcPortrait: IMAGE })).toBe(false);
    expect(parse({ expectedNpcPortrait: null })).toBe(false);
    expect(parse({ npcPortrait: null, expectedNpcPortrait: IMAGE })).toBe(true);
  });

  it('changes and clears only the selected NPC token and publishes its image to its owner', () => {
    const { session, id, update, characterId } = setup();
    const before = session.state;
    expect(update(GM.playerId, id('A'), IMAGE_B, IMAGE).status).toBe('applied');
    expect(session.state.tokens[id('A')]?.image).toBe(IMAGE);
    expect(session.viewFor(OWNER.playerId).tokens[id('A')]?.image).toBe(IMAGE);
    expect(session.state.tokens[id('B')]).toBe(before.tokens[id('B')]);
    expect(session.state.characters[characterId]).toBe(before.characters[characterId]);
    expect(update(GM.playerId, id('A'), IMAGE, null).status).toBe('applied');
    expect(session.state.tokens[id('A')]?.image).toBeNull();
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });

  it('rejects non-GMs, linked characters, generic tokens, missing assets, and JSON assets without mutating state', () => {
    const { session, id, update } = setup();
    const before = session.state;
    expect(update(OWNER.playerId, id('A'), IMAGE_B, IMAGE, 40)).toMatchObject({ status: 'rejected', code: 'not_allowed' });
    expect(update(STRANGER.playerId, id('A'), IMAGE_B, IMAGE)).toMatchObject({ status: 'rejected', code: 'not_allowed' });
    expect(update(GM.playerId, id('PC'), null, IMAGE)).toMatchObject({ status: 'rejected', code: 'not_allowed' });
    expect(update(GM.playerId, id('Generic'), null, IMAGE)).toMatchObject({ status: 'rejected', code: 'not_allowed' });
    expect(update(GM.playerId, id('A'), IMAGE_B, MISSING, 40)).toMatchObject({ status: 'rejected', code: 'rule_violation' });
    expect(update(GM.playerId, id('A'), IMAGE_B, JSON_ASSET, 40)).toMatchObject({ status: 'rejected', code: 'rule_violation' });
    expect(session.state).toBe(before);
  });

  it('uses the portrait for blank tokens and follows changes until the GM sets separate map art', () => {
    const { session, id, update } = setup();
    const tokenId = id('A');
    expect(update(GM.playerId, tokenId, IMAGE_B, null).status).toBe('applied');
    const setPortrait = (expectedNpcPortrait: string | null, npcPortrait: string) =>
      session.handle(GM.playerId, { kind: 'token.update', data: { tokenId, expectedNpcPortrait, npcPortrait } });
    const first = setPortrait(null, IMAGE);
    if (!first.change) throw new Error('Missing portrait patch');
    expect(session.state.tokens[tokenId]).toMatchObject({ image: IMAGE, npcPortrait: IMAGE });
    expect(session.patchFor(first.change, STRANGER.playerId).ops).toContainEqual({ op: 'replace', path: '/tokens/' + tokenId + '/image', value: IMAGE });
    expect(session.viewFor(STRANGER.playerId).tokens[tokenId]?.npcPortrait).toBeUndefined();
    expect(setPortrait(IMAGE, IMAGE_B).result.status).toBe('applied');
    expect(session.state.tokens[tokenId]?.image).toBe(IMAGE_B);
    expect(update(GM.playerId, tokenId, IMAGE_B, IMAGE).status).toBe('applied');
    expect(setPortrait(IMAGE_B, IMAGE_B).result.status).toBe('applied');
    expect(session.state.tokens[tokenId]).toMatchObject({ image: IMAGE, npcPortrait: IMAGE_B });
    expect(update(GM.playerId, tokenId, IMAGE, null).status).toBe('applied');
    expect(setPortrait(IMAGE_B, IMAGE_B).result.status).toBe('applied');
    expect(session.state.tokens[tokenId]?.image).toBe(IMAGE_B);
  });

  it('stores sheet artwork independently and filters portrait patches and asset access', () => {
    const { session, id, update } = setup();
    const npc = id('A');
    const before = session.state;
    const portrait = (who: string, expectedNpcPortrait: string | null, npcPortrait: string | null, tokenId = npc) =>
      session.handle(who, { kind: 'token.update', data: { tokenId, expectedNpcPortrait, npcPortrait } });
    for (const who of [OWNER.playerId, STRANGER.playerId]) {
      expect(portrait(who, IMAGE_B, IMAGE).result).toMatchObject({ status: 'rejected', code: 'not_allowed' });
    }
    expect(portrait(GM.playerId, null, IMAGE, id('PC')).result.status).toBe('rejected');
    expect(portrait(GM.playerId, IMAGE_B, MISSING).result.status).toBe('rejected');
    expect(portrait(GM.playerId, IMAGE_B, JSON_ASSET).result.status).toBe('rejected');
    expect(session.state).toBe(before);
    const result = portrait(GM.playerId, IMAGE_B, IMAGE);
    expect(result.result.status).toBe('applied');
    if (!result.change) throw new Error('Missing portrait patch');
    expect(session.state.tokens[npc]).toMatchObject({ image: IMAGE_B, npcPortrait: IMAGE });
    expect(session.state.tokens[id('B')]).toBe(before.tokens[id('B')]);
    expect(session.patchFor(result.change, OWNER.playerId).ops).toContainEqual({ op: 'add', path: '/tokens/' + npc + '/npcPortrait', value: IMAGE });
    expect(session.patchFor(result.change, STRANGER.playerId).ops).not.toContainEqual(expect.objectContaining({ path: '/tokens/' + npc + '/npcPortrait' }));
    expect(session.viewFor(OWNER.playerId).tokens[npc]?.npcPortrait).toBe(IMAGE);
    expect(session.viewFor(STRANGER.playerId).tokens[npc]?.image).toBe(IMAGE_B);
    expect(session.viewFor(STRANGER.playerId).tokens[npc]?.npcPortrait).toBeUndefined();
    expect(sessionAssets(session.snapshotFor(OWNER.playerId).state)).toContain(IMAGE);
    expect(sessionAssets(session.snapshotFor(STRANGER.playerId).state)).not.toContain(IMAGE);
    expect(portrait(GM.playerId, IMAGE_B, null).result.status).toBe('rejected');
    expect(update(GM.playerId, npc, IMAGE_B, null).status).toBe('applied');
    expect(session.state.tokens[npc]?.npcPortrait).toBe(IMAGE);
    expect(portrait(GM.playerId, IMAGE, null).result.status).toBe('applied');
    expect(session.state.tokens[npc]).toMatchObject({ image: null, npcPortrait: null });
    expect(update(GM.playerId, npc, null, IMAGE_B).status).toBe('applied');
    expect(session.state.tokens[npc]).toMatchObject({ image: IMAGE_B, npcPortrait: null });
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });

  it('rejects stale selection atomically; ordinary owner rotation remains available', () => {
    const { session, id, update } = setup();
    expect(update(GM.playerId, id('A'), IMAGE_B, IMAGE).status).toBe('applied');
    const before = session.state;
    expect(update(GM.playerId, id('A'), null, IMAGE_B, 90)).toMatchObject({ status: 'rejected', code: 'rule_violation' });
    expect(session.state).toBe(before);
    expect(session.handle(OWNER.playerId, { kind: 'token.update', data: { tokenId: id('A'), rotation: 90 } }).result.status).toBe('applied');
    expect(session.state.tokens[id('A')]).toMatchObject({ image: IMAGE, rotation: 90 });
  });
});

describe('token look', () => {
  const look: TokenLook = { style: 'portrait', shape: 'square', frame: 'thin', color: '#336699', zoom: 150, offsetX: 10, offsetY: -20, baseFinish: 'ice' };

  it('is changed by the GM or the owner, cleared with null, and seen by the table', () => {
    const { session, id } = setup();
    const change = (who: string, next: TokenLook | null) =>
      session.handle(who, { kind: 'token.update', data: { tokenId: id('A'), look: next } }).result.status;
    expect(change(STRANGER.playerId, look)).toBe('rejected');
    expect(change(OWNER.playerId, look)).toBe('applied');
    expect(session.state.tokens[id('A')]?.look).toEqual(look);
    expect(session.viewFor(STRANGER.playerId).tokens[id('A')]?.look).toEqual(look);
    expect(session.state.tokens[id('B')]?.look).toBeUndefined();
    expect(change(GM.playerId, null)).toBe('applied');
    expect(session.state.tokens[id('A')]).not.toHaveProperty('look');
  });

  it('carries over to a new token with the same image only', () => {
    const { session, id } = setup();
    const mapId = session.state.activeMapId ?? '';
    session.handle(GM.playerId, { kind: 'token.update', data: { tokenId: id('A'), look } });
    for (const [name, image] of [['Same', IMAGE_B], ['Other', IMAGE]] as const) {
      session.handle(GM.playerId, { kind: 'token.create', data: { name, mapId, position: { x: 500, y: 0 }, size: 'small', image } });
    }
    expect(session.state.tokens[id('Same')]?.look).toEqual(look);
    expect(session.state.tokens[id('Other')]?.look).toBeUndefined();
  });

  it('refuses values out of range', () => {
    const parse = (patch: object) => IntentSchema.safeParse({ kind: 'token.update', data: { tokenId: randomUUID(), look: { ...look, ...patch } } }).success;
    expect(parse({})).toBe(true);
    expect(parse({ zoom: 10 })).toBe(false);
    expect(parse({ baseFinish: undefined })).toBe(true);
    expect(parse({ baseFinish: 'bronze' })).toBe(true);
    expect(parse({ baseFinish: '../wood.png' })).toBe(false);
    expect(parse({ offsetX: 101 })).toBe(false);
    expect(parse({ color: 'red' })).toBe(false);
  });
});

describe('token miniature', () => {
  const miniature = { model: MODEL, scale: 100, rotation: 0, lift: 0 };

  it('is chosen only by the GM, from a valid model, and offered to who sees the token', () => {
    const { session, id } = setup();
    const change = (who: string, next: typeof miniature | null) =>
      session.handle(who, { kind: 'token.update', data: { tokenId: id('A'), miniature: next } }).result.status;
    expect(change(OWNER.playerId, miniature)).toBe('rejected');
    expect(change(GM.playerId, { ...miniature, model: IMAGE })).toBe('rejected');
    expect(change(GM.playerId, { ...miniature, model: MISSING })).toBe('rejected');
    expect(sessionAssets(session.viewFor(STRANGER.playerId)).has(MODEL)).toBe(false);
    expect(change(GM.playerId, miniature)).toBe('applied');
    expect(session.viewFor(STRANGER.playerId).tokens[id('A')]?.miniature).toEqual(miniature);
    expect(sessionAssets(session.viewFor(STRANGER.playerId)).has(MODEL)).toBe(true);
    session.handle(GM.playerId, { kind: 'token.hidden', data: { tokenId: id('A'), hidden: true } });
    expect(sessionAssets(session.viewFor(STRANGER.playerId)).has(MODEL)).toBe(false);
    expect(change(GM.playerId, null)).toBe('applied');
    expect(session.state.tokens[id('A')]).not.toHaveProperty('miniature');
  });

  it('follows the same monster to a new token, not other creatures', () => {
    const { session, id, characterId } = setup();
    const mapId = session.state.activeMapId ?? '';
    session.handle(GM.playerId, { kind: 'token.update', data: { tokenId: id('A'), miniature } });
    const create = (name: string, extra: object) =>
      session.handle(GM.playerId, { kind: 'token.create', data: { name, mapId, position: { x: 500, y: 0 }, size: 'small', ...extra } });
    create('Another', { monsterId: 'goblin_warrior' });
    create('Hero', { characterId });
    create('Barrel', {});
    expect(session.state.tokens[id('Another')]?.miniature).toEqual(miniature);
    expect(session.state.tokens[id('B')]?.miniature).toBeUndefined();
    expect(session.state.tokens[id('Hero')]?.miniature).toBeUndefined();
    expect(session.state.tokens[id('Barrel')]?.miniature).toBeUndefined();
  });
});
