import { randomUUID } from 'node:crypto';
import { loadSrdCompendium, seededRng, type Creature } from 'rules-engine';
import { describe, expect, it, vi } from 'vitest';
import { applyPatch, type Intent, type SessionState } from '../../shared/protocol';
import { makeToken } from '../../shared/protocol/test-fixtures';
import type { SessionDeps } from './context';
import { HostSession } from './executor';
import { targetVisibilityFor, viewOf } from './visibility';
import { createSessionVisionResolver } from './vision';

/** O contexto de visão é reaproveitado entre estados (nota 0265): nunca pode ficar velho. */

const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };
const BRUNO = { playerId: randomUUID(), displayName: 'Bruno' };
const compendium = loadSrdCompendium();
const creature = (id: string): Creature | undefined => compendium.creatures.find((c) => c.id === id);

function setup(creatureOf: SessionDeps['creature'] = creature) {
  const lookup = vi.fn(creatureOf);
  const session = new HostSession({ id: randomUUID(), name: 'Visão' }, GM, {
    rng: seededRng(1), now: () => 1, newId: randomUUID, monsterExists: () => true, pruneSteps: (steps) => steps,
    itemProblems: () => [], characterSheet: () => undefined, monsterHpMax: () => 7, creature: lookup,
    item: () => undefined, spell: () => undefined, assetExists: () => false,
  });
  session.connect(ANA);
  session.connect(BRUNO);
  const act = (intent: Intent) => {
    const outcome = session.handle(GM.playerId, intent);
    expect(outcome.result).toMatchObject({ status: 'applied' });
    return outcome.change;
  };
  const map = (): string => {
    const known = new Set(Object.keys(session.state.maps));
    act({ kind: 'map.create', data: { name: 'Caverna', width: 20, height: 10 } });
    const id = Object.keys(session.state.maps).find((m) => !known.has(m));
    if (!id) throw new Error('mapa não criado');
    return id;
  };
  const token = (mapId: string, x: number, owner?: string): string => {
    const known = new Set(Object.keys(session.state.tokens));
    act({ kind: 'token.create', data: { mapId, name: 'Goblin', size: 'small', monsterId: 'goblin_warrior', position: { x, y: 200 }, ...(owner ? { ownerIds: [owner] } : {}) } });
    const id = Object.keys(session.state.tokens).find((t) => !known.has(t));
    if (!id) throw new Error('token não criado');
    return id;
  };
  return { session, act, map, token, lookup };
}

describe('vision context reuse', () => {
  it('matches a from-scratch projection after every kind of change', () => {
    const { session, act, map, token } = setup();
    const [first, second] = [map(), map()];
    const ana = token(first, 0, ANA.playerId);
    const bruno = token(second, 0, BRUNO.playerId);
    const goblin = token(first, 900);
    const views: Record<string, SessionState> = {
      [ANA.playerId]: session.viewFor(ANA.playerId), [BRUNO.playerId]: session.viewFor(BRUNO.playerId),
    };
    const seen = new Set<boolean>();
    const steps: Intent[] = [
      { kind: 'fog.config', data: { mapId: first, autoEnabled: true, visionFeet: 30, rememberExplored: true } },
      { kind: 'chat.message', data: { text: 'oi' } },
      { kind: 'lighting.config', data: { mapId: first, environment: 'interior', ambientOverride: 'darkness' } },
      { kind: 'token.vision', data: { tokenId: ana, visionFeet: 5 } },
      { kind: 'chat.message', data: { text: 'escuro' } },
      { kind: 'token.vision', data: { tokenId: ana, visionFeet: 100 } },
      { kind: 'token.move', data: { tokenId: goblin, to: { x: 1900, y: 200 }, mode: 'walk' } },
      { kind: 'wall.add', data: { mapId: first, walls: [{ x1: 3, y1: 0, x2: 3, y2: 10, kind: 'wall' }] } },
      { kind: 'token.move', data: { tokenId: goblin, to: { x: 500, y: 200 }, mode: 'walk' } },
      { kind: 'fog.config', data: { mapId: second, autoEnabled: true } },
      { kind: 'token.move', data: { tokenId: bruno, to: { x: 300, y: 300 }, mode: 'walk' } },
      { kind: 'fog.manual.fill', data: { mapId: second, mode: 'cover' } },
      { kind: 'token.hidden', data: { tokenId: goblin, hidden: true } },
      { kind: 'token.hidden', data: { tokenId: goblin, hidden: false } },
    ];
    for (const intent of steps) {
      const change = act(intent);
      for (const { playerId } of [ANA, BRUNO]) {
        const fresh = viewOf(session.state, { playerId, role: 'player' }, createSessionVisionResolver({ characterSheet: () => undefined, creature }));
        expect(session.viewFor(playerId), intent.kind).toEqual(fresh);
        const before = views[playerId];
        if (!before || !change) throw new Error('mudança ausente');
        views[playerId] = applyPatch(before, session.patchFor(change, playerId).ops);
        expect(views[playerId], intent.kind).toEqual(fresh);
      }
      seen.add(goblin in session.viewFor(ANA.playerId).tokens);
    }
    // A sequência precisa mesmo esconder e mostrar o goblin.
    expect(seen).toEqual(new Set([true, false]));
  });

  it('does not derive vision again for a chat message', () => {
    const { session, act, map, token, lookup } = setup();
    const mapId = map();
    token(mapId, 0, ANA.playerId);
    token(mapId, 300);
    act({ kind: 'fog.config', data: { mapId, autoEnabled: true } });
    session.viewFor(ANA.playerId);
    lookup.mockClear();
    const change = act({ kind: 'chat.message', data: { text: 'oi' } });
    if (!change) throw new Error('mudança ausente');
    expect(session.patchFor(change, ANA.playerId).ops).toHaveLength(1);
    expect(lookup).not.toHaveBeenCalled();
  });

  it('derives again when the campaign content changes, with the content of that state', () => {
    const goblin = creature('goblin_warrior');
    if (!goblin) throw new Error('goblin ausente');
    const { session, map, token } = setup();
    const mapId = map();
    token(mapId, 0, ANA.playerId);
    const before = session.state;
    const observed: unknown[] = [];
    const vision = createSessionVisionResolver({
      characterSheet: () => undefined,
      creature: (_id, state) => { observed.push(state?.content); return goblin; },
    });
    const other = makeToken({ id: randomUUID(), mapId, monsterId: 'goblin_warrior', position: { x: 500, y: 200 } });
    const base: SessionState = { ...before, tokens: { ...before.tokens, [other.id]: other } };
    const viewer = { playerId: ANA.playerId, role: 'player' } as const;
    targetVisibilityFor(base, viewer, vision)(other.id);
    expect(observed.length).toBeGreaterThan(0);
    observed.length = 0;
    targetVisibilityFor({ ...base, chat: [] }, viewer, vision)(other.id);
    expect(observed).toEqual([]);
    const content = { ...before.content };
    targetVisibilityFor({ ...base, content }, viewer, vision)(other.id);
    expect(observed.length).toBeGreaterThan(0);
    expect(observed.every((c) => c === content)).toBe(true);
  });
});
