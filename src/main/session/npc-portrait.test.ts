import { randomUUID } from 'node:crypto';
import { loadSrdCompendium } from 'rules-engine';
import { describe, expect, it } from 'vitest';
import { IntentSchema, SessionStateSchema } from '../../shared/protocol';
import { HostSession } from './executor';

const creature = loadSrdCompendium().creatures.find(c => c.id === 'goblin_warrior');
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const OWNER = { playerId: randomUUID(), displayName: 'Ana' };
const STRANGER = { playerId: randomUUID(), displayName: 'Bruno' };
const IMAGE = 'a'.repeat(64);
const IMAGE_B = 'b'.repeat(64);
const JSON_ASSET = 'c'.repeat(64);
const MISSING = 'd'.repeat(64);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function setup() {
  if (!creature) throw new Error('Missing Goblin Warrior');
  const source = creature;
  const assets = new Map([[IMAGE, PNG], [IMAGE_B, PNG], [JSON_ASSET, Buffer.from('{}')]]);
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
    expect(session.handle(GM.playerId, { kind: 'token.create', data: { name, mapId, position: { x, y: 0 }, size: 'small', monsterId: source.id, ownerIds: [OWNER.playerId] } }).result.status).toBe('applied');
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
  });

  it('changes and clears only the selected NPC token and publishes its image to its owner', () => {
    const { session, id, update, characterId } = setup();
    const before = session.state;
    expect(update(GM.playerId, id('A'), null, IMAGE).status).toBe('applied');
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
    expect(update(OWNER.playerId, id('A'), null, IMAGE, 40)).toMatchObject({ status: 'rejected', code: 'not_allowed' });
    expect(update(STRANGER.playerId, id('A'), null, IMAGE)).toMatchObject({ status: 'rejected', code: 'not_allowed' });
    expect(update(GM.playerId, id('PC'), null, IMAGE)).toMatchObject({ status: 'rejected', code: 'not_allowed' });
    expect(update(GM.playerId, id('Generic'), null, IMAGE)).toMatchObject({ status: 'rejected', code: 'not_allowed' });
    expect(update(GM.playerId, id('A'), null, MISSING, 40)).toMatchObject({ status: 'rejected', code: 'rule_violation' });
    expect(update(GM.playerId, id('A'), null, JSON_ASSET, 40)).toMatchObject({ status: 'rejected', code: 'rule_violation' });
    expect(session.state).toBe(before);
  });

  it('rejects stale selection atomically; ordinary owner rotation remains available', () => {
    const { session, id, update } = setup();
    expect(update(GM.playerId, id('A'), null, IMAGE).status).toBe('applied');
    const before = session.state;
    expect(update(GM.playerId, id('A'), null, IMAGE_B, 90)).toMatchObject({ status: 'rejected', code: 'rule_violation' });
    expect(session.state).toBe(before);
    expect(session.handle(OWNER.playerId, { kind: 'token.update', data: { tokenId: id('A'), rotation: 90 } }).result.status).toBe('applied');
    expect(session.state.tokens[id('A')]).toMatchObject({ image: IMAGE, rotation: 90 });
  });
});
