import { randomUUID } from 'node:crypto';
import { loadSrdCompendium } from 'rules-engine';
import { CharacterSchema } from 'rules-engine/schemas';
import { describe, expect, it } from 'vitest';
import dwarfFighter from '../../../packages/rules-engine/tests/fixtures/dwarf-fighter-5.json';
import goliathWarlock from '../../../packages/rules-engine/tests/fixtures/goliath-warlock-5.json';
import { type AttackUse, type ChatEntry, type SessionCharacter, SessionStateSchema } from '../../shared/protocol';
import { characterSheet } from '../character-sheet';
import { HostSession, type IntentOutcome } from './executor';

/**
 * Ataques no turno (nota 0104): o contador da ação Attack com o Extra Attack e
 * o Action Surge, o ataque extra da Light e a arma do pacto. Guerreiro 5:
 * Extra Attack, Action Surge. Bruxo 5 com Pacto da Lâmina e Thirsting Blade.
 */

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };

const applied = (o: IntentOutcome): boolean => o.result.status === 'applied';
const reason = (o: IntentOutcome): string | undefined => (o.result.status === 'rejected' ? o.result.message : undefined);

type Steps = { character: { baseScores: SessionCharacter['baseScores']; steps: unknown } };

/** O bruxo de referência com o Pacto da Lâmina no lugar do Pacto do Tomo, e o Thirsting Blade no nível 5. */
function bladeSteps(): unknown {
  const json = JSON.stringify((goliathWarlock as unknown as Steps).character.steps);
  const steps = JSON.parse(json.replace('"pact_of_the_tome"', '"pact_of_the_blade"').replace('"ascendant_step"', '"thirsting_blade"')) as { selections: { choiceId: string }[] }[];
  return steps.map((s) => ({ ...s, selections: s.selections.filter((x) => !x.choiceId.startsWith('invocations_1_tome')) }));
}

function table(who: 'fighter' | 'warlock') {
  const queue: number[] = [];
  const session = new HostSession({ id: randomUUID(), name: 'Arena' }, GM, {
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
  session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Arena', width: 20, height: 20 } });
  const mapId = Object.keys(session.state.maps)[0] ?? '';
  session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Tordek' } });
  const id = Object.keys(session.state.characters)[0] ?? '';
  const fixture = (who === 'fighter' ? dwarfFighter : goliathWarlock) as unknown as Steps;
  const steps = CharacterSchema.shape.steps.parse(who === 'fighter' ? fixture.character.steps : bladeSteps());
  session.handle(ANA.playerId, { kind: 'character.update', data: { characterId: id, baseScores: fixture.character.baseScores ?? undefined, steps } });
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Tordek', position: { x: 0, y: 0 }, size: 'medium', characterId: id, ownerIds: [ANA.playerId] } });
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Ogre', position: { x: 100, y: 0 }, size: 'large', monsterId: 'ogre' } });
  const tokenId = (name: string) => Object.values(session.state.tokens).find((t) => t.name === name)?.id ?? '';
  const character = (): SessionCharacter => session.state.characters[id] as SessionCharacter;
  const add = (itemId: string) => {
    session.handle(ANA.playerId, { kind: 'inventory.add', data: { characterId: id, itemId } });
    const instanceId = character().inventory.items.findLast((i) => i.itemId === itemId)?.instanceId ?? '';
    session.handle(ANA.playerId, { kind: 'inventory.update', data: { characterId: id, instanceId, equipped: true } });
    return instanceId;
  };
  const last = <K extends ChatEntry['kind']>(kind: K) => session.state.chat.findLast((e): e is Extract<ChatEntry, { kind: K }> => e.kind === kind);
  const attack = (instanceId: string, use?: AttackUse, extra: { damageType?: 'necrotic' } = {}) => {
    queue.push(15, 4);
    const outcome = session.handle(ANA.playerId, { kind: 'attack.make', data: { attacker: { characterId: id, instanceId }, targetTokenId: tokenId('Ogre'), visibility: 'public', ...(use ? { use } : {}), ...extra } });
    return { outcome, entry: last('attack_roll') };
  };
  /** Começa o combate e passa até a vez de Tordek. */
  const fight = () => {
    session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [tokenId('Tordek'), tokenId('Ogre')] } });
    if (session.state.combat?.combatants[session.state.combat.turn]?.tokenId !== tokenId('Tordek')) session.handle(GM.playerId, { kind: 'combat.next', data: {} });
  };
  const valid = () => SessionStateSchema.safeParse(session.state).success;
  return { session, queue, id, tokenId, character, add, attack, fight, last, valid };
}

