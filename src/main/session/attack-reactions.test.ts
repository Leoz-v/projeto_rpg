import { randomUUID } from 'node:crypto';
import { loadSrdCompendium } from 'rules-engine';
import { CharacterSchema, type EffectInput } from 'rules-engine/schemas';
import { describe, expect, it } from 'vitest';
import dwarfFighter from '../../../packages/rules-engine/tests/fixtures/dwarf-fighter-5.json';
import { type ChatEntry, type SessionCharacter, SessionStateSchema } from '../../shared/protocol';
import { characterSheet } from '../character-sheet';
import { HostSession, type IntentOutcome } from './executor';

/**
 * As reações e o resto dos ataques (nota 0106): Retaliation e Storm's Thunder
 * no dano recebido, Lifedrinker com o Dado de Vida, Horde Breaker e Superior
 * Hunter's Prey num segundo alvo, Multiattack Defense e Overcome Defenses.
 * Guerreiro 5 de referência, com as características dadas por ajustes do mestre.
 */

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };

const applied = (o: IntentOutcome): boolean => o.result.status === 'applied';
const reason = (o: IntentOutcome): string | undefined => (o.result.status === 'rejected' ? o.result.message : undefined);

/** Os efeitos de uma característica do compêndio, por id. */
function featureEffects(id: string): EffectInput[] {
  const found: EffectInput[] = [];
  const walk = (o: unknown): void => {
    if (Array.isArray(o)) o.forEach(walk);
    else if (o !== null && typeof o === 'object') {
      const record = o as Record<string, unknown>;
      if (record.id === id && typeof record.description === 'string' && Array.isArray(record.effects)) found.push(...(record.effects as EffectInput[]));
      Object.values(record).forEach(walk);
    }
  };
  walk([compendium.classes, compendium.subclasses, compendium.feats, compendium.species]);
  return found;
}

type Steps = { character: { baseScores: SessionCharacter['baseScores']; steps: unknown } };

function table(effects: EffectInput[], opponent = 'ogre') {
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
  const fixture = dwarfFighter as unknown as Steps;
  session.handle(ANA.playerId, { kind: 'character.update', data: { characterId: id, baseScores: fixture.character.baseScores ?? undefined, steps: CharacterSchema.shape.steps.parse(fixture.character.steps) } });
  if (effects.length > 0) session.handle(GM.playerId, { kind: 'adjustment.add', data: { characterId: id, name: 'Teste', effects: effects as never } });
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Tordek', position: { x: 0, y: 0 }, size: 'medium', characterId: id, ownerIds: [ANA.playerId] } });
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Ogre', position: { x: 100, y: 0 }, size: 'large', monsterId: opponent } });
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Goblin', position: { x: 300, y: 0 }, size: 'small', monsterId: 'goblin_warrior' } });
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Longe', position: { x: 1500, y: 1500 }, size: 'small', monsterId: 'goblin_warrior' } });
  const tokenId = (name: string) => Object.values(session.state.tokens).find((t) => t.name === name)?.id ?? '';
  const character = (): SessionCharacter => session.state.characters[id] as SessionCharacter;
  const add = (itemId: string) => {
    session.handle(ANA.playerId, { kind: 'inventory.add', data: { characterId: id, itemId } });
    const instanceId = character().inventory.items.findLast((i) => i.itemId === itemId)?.instanceId ?? '';
    session.handle(ANA.playerId, { kind: 'inventory.update', data: { characterId: id, instanceId, equipped: true } });
    return instanceId;
  };
  const last = <K extends ChatEntry['kind']>(kind: K) => session.state.chat.findLast((e): e is Extract<ChatEntry, { kind: K }> => e.kind === kind);
  const attack = (instanceId: string, rolls: number[], target = 'Ogre', riders?: { id: string; damageType?: 'necrotic' }[]) => {
    queue.push(...rolls);
    const outcome = session.handle(ANA.playerId, { kind: 'attack.make', data: { attacker: { characterId: id, instanceId }, targetTokenId: tokenId(target), visibility: 'public', ...(riders ? { riders } : {}) } });
    return { outcome, entry: last('attack_roll') };
  };
  /** O monstro ataca Tordek com a primeira ação de ataque. */
  const monsterAttack = (name: string, rolls: number[]) => {
    queue.push(...rolls);
    const token = session.state.tokens[tokenId(name)];
    const action = compendium.creatures.find((c) => c.id === token?.monsterId)?.actions.find((a) => a.kind === 'attack');
    session.handle(GM.playerId, { kind: 'attack.make', data: { attacker: { tokenId: tokenId(name), actionId: action?.id ?? '' }, targetTokenId: tokenId('Tordek'), visibility: 'public' } });
    return last('attack_roll');
  };
  const useOn = (featureId: string, entryId: string, targetTokenId?: string) =>
    session.handle(ANA.playerId, { kind: 'feature.use', data: { characterId: id, featureId, entryId, ...(targetTokenId !== undefined ? { targetTokenId } : {}) } });
  const fight = () => {
    session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [tokenId('Tordek'), tokenId('Ogre'), tokenId('Goblin')] } });
    for (let i = 0; i < 3 && session.state.combat?.combatants[session.state.combat.turn]?.tokenId !== tokenId('Tordek'); i++) session.handle(GM.playerId, { kind: 'combat.next', data: {} });
  };
  const valid = () => SessionStateSchema.safeParse(session.state).success;
  return { session, queue, id, tokenId, character, add, attack, monsterAttack, useOn, fight, last, valid };
}

