import { randomUUID } from 'node:crypto';
import { loadSrdCompendium, seededRng } from 'rules-engine';
import { describe, expect, it } from 'vitest';
import { type Intent, IntentSchema, type IntentData, type Token } from '../../shared/protocol';
import { HostSession } from './executor';

const gm = { playerId: randomUUID(), displayName: 'Mestre' };
const player = { playerId: randomUUID(), displayName: 'Ana' };
const creatures = loadSrdCompendium().creatures;
const scene3d = 'a'.repeat(64);
const scene = Buffer.from(JSON.stringify({ version: 1, terrain: {
  width: 10, length: 10, heights: Array.from({ length: 121 }, () => 0), holes: Array.from({ length: 100 }, () => 0),
} }));

function setup() {
  const session = new HostSession({ id: randomUUID(), name: 'Vale' }, gm, {
    rng: seededRng(1), now: Date.now, newId: randomUUID,
    assetExists: (id) => id === scene3d, readAsset: (id) => id === scene3d ? scene : undefined,
    monsterExists: (id) => creatures.some((creature) => creature.id === id),
    creature: (id) => creatures.find((creature) => creature.id === id),
    monsterHpMax: () => 15, pruneSteps: (steps) => steps, itemProblems: () => [],
    characterSheet: () => undefined, item: () => undefined, spell: () => undefined,
  });
  session.connect(player);
  const host = (intent: Intent): void => {
    expect(session.handle(gm.playerId, intent).result).toMatchObject({ status: 'applied' });
  };
  host({ kind: 'map.create', data: { name: 'Falésia', width: 10, height: 10, scene3d } });
  const mapId = session.state.activeMapId;
  if (mapId === null) throw new Error('expected 3D map');
  const add = (name: string, monsterId: string, position = { x: 100, y: 100 }, owned = true): Token => {
    host({ kind: 'token.create', data: {
      mapId, name, monsterId, position, size: monsterId === 'giant_eagle' ? 'large' : 'small',
      ownerIds: owned ? [player.playerId] : [],
    } });
    const token = Object.values(session.state.tokens).find((entry) => entry.name === name);
    if (!token) throw new Error('expected token');
    return token;
  };
  const elevate = (token: Token, elevation: number, elevationMode: NonNullable<IntentData<'token.update'>['elevationMode']>) =>
    session.handle(player.playerId, { kind: 'token.update', data: { tokenId: token.id, elevation, elevationMode } }).result;
  const ground = (token: Token, x: number, y: number) =>
    session.handle(player.playerId, { kind: 'token.move', data: { tokenId: token.id, to: { x, y }, mode: 'walk' } }).result;
  return { add, elevate, ground, host, mapId, session };
}

