import { randomUUID } from 'node:crypto';
import { loadSrdCompendium } from 'rules-engine';
import { CharacterSchema } from 'rules-engine/schemas';
import { describe, expect, it } from 'vitest';
import fighter from '../../../packages/rules-engine/tests/fixtures/dwarf-fighter-5.json';
import { type ChatEntry, type Intent, type SessionCharacter, SessionStateSchema } from '../../shared/protocol';
import { characterSheet } from '../character-sheet';
import { HostSession, type IntentOutcome } from './executor';

/**
 * Venenos (nota 0127): os de ferimento cobrem uma arma e entram uma vez no
 * acerto, com a salvaguarda; os de inalação e de ingestão são usados no alvo.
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
  /** O ataque do personagem com a arma da entrada `instanceId` no goblin. */
  const strike = (instanceId: string) => session.handle(ANA.playerId, { kind: 'attack.make', data: { attacker: { characterId: id, instanceId }, targetTokenId: token('Goblin'), visibility: 'public' } });
  return { session, queue, id, token, character, sheet, give, goblinAttack, useItem, strike, last, valid };
}

describe('HostSession: poisons (note 0127)', () => {
  it('an injury poison coats a piercing or slashing weapon and is delivered once, on the first hit', () => {
    const t = table();
    const axe = t.give('battleaxe');
    const maul = t.give('maul');
    const wyvern = t.give('wyvern_poison');
    expect(reason(t.useItem(wyvern, { weaponId: maul }))).toBe('O tipo de dano da arma não serve');
    expect(applied(t.useItem(wyvern, { weaponId: axe }))).toBe(true);
    expect(t.character().inventory.items.some((e) => e.itemId === 'wyvern_poison')).toBe(false);
    expect(t.character().adjustments.map((a) => a.name)).toContain('Wyvern Poison');
    // Erra: o veneno fica.
    t.queue.push(1);
    t.strike(axe);
    expect(t.character().adjustments.some((a) => a.name === 'Wyvern Poison')).toBe(true);
    // Acerta: a salvaguarda de CON CD 14 com 7d6 (metade no sucesso), e o veneno sai.
    t.queue.push(18, 4, 1, 3, 3, 3, 3, 3, 3, 3);
    expect(applied(t.strike(axe))).toBe(true);
    expect(t.last('save_roll')).toMatchObject({ ability: 'con', dc: 14, results: [{ success: false }] });
    expect(t.character().adjustments.some((a) => a.name === 'Wyvern Poison')).toBe(false);
    t.queue.push(18, 4);
    t.strike(axe);
    expect(t.session.state.chat.filter((e) => e.kind === 'save_roll')).toHaveLength(1);
    expect(t.valid()).toBe(true);
  });

  it('Basic Poison: an extra 1d4 Poison on the hit, then gone; a ranged weapon can be coated', () => {
    const t = table();
    const bow = t.give('longbow');
    expect(applied(t.useItem(t.give('basic_poison'), { weaponId: bow }))).toBe(true);
    t.queue.push(18, 4, 3);
    expect(applied(t.strike(bow))).toBe(true);
    expect(t.last('attack_roll')?.damage?.groups.map((g) => g.type)).toContain('poison');
    expect(t.character().adjustments.some((a) => a.name === 'Basic Poison')).toBe(false);
  });

  it('an inhaled poison on the creatures in the cube, an ingested one on a target', () => {
    const t = table();
    t.queue.push(1);
    expect(applied(t.useItem(t.give('malice'), { self: false, targetTokenIds: [t.token('Goblin')] }))).toBe(true);
    const goblin = () => t.session.state.tokens[t.token('Goblin')];
    expect(goblin()?.conditions.active.map((c) => c.condition)).toEqual(expect.arrayContaining(['poisoned', 'blinded']));
    expect(t.last('item_used')).toMatchObject({ itemName: 'Malice' });
    t.queue.push(6, 1);
    expect(applied(t.useItem(t.give('assassins_blood'), { self: false, targetTokenIds: [t.token('Goblin')] }))).toBe(true);
    expect(t.last('save_roll')).toMatchObject({ dc: 10, results: [{ success: false, damage: { total: 6 } }] });
  });
});
