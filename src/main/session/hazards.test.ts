import { randomUUID } from 'node:crypto';
import { loadSrdCompendium } from 'rules-engine';
import { CharacterSchema } from 'rules-engine/schemas';
import { describe, expect, it } from 'vitest';
import fighter from '../../../packages/rules-engine/tests/fixtures/dwarf-fighter-5.json';
import { applyPatch, type ChatEntry, type Intent, type SessionCharacter, SessionStateSchema } from '../../shared/protocol';
import { characterSheet } from '../character-sheet';
import { HostSession, type IntentOutcome } from './executor';

/** Perigos, ambiente e medo (nota 0132): o mestre aplica pelo painel e o Host rola. */

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };

const applied = (o: IntentOutcome): boolean => o.result.status === 'applied';
const reason = (o: IntentOutcome): string | undefined => (o.result.status === 'rejected' ? o.result.message : undefined);

type Fixture = { character: { baseScores: SessionCharacter['baseScores']; steps: unknown } };
const fixture = fighter as Fixture;

function table() {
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
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Dragão', position: { x: 300, y: 0 }, size: 'huge', monsterId: 'adult_white_dragon' } });
  const token = (name: string) => Object.values(session.state.tokens).find((t) => t.name === name)?.id ?? '';
  const character = (): SessionCharacter => session.state.characters[id] as SessionCharacter;
  const last = <K extends ChatEntry['kind']>(kind: K) => session.state.chat.findLast((e): e is Extract<ChatEntry, { kind: K }> => e.kind === kind);
  const all = <K extends ChatEntry['kind']>(kind: K) => session.state.chat.filter((e): e is Extract<ChatEntry, { kind: K }> => e.kind === kind);
  const hazard = (hazardId: string, names: string[], extra: Partial<Extract<Intent, { kind: 'hazard.apply' }>['data']> = {}, as = GM.playerId) =>
    session.handle(as, { kind: 'hazard.apply', data: { hazardId, targetTokenIds: names.map(token), ...extra } });
  const end = (cause: Extract<Intent, { kind: 'hazard.end' }>['data']['cause'], extra: { roll?: true } = {}, as = ANA.playerId) =>
    session.handle(as, { kind: 'hazard.end', data: { target: { characterId: id }, cause, ...extra } });
  const valid = () => SessionStateSchema.safeParse(session.state).success;
  return { session, queue, id, token, character, last, all, hazard, end, valid };
}

