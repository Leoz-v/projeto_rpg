import { randomUUID } from 'node:crypto';
import { loadSrdCompendium } from 'rules-engine';
import { CharacterSchema } from 'rules-engine/schemas';
import { describe, expect, it } from 'vitest';
import fighter from '../../../packages/rules-engine/tests/fixtures/dwarf-fighter-5.json';
import { type ChatEntry, type Intent, type SessionCharacter, SessionStateSchema } from '../../shared/protocol';
import { characterSheet } from '../character-sheet';
import { HostSession, type IntentOutcome } from './executor';

/**
 * A revisão dos itens com o mestre (nota 0147): Manuals e Tomes, Ring of
 * Free Action, Cloak of Displacement, os talismãs, a Mace of Disruption e a
 * Wand of Wonder, no guerreiro de referência.
 */

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };

const applied = (o: IntentOutcome): boolean => o.result.status === 'applied';
const reason = (o: IntentOutcome): string | undefined => (o.result.status === 'rejected' ? o.result.message : undefined);

type Fixture = { character: { baseScores: SessionCharacter['baseScores']; steps: unknown } };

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
  const fixture = fighter as Fixture;
  session.handle(ANA.playerId, { kind: 'character.update', data: { characterId: id, baseScores: fixture.character.baseScores ?? undefined, steps: CharacterSchema.shape.steps.parse(fixture.character.steps) } });
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Herói', position: { x: 0, y: 0 }, size: 'medium', characterId: id, ownerIds: [ANA.playerId] } });
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Goblin', position: { x: 100, y: 0 }, size: 'small', monsterId: 'goblin_warrior' } });
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Zumbi', position: { x: 100, y: 100 }, size: 'medium', monsterId: 'zombie' } });
  const token = (name: string) => Object.values(session.state.tokens).find((t) => t.name === name)?.id ?? '';
  const character = (): SessionCharacter => session.state.characters[id] as SessionCharacter;
  const give = (itemId: string, extra: { baseItemId?: string } = {}): string => {
    session.handle(ANA.playerId, { kind: 'inventory.add', data: { characterId: id, itemId, ...extra } });
    const entry = character().inventory.items.findLast((e) => e.itemId === itemId);
    const attune = compendium.items.some((i) => i.id === itemId && i.kind === 'magic_item' && i.attunement);
    session.handle(ANA.playerId, { kind: 'inventory.update', data: { characterId: id, instanceId: entry?.instanceId ?? '', equipped: true, ...(attune ? { attuned: true } : {}) } });
    return entry?.instanceId ?? '';
  };
  const useItem = (instanceId: string, targets: string[], extra: Partial<Extract<Intent, { kind: 'item.use' }>['data']> = {}) =>
    session.handle(ANA.playerId, { kind: 'item.use', data: { characterId: id, instanceId, self: false, targetTokenIds: targets, ...extra } });
  const attack = (instanceId: string, target: string, riders?: { id: string }[]) =>
    session.handle(ANA.playerId, { kind: 'attack.make', data: { attacker: { characterId: id, instanceId }, targetTokenId: target, visibility: 'public', ...(riders ? { riders } : {}) } });
  const spent = (instanceId: string) => character().inventory.items.find((e) => e.instanceId === instanceId)?.chargesSpent ?? 0;
  const conditionsOf = (name: string) => session.state.tokens[token(name)]?.conditions.active.map((c) => c.condition) ?? [];
  const last = <K extends ChatEntry['kind']>(kind: K) => session.state.chat.findLast((e): e is Extract<ChatEntry, { kind: K }> => e.kind === kind);
  const valid = () => SessionStateSchema.safeParse(session.state).success;
  return { session, queue, id, token, character, give, useItem, attack, spent, conditionsOf, last, valid };
}
describe('HostSession: items reviewed from the GM backlog (note 0147)', () => {
  it('a Manual: +2 for good, up to 30, only on who uses it; the item loses its magic', () => {
    const t = table();
    const manual = t.give('manual_of_bodily_health');
    const before = characterSheet(t.character(), compendium).sheet?.abilities.con.total ?? 0;
    expect(reason(t.useItem(manual, [t.token('Goblin')]))).toContain('só em quem usa');
    expect(applied(t.useItem(manual, [], { self: true }))).toBe(true);
    expect(characterSheet(t.character(), compendium).sheet?.abilities.con.total).toBe(before + 2);
    expect(t.character().adjustments).toMatchObject([{ name: 'Manual of Bodily Health' }]);
    expect(t.character().inventory.items.some((e) => e.instanceId === manual)).toBe(false);
    expect(t.valid()).toBe(true);
  });

  it('Ring of Free Action: magic does not Paralyze', () => {
    const t = table();
    t.give('ring_of_free_action');
    const wand = t.give('wand_of_paralysis');
    t.queue.push(1);
    expect(applied(t.useItem(wand, [], { self: true }))).toBe(true);
    expect(t.character().conditions.active).toEqual([]);
  });

  it('Cloak of Displacement: Disadvantage against the wearer, off after damage until the start of the next turn', () => {
    const t = table();
    t.give('cloak_of_displacement');
    const hero = t.token('Herói');
    const goblinAttack = () => t.session.handle(GM.playerId, { kind: 'attack.make', data: { attacker: { tokenId: t.token('Goblin'), actionId: 'scimitar' }, targetTokenId: hero, visibility: 'public' } });
    t.queue.push(10, 10);
    t.session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [hero, t.token('Goblin')] } });
    t.queue.push(18, 18, 3);
    goblinAttack();
    expect(t.last('attack_roll')?.mode).toBe('disadvantage');
    const proposal = Object.values(t.session.state.proposals).find((p) => p.targetTokenId === hero);
    t.session.handle(GM.playerId, { kind: 'damage.apply', data: { proposalId: proposal?.id ?? '' } });
    expect(t.session.state.combat?.effects).toMatchObject([{ kind: 'suppressed', targetTokenId: hero }]);
    t.queue.push(18, 3);
    goblinAttack();
    expect(t.last('attack_roll')?.mode).toBe('normal');
    expect(t.valid()).toBe(true);
  });

  it('Talisman of Ultimate Evil: the fissure destroys on a failure, 4d6 Psychic on a success', () => {
    const t = table();
    const talisman = t.give('talisman_of_ultimate_evil');
    t.queue.push(1);
    expect(applied(t.useItem(talisman, [t.token('Zumbi')]))).toBe(true);
    expect(t.session.state.tokens[t.token('Zumbi')]?.dead).toBe(true);
    expect(t.last('damage_applied')?.notes[0]).toContain('destruído');
    expect(t.spent(talisman)).toBe(1);
    // O Goblin (DES +2) passa com 20 contra a CD 20: 4d6 Psíquico proposto.
    t.queue.push(20, 2, 2, 2, 2);
    t.useItem(talisman, [t.token('Goblin')]);
    expect(t.session.state.tokens[t.token('Goblin')]?.dead).toBe(false);
    expect(Object.values(t.session.state.proposals).find((p) => p.targetTokenId === t.token('Goblin'))?.amount).toBe(8);
    expect(t.valid()).toBe(true);
  });

  it('Mace of Disruption: the Undead with 25 HP or fewer after the damage saves or is destroyed', () => {
    const t = table();
    const mace = t.give('mace_of_disruption');
    t.queue.push(15, 1, 1, 1);
    t.attack(mace, t.token('Zumbi'));
    const proposal = Object.values(t.session.state.proposals).find((p) => p.targetTokenId === t.token('Zumbi'));
    expect(proposal).toBeDefined();
    t.queue.push(1);
    t.session.handle(GM.playerId, { kind: 'damage.apply', data: { proposalId: proposal?.id ?? '' } });
    expect(t.last('save_roll')).toMatchObject({ label: 'Mace of Disruption', ability: 'wis', dc: 15 });
    expect(t.session.state.tokens[t.token('Zumbi')]?.dead).toBe(true);
    // O Goblin não é Fiend nem Undead: nada.
    const before = t.session.state.chat.filter((e) => e.kind === 'save_roll').length;
    t.queue.push(15, 1);
    t.attack(mace, t.token('Goblin'));
    const other = Object.values(t.session.state.proposals).find((p) => p.targetTokenId === t.token('Goblin'));
    t.session.handle(GM.playerId, { kind: 'damage.apply', data: { proposalId: other?.id ?? '' } });
    expect(t.session.state.chat.filter((e) => e.kind === 'save_roll')).toHaveLength(before);
  });

  it('Wand of Wonder: the Host rolls the table (and the line die) and shows it in the chat', () => {
    const t = table();
    const wand = t.give('wand_of_wonder');
    // d100 = 7 (a magia), d10 = 5 (Fireball).
    t.queue.push(7, 5);
    expect(applied(t.useItem(wand, [], { self: true }))).toBe(true);
    expect(t.last('item_used')?.table).toMatchObject({
      roll: 7, rolls: [{ sides: 100, value: 7 }],
      diceTerms: [{ sides: 100, count: 1, total: 7, results: [{ face: 7, status: 'kept' }] }],
      sub: { roll: 5, text: 'Fireball', rolls: [{ sides: 10, value: 5 }],
        diceTerms: [{ sides: 10, count: 1, total: 5, results: [{ face: 5, status: 'kept' }] }] },
    });
    expect(t.spent(wand)).toBe(1);
  });
});
