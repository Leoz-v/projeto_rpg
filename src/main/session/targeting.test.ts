import { randomUUID } from 'node:crypto';
import { loadSrdCompendium, seededRng } from 'rules-engine';
import { describe, expect, it } from 'vitest';
import { applyPatch, type Intent, type SessionState, SessionStateSchema } from '../../shared/protocol';
import { HostSession } from './executor';

const compendium = loadSrdCompendium();
const CAMPAIGN = { id: randomUUID(), name: 'A Mina Perdida' };
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };

function setup(): HostSession {
  const session = new HostSession(CAMPAIGN, GM, {
    rng: seededRng(1),
    now: () => 1763769600000,
    newId: randomUUID,
    monsterExists: (id) => id === 'goblin',
    pruneSteps: (steps) => steps,
    itemProblems: () => [],
    characterSheet: () => undefined,
    monsterHpMax: (id) => (id === 'goblin' ? 7 : undefined),
    creature: (id) => compendium.creatures.find((c) => c.id === (id === 'goblin' ? 'goblin_warrior' : id)),
    item: () => undefined,
    spell: () => undefined,
    assetExists: () => false,
  });
  session.connect(ANA);
  return session;
}

function applyAndCheckViews(session: HostSession, actorId: string, intent: Intent, views: Record<string, SessionState>): void {
  const outcome = session.handle(actorId, intent);
  expect(outcome.result.status).toBe('applied');
  expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  if (!outcome.change) return;
  for (const playerId of Object.keys(views)) {
    const prev = views[playerId];
    if (!prev) continue;
    const patch = session.patchFor(outcome.change, playerId);
    const next = applyPatch(prev, patch.ops);
    expect(next).toEqual(session.viewFor(playerId));
    views[playerId] = next;
  }
}