describe('HostSession: attacks in the turn (note 0104)', () => {
  it('counts the Attack action attacks of the turn and warns past the Extra Attack, only in combat and on the own turn', () => {
    const t = table('fighter');
    const sword = t.add('longsword');
    // Fora do combate: não conta.
    expect(t.attack(sword).entry?.notes).not.toContain('Ação Attack: ataque 1 de 2');
    t.fight();
    expect(t.attack(sword).entry?.notes).toContain('Ação Attack: ataque 1 de 2');
    expect(t.attack(sword).entry).toMatchObject({ notes: expect.arrayContaining(['Ação Attack: ataque 2 de 2']) as unknown, reminders: expect.not.arrayContaining([expect.stringContaining('Passou')]) as unknown });
    const third = t.attack(sword).entry;
    expect(third?.reminders).toContain('Passou dos ataques da ação Attack (3 de 2): confiram');
    // Outro (reação, característica) não conta.
    expect(t.attack(sword, 'other').entry?.notes.some((n) => n.startsWith('Ação Attack'))).toBe(false);
    // O turno seguinte do Ogre não é dele: não conta, e na volta começa de novo.
    t.session.handle(GM.playerId, { kind: 'combat.next', data: {} });
    expect(t.attack(sword).entry?.notes.some((n) => n.startsWith('Ação Attack'))).toBe(false);
    t.session.handle(GM.playerId, { kind: 'combat.next', data: {} });
    expect(t.attack(sword).entry?.notes).toContain('Ação Attack: ataque 1 de 2');
    expect(t.valid()).toBe(true);
  });

  it('Action Surge spends the use and gives one more Attack action in the turn', () => {
    const t = table('fighter');
    const sword = t.add('longsword');
    t.fight();
    t.attack(sword);
    t.attack(sword);
    expect(applied(t.session.handle(ANA.playerId, { kind: 'feature.use', data: { characterId: t.id, featureId: 'action_surge' } }))).toBe(true);
    expect(t.character().resourcesSpent).toMatchObject({ action_surge: 1 });
    expect(t.session.state.combat?.turnAttacks).toMatchObject({ attacks: 2, actions: 2 });
    expect(t.attack(sword).entry).toMatchObject({ notes: expect.arrayContaining(['Ação Attack: ataque 3 de 4']) as unknown });
    expect(t.attack(sword).entry?.reminders.some((r) => r.startsWith('Passou'))).toBe(false);
    // Sem usos: recusado.
    expect(applied(t.session.handle(ANA.playerId, { kind: 'feature.use', data: { characterId: t.id, featureId: 'action_surge' } }))).toBe(false);
  });

  it('the Light extra attack: only with a Light weapon, without the positive modifier in the damage, and warns twice', () => {
    const t = table('fighter');
    const sword = t.add('longsword');
    const dagger = t.add('dagger');
    t.fight();
    expect(reason(t.attack(sword, 'light').outcome)).toBe('O ataque extra é de uma arma Light');
    t.attack(dagger);
    // d20 15 acerta; dano 1d4 = 4, sem o +4 de Força (Defense, sem Two-Weapon Fighting).
    const light = t.attack(dagger, 'light').entry;
    expect(light).toMatchObject({ hit: true, notes: expect.arrayContaining(['Ataque extra (Light), Ação Bônus']) as unknown, damage: { bonus: 0, total: 4 } });
    expect(t.attack(dagger, 'light').entry?.reminders).toContain('Segundo ataque extra da Light no turno: confiram');
    expect(t.session.state.combat?.turnAttacks).toMatchObject({ attacks: 1, light: true });
  });

  it('Pact of the Blade: binds a melee weapon, attacks with Charisma and proficiency, and changes the damage type', () => {
    const t = table('warlock');
    const sword = t.add('greatsword');
    const bow = t.add('shortbow');
    expect(reason(t.session.handle(ANA.playerId, { kind: 'inventory.update', data: { characterId: t.id, instanceId: bow, pact: true } }))).toBe('A arma do pacto é uma arma corpo a corpo');
    expect(applied(t.session.handle(ANA.playerId, { kind: 'inventory.update', data: { characterId: t.id, instanceId: sword, pact: true } }))).toBe(true);
    const sheet = characterSheet(t.character(), compendium).sheet;
    const attack = sheet?.attacks.find((a) => a.instanceId === sword);
    // CAR +4, proficiência +3: +7; dano 2d6+4.
    expect(attack).toMatchObject({ ability: 'cha', proficient: true, attack: { total: 7 }, pact: true, damageTypes: ['necrotic', 'psychic', 'radiant'] });
    expect(sheet?.attackAction).toEqual({ attacks: 1, pactAttacks: 2, twoWeaponFighting: false });
    expect(t.attack(sword, undefined, { damageType: 'necrotic' }).entry?.damage?.groups[0]?.type).toBe('necrotic');
    // Vincular outra desfaz a anterior; desvincular tira.
    const other = t.add('longsword');
    t.session.handle(ANA.playerId, { kind: 'inventory.update', data: { characterId: t.id, instanceId: other, pact: true } });
    expect(t.character().inventory.items.filter((i) => i.pact === true).map((i) => i.instanceId)).toEqual([other]);
    t.session.handle(ANA.playerId, { kind: 'inventory.update', data: { characterId: t.id, instanceId: other, pact: false } });
    expect(t.character().inventory.items.some((i) => i.pact === true)).toBe(false);
    expect(reason(t.attack(sword, undefined, { damageType: 'necrotic' }).outcome)).toBe('Este ataque não causa esse tipo de dano');
    expect(t.valid()).toBe(true);
  });

  it('only a character with Pact of the Blade binds a weapon', () => {
    const t = table('fighter');
    const sword = t.add('longsword');
    expect(reason(t.session.handle(ANA.playerId, { kind: 'inventory.update', data: { characterId: t.id, instanceId: sword, pact: true } }))).toBe('Tordek não tem o Pacto da Lâmina');
  });
});
