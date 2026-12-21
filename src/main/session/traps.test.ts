import { randomUUID } from 'node:crypto';
import { loadSrdCompendium } from 'rules-engine';
import { CharacterSchema } from 'rules-engine/schemas';
import { describe, expect, it } from 'vitest';
import fighter from '../../../packages/rules-engine/tests/fixtures/dwarf-fighter-5.json';
import { applyPatch, type ChatEntry, type Intent, type SessionCharacter, SessionStateSchema } from '../../shared/protocol';
import { characterSheet } from '../character-sheet';
import { HostSession, type IntentOutcome } from './executor';

/**
 * Armadilhas (nota 0128): o mestre dispara pelo painel ou esconde no mapa, e
 * a armadilha escondida dispara quando um token entra no quadrado dela.
 */

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };

const applied = (o: IntentOutcome): boolean => o.result.status === 'applied';
const reason = (o: IntentOutcome): string | undefined => (o.result.status === 'rejected' ? o.result.message : undefined);

type Fixture = { character: { baseScores: SessionCharacter['baseScores']; steps: unknown } };

function table(fixture: Fixture = fighter as Fixture) {
  const queue: number[] = [];
  const session = new HostSession({ id: randomUUID(), name: 'Mesa' }, GM, {
    rng: { roll: (sides) => Math.min(sides, queue.shift() ?? 1) },
    now: () => 1763769600000,
    newId: randomUUID,
    monsterExists: (id) => compendium.creatures.some((c) => c.id === id),
    assetExists: () => false,
    pruneSteps: (s) => s,
    itemProblems: () => [],
    characterSheet: (c) => characterSheet(c, compendium).sheet ?? undefined,
    monsterHpMax: (id) => compendium.creatures.find((c) => c.id === id)?.hp.average,
    creature: (id) => compendium.creatures.find((c) => c.id === id),
    item: (id) => compendium.items.find((x) => x.id === id),
    spell: (id) => compendium.spells.find((s) => s.id === id),
  });
  session.connect(ANA);
  session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Mesa', width: 20, height: 20 } });
  const mapId = Object.keys(session.state.maps)[0] ?? '';
  session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Herói' } });
  const id = Object.keys(session.state.characters)[0] ?? '';
  session.handle(ANA.playerId, { kind: 'character.update', data: { characterId: id, baseScores: fixture.character.baseScores ?? undefined, steps: CharacterSchema.shape.steps.parse(fixture.character.steps) } });
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Herói', position: { x: 0, y: 0 }, size: 'medium', characterId: id, ownerIds: [ANA.playerId] } });
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Goblin', position: { x: 100, y: 0 }, size: 'small', monsterId: 'goblin_warrior' } });
  const token = (name: string) => Object.values(session.state.tokens).find((t) => t.name === name)?.id ?? '';
  const character = (): SessionCharacter => session.state.characters[id] as SessionCharacter;
  const sheet = () => session.deps.characterSheet(character());
  /** Põe o item no inventário, equipado e sintonizado; devolve a entrada. */
  const give = (itemId: string, extra: { baseItemId?: string; variantId?: string } = {}): string => {
    session.handle(ANA.playerId, { kind: 'inventory.add', data: { characterId: id, itemId, ...extra } });
    const entry = character().inventory.items.findLast((e) => e.itemId === itemId);
    session.handle(ANA.playerId, { kind: 'inventory.update', data: { characterId: id, instanceId: entry?.instanceId ?? '', equipped: true, ...(compendium.items.find((i) => i.id === itemId && i.kind === 'magic_item' && i.attunement) ? { attuned: true } : {}) } });
    return entry?.instanceId ?? '';
  };
  const goblinAttack = (actionId: 'scimitar' | 'shortbow') =>
    session.handle(GM.playerId, { kind: 'attack.make', data: { attacker: { tokenId: token('Goblin'), actionId }, targetTokenId: token('Herói'), visibility: 'public' } });
  const useItem = (instanceId: string, extra: Partial<Extract<Intent, { kind: 'item.use' }>['data']> = {}) =>
    session.handle(ANA.playerId, { kind: 'item.use', data: { characterId: id, instanceId, self: true, targetTokenIds: [], ...extra } });
  const last = <K extends ChatEntry['kind']>(kind: K) => session.state.chat.findLast((e): e is Extract<ChatEntry, { kind: K }> => e.kind === kind);
  const valid = () => SessionStateSchema.safeParse(session.state).success;
  const traps = () => session.state.maps[mapId]?.traps ?? [];
  /** O jogador anda com o próprio token até a célula. */
  const walk = (name: string, x: number, y: number, as = ANA.playerId) => session.handle(as, { kind: 'token.move', data: { tokenId: token(name), to: { x: x * 100, y: y * 100 } } });
  const hide = (trapId: string, x: number, y: number, tier = 0) => session.handle(GM.playerId, { kind: 'trap.place', data: { mapId, trapId, tier, x, y } });
  return { session, queue, id, mapId, token, character, sheet, give, goblinAttack, useItem, last, valid, traps, walk, hide };
}