describe('HostSession: vertical movement authority', () => {
  it('allows ordinary walking and preserves atomicity when a vertical edit is not authorized', () => {
    const { add, ground, host, session } = setup();
    const goblin = add('Goblin', 'goblin_warrior');
    expect(ground(goblin, 100, 200)).toMatchObject({ status: 'applied' });
    const rev = session.rev;
    const result = session.handle(player.playerId, { kind: 'token.update', data: { tokenId: goblin.id, rotation: 90, elevation: 5 } }).result;
    expect(result).toMatchObject({ status: 'rejected', code: 'not_allowed' });
    expect(session.rev).toBe(rev);
    expect(session.state.tokens[goblin.id]).toMatchObject({ elevation: 0, rotation: 0, position: { x: 100, y: 200 } });
    host({ kind: 'token.update', data: { tokenId: goblin.id, elevation: -10 } });
    expect(session.state.tokens[goblin.id]?.elevation).toBe(-10);
  });

  it('lets a flying creature ascend, move and land, but honors control, speed, ground and conditions', () => {
    const { add, elevate, ground, host, session } = setup();
    const eagle = add('Águia', 'giant_eagle');
    const stranger = add('Outra Águia', 'giant_eagle', { x: 700, y: 100 }, false);
    const walkOnly = add('Goblin', 'goblin_warrior', { x: 500, y: 100 });
    expect(elevate(stranger, 5, 'fly')).toMatchObject({ status: 'rejected', code: 'not_allowed' });
    expect(elevate(walkOnly, 5, 'fly')).toMatchObject({ status: 'rejected', code: 'rule_violation' });
    expect(elevate(eagle, 81, 'fly')).toMatchObject({ status: 'rejected', code: 'rule_violation' });
    expect(elevate(eagle, -1, 'fly')).toMatchObject({ status: 'rejected', code: 'rule_violation' });
    expect(elevate(eagle, 10, 'fly')).toMatchObject({ status: 'applied' });
    expect(ground(eagle, 200, 200)).toMatchObject({ status: 'applied' });
    expect(elevate(eagle, 0, 'fly')).toMatchObject({ status: 'applied' });
    host({ kind: 'condition.add', data: { target: { tokenId: eagle.id }, condition: 'restrained' } });
    expect(elevate(eagle, 5, 'fly')).toMatchObject({ status: 'rejected', code: 'rule_violation' });
    expect(session.state.tokens[eagle.id]?.elevation).toBe(0);
  });

  it('lets a grounded creature climb and come back down without walking away from its support', () => {
    const { add, elevate, ground, host, mapId, session } = setup();
    const goblin = add('Goblin', 'goblin_warrior');
    expect(elevate(goblin, 5, 'climb')).toMatchObject({ status: 'rejected', code: 'rule_violation' });
    host({ kind: 'wall.add', data: { mapId, walls: [{ x1: 2, y1: 0, x2: 2, y2: 6, kind: 'wall', heightFeet: 20 }] } });
    expect(elevate(goblin, 16, 'climb')).toMatchObject({ status: 'rejected', code: 'rule_violation' });
    expect(elevate(goblin, 10, 'climb')).toMatchObject({ status: 'applied' });
    expect(elevate(goblin, 21, 'climb')).toMatchObject({ status: 'rejected', code: 'rule_violation' });
    expect(ground(goblin, 100, 200)).toMatchObject({ status: 'applied' });
    expect(ground(goblin, 0, 200)).toMatchObject({ status: 'rejected', code: 'rule_violation' });
    expect(elevate(goblin, 0, 'climb')).toMatchObject({ status: 'applied' });
    expect(ground(goblin, 0, 200)).toMatchObject({ status: 'applied' });
    expect(session.state.tokens[goblin.id]).toMatchObject({ elevation: 0, position: { x: 0, y: 200 } });
  });

  it('uses the mount’s movement and carries the rider in the same commit', () => {
    const { add, elevate, host, session } = setup();
    const eagle = add('Montaria', 'giant_eagle');
    const goblin = add('Cavaleiro', 'goblin_warrior');
    host({ kind: 'token.mount', data: { riderTokenId: goblin.id, mountTokenId: eagle.id, controlled: true } });
    expect(elevate(goblin, 5, 'fly')).toMatchObject({ status: 'rejected', code: 'rule_violation' });
    expect(elevate(eagle, 5, 'fly')).toMatchObject({ status: 'applied' });
    expect(session.state.tokens[eagle.id]?.elevation).toBe(5);
    expect(session.state.tokens[goblin.id]?.elevation).toBe(5);
  });

  it('keeps the wire contract closed for vertical movement modes', () => {
    const tokenId = randomUUID();
    const parse = (data: unknown) => IntentSchema.safeParse({ kind: 'token.update', data }).success;
    expect(parse({ tokenId, elevation: 5, elevationMode: 'fly' })).toBe(true);
    expect(parse({ tokenId, elevation: 5, elevationMode: 'climb' })).toBe(true);
    expect(parse({ tokenId, rotation: 90, elevationMode: 'fly' })).toBe(false);
    expect(parse({ tokenId, elevation: 5, elevationMode: 'reposition' })).toBe(false);
  });
});
