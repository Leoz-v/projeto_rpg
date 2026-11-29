import { randomUUID } from 'node:crypto';
import { type Effect, loadSrdCompendium } from 'rules-engine';
import { CharacterSchema } from 'rules-engine/schemas';
import { describe, expect, it } from 'vitest';
import dwarfFighter from '../../../packages/rules-engine/tests/fixtures/dwarf-fighter-5.json';
import { type ChatEntry, type SessionCharacter, SessionStateSchema } from '../../shared/protocol';
import { characterSheet } from '../character-sheet';
import { HostSession, type IntentOutcome } from './executor';

/**
 * Os efeitos vão com os campos que a validação preencheria (`use`, `bonus`):
 * aqui a sessão é chamada sem o Zod da borda.
 *
 * Usos próprios depois da falha (nota 0087): rolar de novo (Indomitable),
 * virar 20 (Stroke of Luck) e somar um dado (Dark One's Own Luck). Tordek
 * (Guerreiro 5): espada longa +7 (1d8+4), salvaguarda de DES +1, de CON +5.
 * Os usos vêm por ajuste, com o recurso, para não depender do nível.
 */

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const BRUNO = { playerId: randomUUID(), displayName: 'Bruno' };

const applied = (o: IntentOutcome): boolean => o.result.status === 'applied';
const reason = (o: IntentOutcome): string | undefined => (o.result.status === 'rejected' ? o.result.message : undefined);

const resource = (id: string) => ({ type: 'resource', id, name: id, max: 1, recharge: 'long_rest' });
const INDOMITABLE = [resource('indomitable'), { type: 'self_inspiration', id: 'indomitable', name: 'Indomitable', resource: 'indomitable', use: 'reroll', bonus: [{ perLevel: 1 }], rolls: ['save'] }];
const STROKE = [resource('stroke_of_luck'), { type: 'self_inspiration', id: 'stroke_of_luck', name: 'Stroke of Luck', resource: 'stroke_of_luck', use: 'twenty', bonus: [], rolls: ['check', 'attack', 'save'] }];
const LUCK = [resource('luck'), { type: 'self_inspiration', id: 'luck', name: "Dark One's Own Luck", resource: 'luck', use: 'die', dice: '1d10', bonus: [], rolls: ['check', 'save'] }];