describe('HostSession: traps (note 0128)', () => {
  it('the GM triggers a trap at a level tier on the marked tokens', () => {
    const t = table();
    const trigger = (as: string, tier = 1) => t.session.handle(as, { kind: 'trap.trigger', data: { trapId: 'collapsing_roof', tier, targetTokenIds: [t.token('Herói'), t.token('Goblin')] } });
    expect(reason(trigger(ANA.playerId))).toBe('Só o mestre pode fazer isso');
    expect(reason(trigger(GM.playerId, 3))).toBeUndefined();
    expect(reason(t.session.handle(GM.playerId, { kind: 'trap.trigger', data: { trapId: 'rolling_stone', tier: 1, targetTokenIds: [] } }))).toBe('Rolling Stone não tem essa faixa de nível');
    expect(applied(trigger(GM.playerId))).toBe(true);
    expect(t.last('trap_triggered')).toMatchObject({ trapName: 'Collapsing Roof', levels: 'Níveis 5-10', hidden: false });
    expect(t.last('save_roll')).toMatchObject({ ability: 'dex', dc: 15, damage: { groups: [{ type: 'bludgeoning' }] } });
    expect(t.last('save_roll')?.results).toHaveLength(2);
  });

  it('a hidden pit springs when a player walks into it, proposes the damage and stays open', () => {
    const t = table();
    expect(reason(t.session.handle(ANA.playerId, { kind: 'trap.place', data: { mapId: t.mapId, trapId: 'hidden_pit', tier: 0, x: 3, y: 0 } }))).toBe('Só o mestre pode fazer isso');
    expect(applied(t.hide('hidden_pit', 3, 0))).toBe(true);
    expect(t.traps()).toMatchObject([{ trapId: 'hidden_pit', x: 3, y: 0, size: 1, armed: true }]);
    // O jogador não vê a armadilha.
    expect(t.session.viewFor(ANA.playerId).maps[t.mapId]?.traps).toEqual([]);
    t.queue.push(4);
    expect(applied(t.walk('Herói', 2, 0))).toBe(true);
    expect(t.last('trap_triggered')).toBeUndefined();
    expect(applied(t.walk('Herói', 3, 0))).toBe(true);
    expect(t.last('trap_triggered')).toMatchObject({
      trapName: 'Hidden Pit', hidden: true, triggeredBy: 'Herói',
      results: [{ total: 4, damageRoll: [{ rolls: [{ sides: 6, value: 4 }] }] }],
    });
    expect(t.session.viewFor(ANA.playerId).chat.findLast(entry => entry.kind === 'trap_triggered')?.results[0]?.damageRoll).toBeUndefined();
    expect(Object.values(t.session.state.proposals)).toHaveLength(1);
    expect(t.traps()[0]).toMatchObject({ armed: false, triggered: 1 });
    t.walk('Herói', 2, 0);
    t.walk('Herói', 3, 0);
    expect(t.session.state.chat.filter((e) => e.kind === 'trap_triggered')).toHaveLength(1);
    expect(t.valid()).toBe(true);
  });

  it('commits an intermediate trap only if the whole route succeeds', () => {
    const t = table();
    const tokenId = t.token('Herói');
    expect(applied(t.hide('hidden_pit', 3, 0))).toBe(true);
    const route = (y: number) => t.session.handle(ANA.playerId, { kind: 'token.route', data: {
      tokenId, mapId: t.mapId, from: { x: 0, y: 0 }, waypoints: [{ x: 300, y: 0 }, { x: 300, y }],
    } });
    const before = t.session.state;
    expect(route(2000).result.status).toBe('rejected');
    expect(t.session.state).toBe(before);
    expect(t.last('trap_triggered')).toBeUndefined();
    expect(t.traps()[0]?.armed).toBe(true);

    expect(applied(route(200))).toBe(true);
    expect(t.session.state.tokens[tokenId]?.position).toEqual({ x: 300, y: 200 });
    expect(t.traps()[0]).toMatchObject({ armed: false, triggered: 1 });
    expect(t.last('trap_triggered')).toMatchObject({ triggeredBy: 'Herói' });
    expect(t.valid()).toBe(true);
  });

  it('the GM drag repositions without springing; arming and removing', () => {
    const t = table();
    t.hide('falling_net', 4, 4);
    const ref = t.traps()[0]?.id ?? '';
    t.session.handle(GM.playerId, { kind: 'token.move', data: { tokenId: t.token('Goblin'), to: { x: 500, y: 500 } } });
    expect(t.last('trap_triggered')).toBeUndefined();
    t.session.handle(GM.playerId, { kind: 'trap.arm', data: { mapId: t.mapId, trapRefId: ref, armed: false } });
    t.walk('Herói', 4, 4);
    expect(t.last('trap_triggered')).toBeUndefined();
    t.session.handle(GM.playerId, { kind: 'trap.arm', data: { mapId: t.mapId, trapRefId: ref, armed: true } });
    t.walk('Herói', 0, 0);
    t.queue.push(1);
    t.walk('Herói', 4, 4);
    expect(t.last('trap_triggered')?.trapName).toBe('Falling Net');
    expect(t.character().conditions.active.map((c) => c.condition)).toContain('restrained');
    t.session.handle(GM.playerId, { kind: 'trap.remove', data: { mapId: t.mapId, trapRefId: ref } });
    expect(t.traps()).toEqual([]);
  });

  it('projects exact public pit dice without changing the damage application', () => {
    const t = table();
    t.queue.push(5);
    const before = t.session.viewFor(ANA.playerId);
    const { change } = t.session.handle(GM.playerId, {
      kind: 'trap.trigger', data: { trapId: 'hidden_pit', tier: 0, targetTokenIds: [t.token('Herói')] },
    });
    if (!change) throw new Error('Expected public trap change');
    const patch = t.session.patchFor(change, ANA.playerId);
    expect(applyPatch(before, patch.ops).chat.at(-1)).toMatchObject({
      kind: 'trap_triggered', hidden: false, results: [{ total: 5, damageRoll: [{ rolls: [{ sides: 6, value: 5 }] }] }],
    });
    expect(t.queue).toHaveLength(0);
  });

  it('a collapsing roof hits every token beneath it; the darts reset; the rolling stone only warns', () => {
    const t = table();
    t.hide('collapsing_roof', 0, 0);
    t.walk('Herói', 6, 6);
    t.walk('Herói', 1, 0);
    expect(t.last('save_roll')?.results.map((r) => r.targetName).sort()).toEqual(['Goblin', 'Herói']);

    const d = table();
    d.hide('poisoned_darts', 5, 5);
    d.queue.push(3, 1);
    d.walk('Herói', 5, 5);
    expect(d.last('trap_triggered')?.notes.join(' ')).toContain('3 acerto(s)');
    expect(d.last('trap_triggered')?.setupRoll).toMatchObject({ total: 3, rolls: [{ sides: 3, value: 3 }] });
    expect(d.session.viewFor(ANA.playerId).chat.findLast(entry => entry.kind === 'trap_triggered')?.setupRoll).toBeUndefined();
    expect(d.last('save_roll')?.damage?.groups[0]?.dice).toBe('3d6');
    expect(d.traps()[0]?.armed).toBe(true);

    const s = table();
    s.hide('rolling_stone', 5, 5, 0);
    s.walk('Herói', 5, 5);
    expect(s.last('trap_triggered')?.notes[0]).toContain('O mestre conduz');
    expect(s.last('save_roll')).toBeUndefined();
  });
});