describe('HostSession: reactions and the rest of the attacks (note 0106)', () => {
  it('Retaliation: a melee attack against whoever damaged within 5 ft, spending the Reaction', () => {
    const t = table(featureEffects('retaliation'));
    const sword = t.add('longsword');
    t.fight();
    const hit = t.monsterAttack('Ogre', [18, 5, 5]);
    const proposalId = hit?.damage?.proposalId ?? '';
    expect(reason(t.session.handle(ANA.playerId, { kind: 'damage.react', data: { proposalId, reactionId: 'retaliation' } }))).toBe('Retaliation: escolha a arma do ataque');
    t.queue.push(15, 4);
    expect(applied(t.session.handle(ANA.playerId, { kind: 'damage.react', data: { proposalId, reactionId: 'retaliation', instanceId: sword } }))).toBe(true);
    expect(t.last('damage_reaction')).toMatchObject({ reactionName: 'Retaliation', before: hit?.damage?.total, after: hit?.damage?.total });
    expect(t.last('attack_roll')).toMatchObject({ attackerName: 'Tordek', targetName: 'Ogre', hit: true });
    // Não conta na ação Attack (é Reação) e gasta a Reação.
    expect(t.last('attack_roll')?.notes.some((n) => n.startsWith('Ação Attack'))).toBe(false);
    expect(t.session.state.combat?.usedReactions).toEqual([expect.objectContaining({ characterId: t.id })]);
    // O Goblin, a 10 ft: longe demais.
    const far = t.monsterAttack('Goblin', [18, 3]);
    t.session.handle(GM.playerId, { kind: 'combat.next', data: {} });
    expect(reason(t.session.handle(ANA.playerId, { kind: 'damage.react', data: { proposalId: far?.damage?.proposalId ?? '', reactionId: 'retaliation', instanceId: sword } }))).toMatch(/^Retaliation: Goblin está a \d+ ft \(até 5 ft\)/);
    expect(t.valid()).toBe(true);
  });

  it("Storm's Thunder: 1d8 Thunder on the attacker within 60 ft, as a proposal, spending Giant Ancestry", () => {
    const t = table([{ type: 'resource', id: 'giant_ancestry', name: 'Giant Ancestry', max: 2, recharge: 'long_rest' }, ...featureEffects('storms_thunder')]);
    const hit = t.monsterAttack('Ogre', [18, 5, 5]);
    t.queue.push(6);
    expect(applied(t.session.handle(ANA.playerId, { kind: 'damage.react', data: { proposalId: hit?.damage?.proposalId ?? '', reactionId: 'storms_thunder' } }))).toBe(true);
    expect(t.last('spell_damage')).toMatchObject({ label: "Storm's Thunder", casterName: 'Tordek', results: [{ targetName: 'Ogre', total: 6 }] });
    expect(t.character().resourcesSpent).toMatchObject({ giant_ancestry: 1 });
    expect(Object.values(t.session.state.proposals).some((p) => p.targetTokenId === t.tokenId('Ogre') && p.amount === 6)).toBe(true);
  });

  it.each([false, true])('Lifedrinker spends the largest Hit Die and heals (fixed maximum: %s)', (fixed) => {
    const t = table([
      { type: 'attack_rider', id: 'lifedrinker', name: 'Lifedrinker', dice: '1d6', mode: 'choice', damageType: ['necrotic', 'psychic', 'radiant'] },
      ...featureEffects('lifedrinker').slice(1),
      ...(fixed ? [{ type: 'hit_die_healing', maximum: true } as const] : []),
    ]);
    const sword = t.add('longsword');
    t.session.handle(GM.playerId, { kind: 'hp.change', data: { target: { characterId: t.id }, change: { kind: 'damage', amount: 20 } } });
    const plain = t.attack(sword, [15, 4]).entry;
    expect(reason(t.useOn('lifedrinker_heal', plain?.id ?? ''))).toBe('Lifedrinker (Dado de Vida): só no ataque com Lifedrinker');
    const hit = t.attack(sword, [15, 4, 3], 'Ogre', [{ id: 'lifedrinker', damageType: 'necrotic' }]).entry;
    t.queue.push(7);
    expect(applied(t.useOn('lifedrinker_heal', hit?.id ?? ''))).toBe(true);
    const heal = t.last('hit_die');
    expect(heal).toMatchObject({ die: 10, roll: fixed ? 10 : 7, healed: fixed ? 13 : 10 });
    if (fixed) expect(heal).toHaveProperty('fixedMaximum', true);
    else expect(heal).not.toHaveProperty('fixedMaximum');
    expect(t.queue).toEqual(fixed ? [7] : []);
    expect(t.character().hitDiceSpent).toMatchObject({ 10: 1 });
    expect(reason(t.useOn('lifedrinker_heal', hit?.id ?? ''))).toBe('Lifedrinker (Dado de Vida): já usada neste ataque');
  });

  it('Horde Breaker: another attack with the same weapon against a creature within 5 ft of the target, even after a miss, once per turn', () => {
    const t = table(featureEffects('horde_breaker'));
    const sword = t.add('longsword');
    t.fight();
    const missed = t.attack(sword, [2]).entry;
    expect(reason(t.useOn('horde_breaker', missed?.id ?? ''))).toBe('Horde Breaker: escolha a outra criatura');
    expect(reason(t.useOn('horde_breaker', missed?.id ?? '', t.tokenId('Longe')))).toMatch(/^Horde Breaker: Longe está a \d+ ft de Ogre \(até 5 ft\)/);
    t.queue.push(15, 4);
    expect(applied(t.useOn('horde_breaker', missed?.id ?? '', t.tokenId('Goblin')))).toBe(true);
    expect(t.last('attack_roll')).toMatchObject({ targetName: 'Goblin', weapon: { instanceId: sword } });
    const again = t.attack(sword, [2]).entry;
    expect(reason(t.useOn('horde_breaker', again?.id ?? '', t.tokenId('Goblin')))).toBe('Horde Breaker: uma vez por turno');
    expect(t.valid()).toBe(true);
  });

  it("Superior Hunter's Prey: the mark's damage on another creature within 30 ft, only when the target has your mark", () => {
    const t = table([{ type: 'grant_spell', spellId: 'hunters_mark', ability: 'wis', uses: 'at_will' }, ...featureEffects('superior_hunters_prey')]);
    const sword = t.add('longsword');
    const first = t.attack(sword, [15, 4]).entry;
    expect(reason(t.useOn('superior_hunters_prey', first?.id ?? '', t.tokenId('Goblin')))).toBe("Superior Hunter's Prey: Ogre não tem a sua marca");
    t.session.handle(ANA.playerId, { kind: 'spell.cast', data: { characterId: t.id, spellId: 'hunters_mark', using: 'free' } });
    const castId = t.session.state.chat.findLast((e) => e.kind === 'spell_cast')?.id ?? '';
    expect(applied(t.session.handle(ANA.playerId, { kind: 'spell.effect', data: { entryId: castId, part: 0, targetTokenIds: [t.tokenId('Ogre')] } }))).toBe(true);
    const hit = t.attack(sword, [15, 4, 3]).entry;
    t.queue.push(5);
    expect(applied(t.useOn('superior_hunters_prey', hit?.id ?? '', t.tokenId('Goblin')))).toBe(true);
    expect(t.last('spell_damage')).toMatchObject({ label: "Superior Hunter's Prey", results: [{ targetName: 'Goblin', groups: [{ dice: '1d6', type: 'force' }], total: 5 }] });
  });

  it('Multiattack Defense: whoever hits has Disadvantage on the other attacks against you this turn', () => {
    const t = table(featureEffects('multiattack_defense'));
    t.fight();
    t.session.handle(GM.playerId, { kind: 'combat.next', data: {} });
    t.monsterAttack('Ogre', [18, 5, 5]);
    expect(t.session.state.combat?.effects).toEqual([expect.objectContaining({ kind: 'defended', sourceTokenId: t.tokenId('Tordek'), targetTokenId: t.tokenId('Ogre') })]);
    expect(t.monsterAttack('Ogre', [18, 3, 5, 5])).toMatchObject({ mode: 'disadvantage', disadvantage: ['Multiattack Defense'] });
    // O Goblin não acertou: ataca normal.
    expect(t.monsterAttack('Goblin', [10, 3])?.mode).toBe('normal');
  });

  it('Overcome Defenses: the attack damage ignores the Resistance to its type', () => {
    const plain = table([], 'clay_golem');
    const sword = plain.add('longsword');
    const resisted = plain.attack(sword, [18, 8]).entry;
    expect(resisted?.damage?.defenses.join(' ')).toMatch(/Resistência/);
    const t = table(featureEffects('overcome_defenses'), 'clay_golem');
    const axe = t.add('longsword');
    const full = t.attack(axe, [18, 8]).entry;
    expect(full?.damage?.total).toBe((resisted?.damage?.total ?? 0) * 2 + ((resisted?.damage?.total ?? 0) * 2 < 12 ? 1 : 0));
    expect(full?.notes).toContain('Ignora a Resistência de Ogre (Cortante)');
  });
});
