import { randomUUID } from 'node:crypto';
import { loadSrdCompendium } from 'rules-engine';
import { CharacterSchema } from 'rules-engine/schemas';
import { describe, expect, it } from 'vitest';
import fighter from '../../../packages/rules-engine/tests/fixtures/dwarf-fighter-5.json';
import { type ChatEntry, type Intent, type SessionCharacter, SessionStateSchema } from '../../shared/protocol';
import { characterSheet } from '../character-sheet';
import { HostSession, type IntentOutcome } from './executor';

/**
 * Os itens no ataque e nas reações (nota 0117): Wand of Paralysis, Rope of
 * Entanglement, Iron Bands, Ring of the Ram, Gloves of Missile Snaring, Staff
 * of Withering, Sword of Wounding e Oathbow, no guerreiro de referência.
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
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Ogro', position: { x: 300, y: 0 }, size: 'large', monsterId: 'ogre' } });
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

describe('HostSession: items that force a save (note 0117)', () => {
  it('Wand of Paralysis: a CON save or Paralyzed, with a charge; Rope of Entanglement: a DEX save or Restrained', () => {
    const t = table();
    const wand = t.give('wand_of_paralysis');
    t.queue.push(2);
    expect(applied(t.useItem(wand, [t.token('Goblin')]))).toBe(true);
    expect(t.conditionsOf('Goblin')).toContain('paralyzed');
    expect(t.spent(wand)).toBe(1);
    const rope = t.give('rope_of_entanglement');
    t.queue.push(2);
    expect(applied(t.useItem(rope, [t.token('Ogro')]))).toBe(true);
    expect(t.conditionsOf('Ogro')).toContain('restrained');
    expect(t.valid()).toBe(true);
  });
});

describe('HostSession: items that attack (note 0117)', () => {
  it('Iron Bands: DEX + proficiency to hit, Restrained on a hit, once per dawn', () => {
    const t = table();
    const bands = t.give('iron_bands');
    t.queue.push(15);
    expect(applied(t.useItem(bands, [t.token('Goblin')]))).toBe(true);
    // DES +1 e proficiência +3.
    expect(t.last('attack_roll')).toMatchObject({ label: 'Iron Bands', modifier: 4, total: 19, hit: true });
    expect(t.conditionsOf('Goblin')).toContain('restrained');
    expect(reason(t.useItem(bands, [t.token('Goblin')]))).toBeDefined();
  });

  it('Ring of the Ram: +7, and 2d10 Force per charge spent (1 to 3)', () => {
    const t = table();
    const ring = t.give('ring_of_the_ram');
    expect(reason(t.useItem(ring, [t.token('Ogro')], { charges: 4 }))).toBe('Ring of the Ram: de 1 a 3 cargas');
    t.queue.push(15, 1, 1, 1, 1, 1, 1);
    expect(applied(t.useItem(ring, [t.token('Ogro')], { charges: 3 }))).toBe(true);
    const entry = t.last('attack_roll');
    expect(entry).toMatchObject({ modifier: 7, hit: true, damage: { groups: [{ dice: '6d10', type: 'force', total: 6 }] } });
    expect(entry?.notes).toContain('3 carga(s)');
    expect(t.spent(ring)).toBe(3);
  });
});

describe('HostSession: items on the weapon and in reactions (note 0117)', () => {
  it('Staff of Withering: the extra damage spends a charge and forces a CON save on the hit', () => {
    const t = table();
    const staff = t.give('staff_of_withering', { baseItemId: 'quarterstaff' });
    t.queue.push(18, 3, 4, 4, 2);
    expect(applied(t.attack(staff, t.token('Ogro'), [{ id: 'staff_of_withering' }]))).toBe(true);
    expect(t.last('attack_roll')?.damage?.groups.map((g) => g.type)).toEqual(['bludgeoning', 'necrotic']);
    const save = t.last('save_roll');
    expect(save).toMatchObject({ ability: 'con', dc: 15, actorName: 'Herói' });
    expect(t.last('feature_used')).toMatchObject({ featureName: 'Staff of Withering: acerto' });
    expect(t.last('feature_used')?.notes).toContain('Na falha: Desvantagem em testes e salvaguardas de Força e Constituição por 1 hora');
    expect(t.spent(staff)).toBe(1);
  });

  it('Sword of Wounding: the extra damage is automatic and forces the save', () => {
    const t = table();
    const sword = t.give('sword_of_wounding', { baseItemId: 'longsword' });
    t.queue.push(18, 3, 2, 2, 1);
    expect(applied(t.attack(sword, t.token('Ogro')))).toBe(true);
    expect(t.last('save_roll')).toMatchObject({ ability: 'con', dc: 15 });
    expect(t.last('feature_used')?.notes.join(' ')).toContain('Não recupera PV por 1 hora');
  });

  it('Oathbow: the sworn enemy gets Advantage and the extra 3d6; another target does not', () => {
    const t = table();
    const bow = t.give('oathbow', { baseItemId: 'longbow' });
    expect(applied(t.session.handle(ANA.playerId, { kind: 'feature.use', data: { characterId: t.id, featureId: 'oathbow', targetTokenId: t.token('Ogro') } }))).toBe(true);
    t.queue.push(15, 15, 3, 2, 2, 2);
    t.attack(bow, t.token('Ogro'));
    const sworn = t.last('attack_roll');
    expect(sworn?.mode).toBe('advantage');
    expect(sworn?.damage?.groups.some((g) => g.source === 'Oathbow')).toBe(true);
    t.queue.push(15, 3);
    t.attack(bow, t.token('Goblin'));
    const other = t.last('attack_roll');
    expect(other?.mode).toBe('normal');
    expect(other?.damage?.groups.some((g) => g.source === 'Oathbow')).toBe(false);
  });

  it('Gloves of Missile Snaring: reduce the damage of a ranged weapon hit, not a melee one', () => {
    const t = table();
    t.give('gloves_of_missile_snaring');
    const goblinAttack = (actionId: string) =>
      t.session.handle(GM.playerId, { kind: 'attack.make', data: { attacker: { tokenId: t.token('Goblin'), actionId }, targetTokenId: t.token('Herói'), visibility: 'public' } });
    t.queue.push(20, 6, 6);
    goblinAttack('scimitar');
    const melee = Object.values(t.session.state.proposals).at(-1);
    expect(reason(t.session.handle(ANA.playerId, { kind: 'damage.react', data: { proposalId: melee?.id ?? '', reactionId: 'gloves_of_missile_snaring' } }))).toBe('Gloves of Missile Snaring só vale num ataque à distância');
    t.queue.push(20, 6, 6, 5);
    goblinAttack('shortbow');
    const ranged = Object.values(t.session.state.proposals).at(-1);
    expect(applied(t.session.handle(ANA.playerId, { kind: 'damage.react', data: { proposalId: ranged?.id ?? '', reactionId: 'gloves_of_missile_snaring' } }))).toBe(true);
    // 14 no crítico (6 + 6 + 2), menos 1d10 (5) + DES (+1).
    expect(t.session.state.proposals[ranged?.id ?? '']?.amount).toBe(8);
    expect(t.valid()).toBe(true);
  });
});
