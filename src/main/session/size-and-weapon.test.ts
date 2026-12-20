import { randomUUID } from 'node:crypto';
import { type Creature, loadSrdCompendium } from 'rules-engine';
import { CharacterSchema } from 'rules-engine/schemas';
import { describe, expect, it } from 'vitest';
import wizard from '../../../packages/rules-engine/tests/fixtures/elf-wizard-7.json';
import { type ChatEntry, type SessionCharacter, SessionStateSchema } from '../../shared/protocol';
import { characterSheet } from '../character-sheet';
import { HostSession, type IntentOutcome } from './executor';

/**
 * Tamanho e arma (nota 0143): a Ana controla a Elara, com a ficha do mago de
 * referência e o True Strike no lugar do Mage Hand (Magic Initiate). O
 * "Sacerdote" do mestre é o Priest do SRD com o Enlarge/Reduce; o Goblin ataca.
 */

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };

const applied = (o: IntentOutcome): boolean => o.result.status === 'applied';

type Fixture = { character: { baseScores: SessionCharacter['baseScores']; steps: unknown } };

const priest = compendium.creatures.find((c) => c.id === 'priest') as Creature;
const cleric: Creature = {
  ...priest,
  id: 'cleric',
  name: 'Sacerdote',
  actions: priest.actions.map((a) => (a.kind === 'spellcasting' ? { ...a, spells: [...a.spells, { spellId: 'enlarge_reduce', uses: 'at_will' as const }] } : a)),
};
const creature = (id: string) => (id === 'cleric' ? cleric : compendium.creatures.find((c) => c.id === id));

const cell = (x: number, y: number) => ({ x: x * 100, y: y * 100 });

function table() {
  const queue: number[] = [];
  const session = new HostSession({ id: randomUUID(), name: 'Mesa' }, GM, {
    rng: { roll: (sides) => Math.min(sides, queue.shift() ?? 1) },
    now: () => 1763769600000,
    newId: randomUUID,
    monsterExists: (id) => creature(id) !== undefined,
    assetExists: () => false,
    pruneSteps: (s) => s,
    itemProblems: () => [],
    characterSheet: (c) => characterSheet(c, compendium).sheet ?? undefined,
    monsterHpMax: (id) => creature(id)?.hp.average,
    creature,
    item: (id) => compendium.items.find((x) => x.id === id),
    spell: (id) => compendium.spells.find((s) => s.id === id),
  });
  session.connect(ANA);
  session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Mesa', width: 20, height: 20 } });
  const mapId = Object.keys(session.state.maps)[0] ?? '';
  session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Elara' } });
  const elara = Object.values(session.state.characters).find((c) => c.name === 'Elara')?.id ?? '';
  const fixture = wizard as Fixture;
  const steps = JSON.parse(JSON.stringify(fixture.character.steps).replace('"mage_hand"', '"true_strike"')) as unknown;
  session.handle(ANA.playerId, { kind: 'character.update', data: { characterId: elara, baseScores: fixture.character.baseScores ?? undefined, steps: CharacterSchema.shape.steps.parse(steps) } });
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Elara', position: cell(5, 5), size: 'medium', characterId: elara, ownerIds: [ANA.playerId] } });
  const place = (name: string, monsterId: string, x: number, y = 5) => session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name, position: cell(x, y), size: 'medium', monsterId } });
  place('Goblin', 'goblin_warrior', 6);
  place('Sacerdote', 'cleric', 4);
  const token = (name: string) => Object.values(session.state.tokens).find((t) => t.name === name)?.id ?? '';
  const tokenOf = (name: string) => session.state.tokens[token(name)];
  const character = (): SessionCharacter => session.state.characters[elara] as SessionCharacter;
  const last = <K extends ChatEntry['kind']>(kind: K) => session.state.chat.findLast((e): e is Extract<ChatEntry, { kind: K }> => e.kind === kind);
  const attack = (attacker: string, actionId: string, target = token('Elara')) => {
    session.handle(GM.playerId, { kind: 'attack.make', data: { attacker: { tokenId: token(attacker), actionId }, targetTokenId: target, visibility: 'public' } });
    return last('attack_roll');
  };
  /** O Sacerdote conjura o Enlarge/Reduce: a parte 0 (voluntário) ou 1 (salvaguarda), a opção 0 (Aumentar) ou 1 (Reduzir). */
  const enlarge = (target: string, part: 0 | 1, option: 0 | 1) => {
    session.handle(GM.playerId, { kind: 'monster.cast', data: { tokenId: token('Sacerdote'), spellId: 'enlarge_reduce' } });
    return session.handle(GM.playerId, { kind: 'spell.effect', data: { entryId: last('spell_cast')?.id ?? '', part, option, targetTokenIds: [token(target)] } });
  };
  const equip = (itemId: string) => {
    session.handle(ANA.playerId, { kind: 'inventory.add', data: { characterId: elara, itemId } });
    const instanceId = character().inventory.items.findLast((i) => i.itemId === itemId)?.instanceId ?? '';
    session.handle(ANA.playerId, { kind: 'inventory.update', data: { characterId: elara, instanceId, equipped: true } });
    return instanceId;
  };
  const valid = () => SessionStateSchema.safeParse(session.state).success;
  return { session, queue, elara, token, tokenOf, character, last, attack, enlarge, equip, valid };
}