describe('HostSession: hazards (note 0132)', () => {
  it('a fall deals 1d6 per 10 feet, proposed to the GM, and leaves Prone', () => {
    const t = table();
    expect(reason(t.hazard('falling', ['Herói'], { feet: 30 }, ANA.playerId))).toBe('Só o mestre pode fazer isso');
    expect(reason(t.hazard('falling', ['Herói'], { feet: 5 }))).toBe('A queda precisa de pelo menos 10 ft');
    t.queue.push(2, 3, 4);
    expect(applied(t.hazard('falling', ['Herói'], { feet: 35 }))).toBe(true);
    expect(t.last('hazard_applied')).toMatchObject({ hazardName: 'Falling', results: [{ targetName: 'Herói', total: 9 }] });
    expect(t.last('hazard_applied')?.notes[0]).toBe('Queda de 35 ft: 3d6 de concussão');
    expect(Object.values(t.session.state.proposals)).toHaveLength(1);
    expect(t.character().conditions.active.map((c) => c.condition)).toEqual(['prone']);
    expect(t.valid()).toBe(true);
  });

  it('into water, the better check halves the damage on a success', () => {
    const t = table();
    t.queue.push(6, 6, 20);
    t.hazard('falling', ['Herói'], { feet: 20, water: true });
    expect(t.last('hazard_applied')?.results[0]).toMatchObject({
      total: 6, checkRoll: { dice: [20, 1] },
      damageRoll: [{ type: 'bludgeoning', total: 12, rolls: [{ sides: 6, value: 6 }, { sides: 6, value: 6 }] }],
    });
    expect(t.last('hazard_applied')?.notes.join(' ')).toContain('metade do dano');
  });

  it('keeps new faces off the wire for manually concealed targets in snapshots and patches', () => {
    const t = table();
    const goblin = t.token('Goblin');
    expect(applied(t.session.handle(GM.playerId, { kind: 'token.hidden', data: { tokenId: goblin, hidden: true } }))).toBe(true);
    const before = t.session.viewFor(ANA.playerId);
    t.queue.push(2, 5);
    const { change } = t.hazard('falling', ['Herói', 'Goblin'], { feet: 10 });
    if (!change) throw new Error('Expected hazard change');
    expect(t.last('hazard_applied')?.results.map(result => result.damageRoll?.[0]?.rolls[0]?.value)).toEqual([2, 5]);
    const patchView = applyPatch(before, t.session.patchFor(change, ANA.playerId).ops);
    for (const view of [t.session.viewFor(ANA.playerId), patchView]) {
      const entry = view.chat.findLast(entry => entry.kind === 'hazard_applied');
      expect(entry?.results).toHaveLength(1);
      expect(entry?.results[0]).toMatchObject({
        targetTokenId: t.token('Herói'), damageRoll: [{ rolls: [{ sides: 6, value: 2 }] }],
      });
    }
  });

  it('keeps faces out of live and snapshot views for targets covered by fog', () => {
    const t = table();
    const goblin = t.token('Goblin');
    const mapId = t.session.state.tokens[goblin]?.mapId;
    if (!mapId) throw new Error('Missing goblin map');
    expect(applied(t.session.handle(GM.playerId, {
      kind: 'fog.manual.paint', data: { mapId, mode: 'cover', cells: [{ x: 1, y: 0 }] },
    }))).toBe(true);
    const before = t.session.viewFor(ANA.playerId);
    expect(before.tokens[goblin]).toBeUndefined();
    t.queue.push(5);
    const { change } = t.hazard('falling', ['Goblin'], { feet: 10 });
    if (!change) throw new Error('Expected hazard change');
    expect(t.last('hazard_applied')?.results[0]?.damageRoll?.[0]?.rolls[0]?.value).toBe(5);
    const patch = t.session.patchFor(change, ANA.playerId);
    for (const view of [applyPatch(before, patch.ops), t.session.viewFor(ANA.playerId)]) {
      const entry = view.chat.findLast(entry => entry.kind === 'hazard_applied');
      expect(entry?.results[0]?.damageRoll).toBeUndefined();
    }
  });

  it('records the actual thin-ice dice separately from the weight multiplier', () => {
    const t = table();
    t.queue.push(3, 6, 8);
    expect(applied(t.hazard('thin_ice', []))).toBe(true);
    expect(t.session.viewFor(ANA.playerId).chat.findLast(entry => entry.kind === 'hazard_applied')?.setupRoll).toEqual({
      total: 170, rolls: [{ sides: 10, value: 3 }, { sides: 10, value: 6 }, { sides: 10, value: 8 }],
    });
  });

  it('extreme cold: a failed save gives Exhaustion; resisting cold passes on its own', () => {
    const t = table();
    t.queue.push(1, 1);
    t.hazard('extreme_cold', ['Herói', 'Goblin', 'Dragão']);
    expect(t.last('save_roll')).toMatchObject({ ability: 'con', dc: 10 });
    expect(t.last('save_roll')?.results.map((r) => r.targetName)).toEqual(['Herói', 'Goblin']);
    expect(t.last('hazard_applied')?.notes).toContain('Dragão: passa sozinho (resiste ao dano)');
    expect(t.character().conditions.exhaustion).toBe(1);
    expect(t.session.state.tokens[t.token('Goblin')]?.conditions.exhaustion).toBe(1);
    expect(t.character().conditions.exhaustionFrom).toBeUndefined();
  });

  it('extreme heat: the DC grows by the hour and heavy armor rolls apart with Disadvantage', () => {
    const t = table();
    t.session.handle(ANA.playerId, { kind: 'inventory.add', data: { characterId: t.id, itemId: 'chain_mail' } });
    const armor = t.character().inventory.items[0]?.instanceId ?? '';
    t.session.handle(ANA.playerId, { kind: 'inventory.update', data: { characterId: t.id, instanceId: armor, equipped: true } });
    t.queue.push(20, 20, 20, 20);
    t.hazard('extreme_heat', ['Herói', 'Goblin'], { repeat: 3 });
    const saves = t.all('save_roll');
    expect(saves.map((s) => s.dc)).toEqual([7, 7]);
    expect(saves.map((s) => s.results.map((r) => r.targetName))).toEqual([['Goblin'], ['Herói']]);
    expect(saves[1]?.results[0]?.mode).toBe('disadvantage');
  });

  it('fear and mental stress: Frightened and Psychic damage on a failure', () => {
    const t = table();
    t.queue.push(1);
    t.hazard('fear_dc_15', ['Goblin']);
    expect(t.session.state.tokens[t.token('Goblin')]?.conditions.active.map((c) => c.condition)).toEqual(['frightened']);
    t.queue.push(1, 6, 6, 6);
    t.hazard('mental_stress_dc_15', ['Goblin']);
    expect(t.last('save_roll')).toMatchObject({ dc: 15, damage: { groups: [{ type: 'psychic' }] } });
  });

  it('dehydration locks its Exhaustion until the character drinks', () => {
    const t = table();
    t.hazard('dehydration', ['Herói']);
    t.hazard('dehydration', ['Herói']);
    expect(t.character().conditions).toMatchObject({ exhaustion: 2, exhaustionFrom: { dehydration: 2 } });
    expect(reason(t.end('malnutrition'))).toBe('Herói não tem Exaustão presa à desnutrição');
    expect(applied(t.end('dehydration'))).toBe(true);
    expect(t.character().conditions.exhaustion).toBe(2);
    expect(t.character().conditions.exhaustionFrom).toBeUndefined();
    // O mestre baixa a Exaustão: as causas não guardam mais níveis do que sobram.
    t.hazard('starvation', ['Herói']);
    t.session.handle(GM.playerId, { kind: 'exhaustion.set', data: { target: { characterId: t.id }, level: 0 } });
    expect(t.character().conditions.exhaustionFrom).toBeUndefined();
    expect(t.valid()).toBe(true);
  });

  it('burning: 1d4 Fire at the start of each turn until put out; rolling on the ground leaves Prone', () => {
    const t = table();
    t.hazard('burning', ['Herói']);
    expect(t.character().conditions.ongoing).toEqual(['burning']);
    t.queue.push(3, 3, 3, 3);
    t.session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [t.token('Herói')] } });
    expect(t.last('hazard_applied')).toMatchObject({ hazardName: 'Burning', results: [{ targetName: 'Herói', total: 3, damageRoll: [{ type: 'fire', rolls: [{ sides: 4, value: 3 }] }] }] });
    expect(Object.values(t.session.state.proposals)).toHaveLength(1);
    expect(applied(t.end('burning', { roll: true }))).toBe(true);
    expect(t.character().conditions.ongoing).toBeUndefined();
    expect(t.character().conditions.active.map((c) => c.condition)).toEqual(['prone']);
    expect(reason(t.end('burning'))).toBe('Herói não está em chamas');
  });

  it('suffocating: Exhaustion at the end of each turn, gone when breathing again', () => {
    const t = table();
    t.hazard('suffocation', ['Herói']);
    t.session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [t.token('Herói')] } });
    t.session.handle(GM.playerId, { kind: 'combat.next', data: {} });
    t.session.handle(GM.playerId, { kind: 'combat.next', data: {} });
    expect(t.character().conditions).toMatchObject({ exhaustion: 2, exhaustionFrom: { suffocation: 2 } });
    t.session.handle(GM.playerId, { kind: 'exhaustion.set', data: { target: { characterId: t.id }, level: 3 } });
    expect(applied(t.end('suffocating'))).toBe(true);
    expect(t.character().conditions.exhaustion).toBe(1);
    expect(t.character().conditions.exhaustionFrom).toBeUndefined();
    expect(t.valid()).toBe(true);
  });

  it('thin ice rolls its weight tolerance', () => {
    const t = table();
    t.queue.push(5, 5, 5);
    t.hazard('thin_ice', ['Herói']);
    expect(t.last('hazard_applied')?.notes[0]).toBe('3d10 × 10: 150 lb por quadrado de 10 ft');
  });
});