function table(effects: unknown[]) {
  const queue: number[] = [];
  const session = new HostSession({ id: randomUUID(), name: 'Forte' }, GM, {
    rng: { roll: (sides) => Math.min(sides, queue.shift() ?? 10) },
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
  session.connect(BRUNO);
  session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Forte', width: 20, height: 20 } });
  const mapId = Object.keys(session.state.maps)[0] ?? '';
  session.handle(BRUNO.playerId, { kind: 'character.create', data: { name: 'Tordek' } });
  const id = Object.keys(session.state.characters)[0] ?? '';
  const { character } = dwarfFighter as unknown as { character: { baseScores: SessionCharacter['baseScores']; steps: unknown } };
  session.handle(BRUNO.playerId, { kind: 'character.update', data: { characterId: id, baseScores: character.baseScores ?? undefined, steps: CharacterSchema.shape.steps.parse(character.steps) } });
  session.handle(GM.playerId, { kind: 'adjustment.add', data: { characterId: id, name: 'Sorte', effects: effects as Effect[] } });
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Tordek', position: { x: 0, y: 0 }, size: 'medium', characterId: id, ownerIds: [BRUNO.playerId] } });
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Goblin', position: { x: 100, y: 0 }, size: 'small', monsterId: 'goblin_warrior' } });
  const token = (name: string) => Object.values(session.state.tokens).find((t) => t.name === name)?.id ?? '';
  session.handle(BRUNO.playerId, { kind: 'inventory.add', data: { characterId: id, itemId: 'longsword' } });
  const char = (): SessionCharacter => session.state.characters[id] as SessionCharacter;
  const sword = char().inventory.items[0]?.instanceId ?? '';
  session.handle(BRUNO.playerId, { kind: 'inventory.update', data: { characterId: id, instanceId: sword, equipped: true } });
  const last = <K extends ChatEntry['kind']>(kind: K) => session.state.chat.findLast((e): e is Extract<ChatEntry, { kind: K }> => e.kind === kind);
  /** Uma explosão de trovão contra o Tordek: DES CD 15, 2d6 (6 e 6), metade no sucesso; depois o d20 dele. */
  const blast = (d20: number) => {
    queue.push(6, 6, d20);
    session.handle(GM.playerId, { kind: 'save.force', data: { source: { custom: { name: 'Explosão', ability: 'dex', dc: 15, damage: [{ dice: '2d6', type: 'thunder' }], onSuccess: 'half' } }, targetTokenIds: [token('Tordek')], visibility: 'public' } });
  };
  const waiting = () => Object.values(session.state.pendingInspirations);
  const decide = (selfId?: string) => {
    const [pending] = waiting();
    return session.handle(BRUNO.playerId, { kind: 'inspiration.save', data: { pendingId: pending?.id ?? '', ...(selfId !== undefined ? { inspiration: { selfId } } : {}) } });
  };
  const attack = (...rolls: number[]) => {
    queue.push(...rolls);
    return session.handle(BRUNO.playerId, { kind: 'attack.make', data: { attacker: { characterId: id, instanceId: sword }, targetTokenId: token('Goblin'), visibility: 'public' } });
  };
  const valid = () => SessionStateSchema.safeParse(session.state).success;
  return { session, queue, id, token, char, last, blast, waiting, decide, attack, valid };
}

describe('HostSession: Indomitable (note 0087)', () => {
  it('rerolls the failed save with the level as a bonus, and the new roll stands', () => {
    const t = table(INDOMITABLE);
    // 3 + 1 = 4 contra 15: espera.
    t.blast(3);
    expect(t.waiting()).toHaveLength(1);
    // Rola de novo: 10 + 1 + 5 (nível) = 16, passa: metade do dano.
    t.queue.push(10);
    expect(applied(t.decide('indomitable'))).toBe(true);
    expect(t.last('inspiration_roll')).toMatchObject({ featureName: 'Indomitable', effect: 'reroll', dice: '1d20', value: 10, total: 16, success: true });
    expect(t.char().resourcesSpent['indomitable']).toBe(1);
    const proposal = Object.values(t.session.state.proposals)[0];
    expect(proposal?.amount).toBe(6);
    // Sem usos, a próxima falha não espera.
    t.blast(3);
    expect(t.waiting()).toEqual([]);
    expect(t.valid()).toBe(true);
  });

  it('does not count for attacks, and the new roll can still fail', () => {
    const t = table(INDOMITABLE);
    t.attack(2);
    expect(t.session.state.pendingAttacks).toEqual({});
    t.blast(3);
    t.queue.push(2);
    t.decide('indomitable');
    expect(t.last('inspiration_roll')).toMatchObject({ total: 8, success: false });
  });

  it('saves a natural 1 on a Death Saving Throw, where a die cannot', () => {
    const t = table(INDOMITABLE);
    t.session.handle(GM.playerId, { kind: 'hp.change', data: { target: { characterId: t.id }, change: { kind: 'damage', amount: 54 } } });
    t.queue.push(1);
    t.session.handle(BRUNO.playerId, { kind: 'roll.d20', data: { characterId: t.id, target: { kind: 'death_save' }, visibility: 'public' } });
    expect(t.waiting()).toHaveLength(1);
    // 12 + 5 = 17: sucesso, um só.
    t.queue.push(12);
    t.decide('indomitable');
    expect(t.last('death_save')).toMatchObject({ outcome: 'success', deathSaves: { successes: 1, failures: 0 } });
  });

  it('accepting a waiting natural 1 still counts two failures', () => {
    const t = table(INDOMITABLE);
    t.session.handle(GM.playerId, { kind: 'hp.change', data: { target: { characterId: t.id }, change: { kind: 'damage', amount: 54 } } });
    t.queue.push(1);
    t.session.handle(BRUNO.playerId, { kind: 'roll.d20', data: { characterId: t.id, target: { kind: 'death_save' }, visibility: 'public' } });
    t.decide();
    expect(t.last('death_save')).toMatchObject({ outcome: 'two_failures', deathSaves: { failures: 2 } });
  });
});

describe('HostSession: Stroke of Luck (note 0087)', () => {
  it('turns a missed attack, even a natural 1, into a 20 that hits without a Critical Hit', () => {
    const t = table(STROKE);
    t.attack(1);
    const [pending] = Object.values(t.session.state.pendingAttacks);
    expect(pending?.roll).toMatchObject({ mode: 'normal', natural: 1 });
    // 20 + 7 = 27: acerta; 1d8 = 5 (Savage Attacker: 1), +4, sem dobrar os dados.
    t.queue.push(5, 1);
    expect(applied(t.session.handle(BRUNO.playerId, { kind: 'attack.resolve', data: { pendingId: pending?.id ?? '', inspiration: { selfId: 'stroke_of_luck' } } }))).toBe(true);
    const entry = t.last('attack_roll');
    expect(entry).toMatchObject({ hit: true, critical: false, total: 27 });
    expect(entry?.damage?.groups[0]?.dice).toBe('1d8');
    expect(entry?.notes).toContain('Stroke of Luck: o d20 vira 20 (sem os efeitos do 20 natural)');
    expect(t.char().resourcesSpent['stroke_of_luck']).toBe(1);
  });

  it('turns a failed save into a 20, and a natural 1 on a Death Saving Throw is only a success', () => {
    const t = table(STROKE);
    t.blast(3);
    t.decide('stroke_of_luck');
    expect(t.last('inspiration_roll')).toMatchObject({ effect: 'twenty', value: 20, total: 21, success: true });
    t.session.handle(GM.playerId, { kind: 'resource.restore', data: { characterId: t.id, resourceId: 'stroke_of_luck' } });
    t.session.handle(GM.playerId, { kind: 'hp.change', data: { target: { characterId: t.id }, change: { kind: 'damage', amount: 54 } } });
    t.queue.push(1);
    t.session.handle(BRUNO.playerId, { kind: 'roll.d20', data: { characterId: t.id, target: { kind: 'death_save' }, visibility: 'public' } });
    expect(reason(t.decide('indomitable'))).toBe('Tordek não tem essa característica');
    t.decide('stroke_of_luck');
    expect(t.last('death_save')).toMatchObject({ outcome: 'success', deathSaves: { successes: 1, failures: 0 } });
    expect(t.char().hp.damage).toBeGreaterThan(0);
  });

  it('a sheet roll: the d20 becomes 20, with the note', () => {
    const t = table(STROKE);
    // Atletismo com Vantagem na ficha: 4 e 4.
    t.queue.push(4, 4);
    t.session.handle(BRUNO.playerId, { kind: 'roll.d20', data: { characterId: t.id, target: { kind: 'skill', skill: 'athletics' }, visibility: 'public' } });
    const roll = t.last('d20_roll');
    expect(applied(t.session.handle(BRUNO.playerId, { kind: 'inspiration.use', data: { characterId: t.id, entryId: roll?.id ?? '', selfId: 'stroke_of_luck' } }))).toBe(true);
    expect(t.last('inspiration_roll')).toMatchObject({ effect: 'twenty', total: (roll?.total ?? 0) - 4 + 20 });
  });
});

describe("HostSession: Dark One's Own Luck (note 0087)", () => {
  it('adds 1d10 to a failed save, and not to an attack', () => {
    const t = table(LUCK);
    t.attack(2);
    expect(t.session.state.pendingAttacks).toEqual({});
    t.blast(8);
    t.queue.push(7);
    t.decide('luck');
    expect(t.last('inspiration_roll')).toMatchObject({ dice: '1d10', value: 7, total: 16, success: true });
    expect(t.last('inspiration_roll')?.effect).toBeUndefined();
  });
});