describe('HostSession: Enlarge/Reduce (note 0143)', () => {
  it('the token grows one category and goes back when the spell ends', () => {
    const t = table();
    expect(applied(t.enlarge('Elara', 0, 0))).toBe(true);
    expect(t.tokenOf('Elara')).toMatchObject({ size: 'large', resized: { from: 'medium', to: 'large' } });
    expect(t.valid()).toBe(true);
    t.session.handle(GM.playerId, { kind: 'concentration.end', data: { tokenId: t.token('Sacerdote') } });
    expect(t.tokenOf('Elara')).toMatchObject({ size: 'medium', resized: null });
  });

  it('Reduce on an unwilling monster: smaller, and its attacks deal 1d4 less, at least 1', () => {
    const t = table();
    // Falha na salvaguarda de CON.
    t.queue.push(1);
    expect(applied(t.enlarge('Goblin', 1, 1))).toBe(true);
    expect(t.tokenOf('Goblin')).toMatchObject({ size: 'small', resized: { from: 'medium', to: 'small' } });
    // Acerta com 19; o 1d6+2 da cimitarra dá 3; o 1d4 tira 4, mas o dano fica em 1.
    t.queue.push(19, 1, 4);
    const hit = t.attack('Goblin', 'scimitar');
    expect(hit?.hit).toBe(true);
    expect(hit?.damage?.total).toBe(1);
    expect(hit?.notes.some((n) => n.includes('−2 no dano (1d4: 4, o dano não fica abaixo de 1)'))).toBe(true);
    expect(hit?.damage?.penaltyRolls).toEqual([{ rolls: [{ sides: 4, value: 4 }], total: 4 }]);
  });

  it('Enlarge on a monster: 1d4 more on its attacks', () => {
    const t = table();
    t.enlarge('Goblin', 0, 0);
    expect(t.tokenOf('Goblin')?.size).toBe('large');
    // 1d6+2 da cimitarra (1 + 2) e o 1d4 do Enlarge (3).
    t.queue.push(19, 1, 3);
    const hit = t.attack('Goblin', 'scimitar');
    expect(hit?.damage?.groups.map((g) => g.total)).toEqual([3, 3]);
    expect(hit?.damage?.total).toBe(6);
  });
});

describe('HostSession: True Strike (note 0143)', () => {
  it('attacks with the weapon and Intelligence, Radiant if chosen, and does not count as the Attack action', () => {
    const t = table();
    const dagger = t.equip('dagger');
    expect(applied(t.session.handle(ANA.playerId, { kind: 'spell.cast', data: { characterId: t.elara, spellId: 'true_strike', using: 'free' } }))).toBe(true);
    const cast = t.last('spell_cast');
    expect(cast?.effect?.parts).toEqual([{ kind: 'weapon_attack', damageType: 'radiant', extra: '1d6' }]);
    t.queue.push(19, 2, 3);
    const outcome = t.session.handle(ANA.playerId, { kind: 'spell.effect', data: { entryId: cast?.id ?? '', part: 0, targetTokenIds: [t.token('Goblin')], weaponId: dagger, damageType: 'radiant' } });
    expect(applied(outcome)).toBe(true);
    const hit = t.last('attack_roll');
    const sheet = characterSheet(t.character(), compendium).sheet;
    const int = sheet?.abilities.int.modifier ?? 0;
    expect(hit).toMatchObject({ hit: true, spellOf: { entryId: cast?.id, part: 0 }, modifier: int + (sheet?.proficiencyBonus ?? 0) });
    expect(hit?.damage?.groups).toMatchObject([
      { type: 'radiant', total: 2 },
      { type: 'radiant', total: 3 },
    ]);
    expect(hit?.damage?.bonus).toBe(int);
    // O ajuste de um ataque saiu; a magia não ataca de novo.
    expect(t.character().adjustments).toEqual([]);
    expect(applied(t.session.handle(ANA.playerId, { kind: 'spell.effect', data: { entryId: cast?.id ?? '', part: 0, targetTokenIds: [t.token('Goblin')], weaponId: dagger } }))).toBe(false);
    expect(t.valid()).toBe(true);
  });

  it('a miss also spends it, and the weapon must be the caster’s', () => {
    const t = table();
    const dagger = t.equip('dagger');
    t.session.handle(ANA.playerId, { kind: 'spell.cast', data: { characterId: t.elara, spellId: 'true_strike', using: 'free' } });
    const entryId = t.last('spell_cast')?.id ?? '';
    expect(applied(t.session.handle(ANA.playerId, { kind: 'spell.effect', data: { entryId, part: 0, targetTokenIds: [t.token('Goblin')], weaponId: 'nope' } }))).toBe(false);
    t.queue.push(2);
    expect(applied(t.session.handle(ANA.playerId, { kind: 'spell.effect', data: { entryId, part: 0, targetTokenIds: [t.token('Goblin')], weaponId: dagger } }))).toBe(true);
    expect(t.last('attack_roll')?.hit).toBe(false);
    expect(t.character().adjustments).toEqual([]);
  });
});
