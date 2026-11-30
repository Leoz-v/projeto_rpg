import { randomUUID } from 'node:crypto';
import { type Effect, loadSrdCompendium } from 'rules-engine';
import { CharacterSchema } from 'rules-engine/schemas';
import { describe, expect, it } from 'vitest';
import dwarfFighter from '../../../packages/rules-engine/tests/fixtures/dwarf-fighter-5.json';
import { type ChatEntry, type DamageProposal, type SessionCharacter, SessionStateSchema } from '../../shared/protocol';
import { characterSheet } from '../character-sheet';
import { HostSession, type IntentOutcome } from './executor';

/**
 * Usos na rolagem de outra criatura (nota 0090), depois, na entrada do chat.
 * Tordek (do Bruno) recebe por ajuste um "Cutting Words" (1d6, subtrai, Reação)
 * e um "Improve Fate" (2d4, à escolha); o Goblin ataca com a cimitarra (+4).
 */

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const BRUNO = { playerId: randomUUID(), displayName: 'Bruno' };
const CARLA = { playerId: randomUUID(), displayName: 'Carla' };

const applied = (o: IntentOutcome): boolean => o.result.status === 'applied';
const reason = (o: IntentOutcome): string | undefined => (o.result.status === 'rejected' ? o.result.message : undefined);

const EFFECTS = [
  { type: 'resource', id: 'cw', name: 'Inspiração', max: 3, recharge: 'long_rest' },
  { type: 'roll_reaction', id: 'cutting_words', name: 'Cutting Words', resource: 'cw', dice: '1d6', apply: 'subtract', rolls: ['attack', 'check', 'damage'], reaction: true },
  { type: 'resource', id: 'fate', name: 'Fate', max: 1, recharge: 'short_rest' },
  { type: 'roll_reaction', id: 'improve_fate', name: 'Improve Fate', resource: 'fate', dice: '2d4', apply: 'choose', rolls: ['attack', 'check', 'save'] },
];

type Attack = Extract<ChatEntry, { kind: 'attack_roll' }>;

function table() {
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
  session.connect(CARLA);
  session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Forte', width: 20, height: 20 } });
  const mapId = Object.keys(session.state.maps)[0] ?? '';
  session.handle(BRUNO.playerId, { kind: 'character.create', data: { name: 'Tordek' } });
  const id = Object.keys(session.state.characters)[0] ?? '';
  const { character } = dwarfFighter as unknown as { character: { baseScores: SessionCharacter['baseScores']; steps: unknown } };
  session.handle(BRUNO.playerId, { kind: 'character.update', data: { characterId: id, baseScores: character.baseScores ?? undefined, steps: CharacterSchema.shape.steps.parse(character.steps) } });
  session.handle(GM.playerId, { kind: 'adjustment.add', data: { characterId: id, name: 'Bardo', effects: EFFECTS as Effect[] } });
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Tordek', position: { x: 0, y: 0 }, size: 'medium', characterId: id, ownerIds: [BRUNO.playerId] } });
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Goblin', position: { x: 100, y: 0 }, size: 'small', monsterId: 'goblin_warrior' } });
  const token = (name: string) => Object.values(session.state.tokens).find((t) => t.name === name)?.id ?? '';
  const char = (): SessionCharacter => session.state.characters[id] as SessionCharacter;
  const ac = characterSheet(char(), compendium).sheet?.ac.total ?? 0;
  const last = <K extends ChatEntry['kind']>(kind: K) => session.state.chat.findLast((e): e is Extract<ChatEntry, { kind: K }> => e.kind === kind);
  const proposals = (): DamageProposal[] => Object.values(session.state.proposals);
  /** O Goblin ataca o Tordek: o d20 e o dado de dano (mais 2). */
  const attack = (d20: number, die = 6, visibility: 'public' | 'gm' = 'public'): Attack => {
    queue.push(d20, die);
    session.handle(GM.playerId, { kind: 'attack.make', data: { attacker: { tokenId: token('Goblin'), actionId: 'scimitar' }, targetTokenId: token('Tordek'), visibility } });
    return last('attack_roll') as Attack;
  };
  const react = (featureId: string, entryId: string, part: 'roll' | 'damage', extra: { sign?: 'bonus' | 'penalty'; who?: string } = {}) =>
    session.handle(extra.who ?? BRUNO.playerId, { kind: 'roll.react', data: { characterId: id, featureId, entryId, part, ...(extra.sign ? { sign: extra.sign } : {}) } });
  const valid = () => SessionStateSchema.safeParse(session.state).success;
  return { session, queue, id, ac, token, char, last, proposals, attack, react, valid };
}