describe('HostSession: synchronized token targeting (token.target)', () => {
  it('syncs targets across players, cleans up on token.remove, and hides concealed tokens from players', () => {
    const session = setup();
    const mapRes = session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Arena', width: 10, height: 10 } });
    expect(mapRes.result.status).toBe('applied');
    const mapId = session.state.activeMapId;
    if (mapId === null) throw new Error('expected active map');

    session.handle(GM.playerId, {
      kind: 'token.create',
      data: { mapId, name: 'Goblin 1', position: { x: 100, y: 100 }, size: 'small', monsterId: 'goblin' },
    });
    session.handle(GM.playerId, {
      kind: 'token.create',
      data: { mapId, name: 'Goblin 2', position: { x: 200, y: 100 }, size: 'small', monsterId: 'goblin' },
    });
    const [goblin1, goblin2] = Object.keys(session.state.tokens);
    if (!goblin1 || !goblin2) throw new Error('expected two tokens');

    const views: Record<string, SessionState> = {
      [GM.playerId]: session.viewFor(GM.playerId),
      [ANA.playerId]: session.viewFor(ANA.playerId),
    };

    // Ana targets Goblin 1 and Goblin 2
    applyAndCheckViews(session, ANA.playerId, { kind: 'token.target', data: { tokenIds: [goblin1, goblin2] } }, views);
    expect(session.state.targets[ANA.playerId]).toEqual([goblin1, goblin2]);
    expect(views[GM.playerId]?.targets[ANA.playerId]).toEqual([goblin1, goblin2]);
    expect(views[ANA.playerId]?.targets[ANA.playerId]).toEqual([goblin1, goblin2]);

    // GM hides Goblin 2 and targets both Goblin 1 and Goblin 2
    applyAndCheckViews(session, GM.playerId, { kind: 'token.hidden', data: { tokenId: goblin2, hidden: true } }, views);
    applyAndCheckViews(session, GM.playerId, { kind: 'token.target', data: { tokenIds: [goblin1, goblin2] } }, views);

    // GM sees both targets; the Host has removed Goblin 2 from Ana's selection.
    expect(session.state.targets[ANA.playerId]).toEqual([goblin1]);
    // Ana only sees visible Goblin 1 in both GM's and her own targets
    expect(views[GM.playerId]?.targets[GM.playerId]).toEqual([goblin1, goblin2]);
    expect(views[ANA.playerId]?.targets[GM.playerId]).toEqual([goblin1]);
    expect(views[ANA.playerId]?.targets[ANA.playerId]).toEqual([goblin1]);

    // Ana cannot target hidden Goblin 2 directly
    const rev = session.rev;
    const hiddenAttempt = session.handle(ANA.playerId, { kind: 'token.target', data: { tokenIds: [goblin1, goblin2] } });
    expect(hiddenAttempt.result).toMatchObject({ status: 'rejected', code: 'not_allowed' });
    expect(session.state.targets[ANA.playerId]).toEqual([goblin1]);
    expect(session.rev).toBe(rev);

    // Revealing a token must not restore a player's discarded target.
    applyAndCheckViews(session, GM.playerId, { kind: 'token.hidden', data: { tokenId: goblin2, hidden: false } }, views);
    expect(session.state.targets[ANA.playerId]).toEqual([goblin1]);
    applyAndCheckViews(session, GM.playerId, { kind: 'token.hidden', data: { tokenId: goblin2, hidden: true } }, views);

    // Removing Goblin 1 removes it from everyone's targets
    applyAndCheckViews(session, GM.playerId, { kind: 'token.remove', data: { tokenId: goblin1 } }, views);
    expect(session.state.targets[GM.playerId]).toEqual([goblin2]);
    expect(session.state.targets[ANA.playerId]).toBeUndefined();
    expect(views[ANA.playerId]?.targets[GM.playerId]).toBeUndefined();

    // Clearing targets removes the player's entry
    applyAndCheckViews(session, GM.playerId, { kind: 'token.target', data: { tokenIds: [] } }, views);
    expect(session.state.targets[GM.playerId]).toBeUndefined();
  });

  it('rejects concealed, unknown and cross-map attack targets without changing state', () => {
    const session = setup();
    session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Arena', width: 10, height: 10 } });
    const mapId = session.state.activeMapId ?? '';
    session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Other', width: 10, height: 10 } });
    const otherMap = Object.keys(session.state.maps).find((id) => id !== mapId) ?? '';
    const place = (name: string, map: string, owned = false) => {
      expect(session.handle(GM.playerId, { kind: 'token.create', data: { mapId: map, name, position: { x: 100, y: 100 }, size: 'small', monsterId: 'goblin', ownerIds: owned ? [ANA.playerId] : [] } }).result.status).toBe('applied');
      return Object.values(session.state.tokens).find((token) => token.name === name)?.id ?? '';
    };
    const attacker = place('Attacker', mapId, true);
    const target = place('Target', mapId);
    const remote = place('Remote', otherMap);
    const attack = (id: string, actor = ANA.playerId) => session.handle(actor, { kind: 'attack.make', data: { attacker: { tokenId: attacker, actionId: 'scimitar' }, targetTokenId: id, visibility: 'public' } });
    expect(attack(target).result.status).toBe('applied');
    expect(session.handle(ANA.playerId, { kind: 'token.target', data: { tokenIds: [target] } }).result.status).toBe('applied');
    session.handle(GM.playerId, { kind: 'token.hidden', data: { tokenId: target, hidden: true } });
    const before = session.state;
    const rev = session.rev;
    for (const id of [target, remote, randomUUID()]) {
      expect(attack(id).result).toMatchObject({ status: 'rejected', code: 'not_allowed' });
      expect(session.state).toEqual(before);
      expect(session.rev).toBe(rev);
    }
    expect(attack(target, GM.playerId).result.status).toBe('applied');
  });

  it('rejects unknown token ids', () => {
    const session = setup();
    const res = session.handle(ANA.playerId, { kind: 'token.target', data: { tokenIds: [randomUUID()] } });
    expect(res.result.status).toBe('rejected');
  });
});