describe('HostSession: uses on the rolls of others (note 0090)', () => {
  it('Cutting Words turns a hit into a miss, and the proposed damage leaves', () => {
    const t = table();
    // Acerta por exatamente a CA.
    const entry = t.attack(t.ac - 4);
    expect(entry.hit).toBe(true);
    expect(t.proposals()).toHaveLength(1);
    t.queue.push(3);
    expect(applied(t.react('cutting_words', entry.id, 'roll'))).toBe(true);
    expect(t.proposals()).toEqual([]);
    expect(t.last('roll_reaction')).toMatchObject({ entryOf: entry.id, part: 'roll', featureName: 'Cutting Words', characterName: 'Tordek', dice: '1d6', rolled: [3], value: -3, before: t.ac, after: t.ac - 3 });
    expect(t.last('roll_reaction')?.notes).toContain('Agora erra: o dano proposto saiu');
    expect(t.char().resourcesSpent['cw']).toBe(1);
    expect(reason(t.react('cutting_words', entry.id, 'roll'))).toBe('Esta rolagem já foi mudada');
    expect(t.valid()).toBe(true);
  });

  it('a natural 20 keeps hitting; only after a hit; the damage can be cut instead', () => {
    const t = table();
    const crit = t.attack(20);
    t.queue.push(6);
    t.react('cutting_words', crit.id, 'roll');
    expect(t.last('roll_reaction')?.notes).toContain('Continua acertando (20 natural)');
    expect(t.proposals()).toHaveLength(1);
    expect(reason(t.react('cutting_words', t.attack(1).id, 'roll'))).toBe('Só depois de um acerto');
    // Dano: 6 + 2 = 8, menos 5.
    const hit = t.attack(19, 6);
    const proposal = t.proposals().find((p) => p.entryId === hit.id);
    const before = proposal?.amount ?? 0;
    t.queue.push(5);
    expect(applied(t.react('cutting_words', hit.id, 'damage'))).toBe(true);
    expect(t.session.state.proposals[proposal?.id ?? '']?.amount).toBe(before - 5);
    expect(t.last('roll_reaction')).toMatchObject({ part: 'damage', value: -5, before, after: before - 5 });
  });

  it('damage already applied cannot be cut', () => {
    const t = table();
    const hit = t.attack(19);
    t.session.handle(GM.playerId, { kind: 'damage.apply', data: { proposalId: hit.damage?.proposalId ?? '' } });
    expect(reason(t.react('cutting_words', hit.id, 'damage'))).toBe('O dano já foi aplicado ou descartado');
  });

  it('Improve Fate adds or subtracts 2d4 on a sheet roll, and asks which', () => {
    const t = table();
    t.queue.push(9);
    t.session.handle(BRUNO.playerId, { kind: 'roll.d20', data: { characterId: t.id, target: { kind: 'skill', skill: 'athletics' }, visibility: 'public' } });
    const roll = t.last('d20_roll') as Extract<ChatEntry, { kind: 'd20_roll' }>;
    expect(reason(t.react('improve_fate', roll.id, 'roll'))).toBe('Improve Fate: escolha somar ou subtrair');
    expect(reason(t.react('cutting_words', roll.id, 'roll', { sign: 'bonus' }))).toBe('Cutting Words só subtrai');
    expect(reason(t.react('improve_fate', t.attack(19).id, 'damage', { sign: 'penalty' }))).toBe('Improve Fate não vale nesta rolagem');
    t.queue.push(3, 4);
    expect(applied(t.react('improve_fate', roll.id, 'roll', { sign: 'bonus' }))).toBe(true);
    expect(t.last('roll_reaction')).toMatchObject({ value: 7, before: roll.total, after: roll.total + 7, notes: ['A mesa julga o resultado'] });
  });

  it('Improve Fate in favor of a missed attack: the GM rolls the damage', () => {
    const t = table();
    // 2 + 4 = 6; com +8, 14: acerta se a CA for até 14.
    const miss = t.attack(2);
    expect(miss.hit).toBe(false);
    t.queue.push(4, 4);
    t.react('improve_fate', miss.id, 'roll', { sign: 'bonus' });
    expect(t.last('roll_reaction')?.notes).toContain(t.ac <= miss.total + 8 ? 'Agora acerta: o mestre rola e aplica o dano' : 'Continua errando');
  });

  it('Cutting Words is the Reaction: one per round in combat, shared with the damage reactions', () => {
    const t = table();
    t.queue.push(20, 2);
    t.session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [t.token('Tordek'), t.token('Goblin')] } });
    t.session.handle(GM.playerId, { kind: 'combat.next', data: {} });
    const first = t.attack(20);
    t.queue.push(1);
    expect(applied(t.react('cutting_words', first.id, 'roll'))).toBe(true);
    expect(t.session.state.combat?.usedReactions).toEqual([{ characterId: t.id, round: 1 }]);
    expect(reason(t.react('cutting_words', t.attack(20).id, 'roll'))).toBe('Tordek já usou a Reação: ela volta no início do próximo turno');
  });

  it('only the owner or the GM, and not on a secret roll the player does not see', () => {
    const t = table();
    const secret = t.attack(19, 6, 'gm');
    expect(reason(t.react('cutting_words', secret.id, 'damage'))).toBe('Você não vê esta rolagem');
    expect(t.react('cutting_words', t.attack(19).id, 'damage', { who: CARLA.playerId }).result.status).toBe('rejected');
    expect(applied(t.react('cutting_words', secret.id, 'damage', { who: GM.playerId }))).toBe(true);
    expect(t.last('roll_reaction')?.visibility).toBe('gm');
    expect(t.session.viewFor(BRUNO.playerId).chat.at(-1)?.kind).toBe('hidden_roll');
  });
});
