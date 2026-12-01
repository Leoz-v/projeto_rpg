import { randomUUID } from 'node:crypto';
import { loadSrdCompendium } from 'rules-engine';
import { CharacterSchema, type EffectInput } from 'rules-engine/schemas';
import { describe, expect, it } from 'vitest';
import dwarfFighter from '../../../packages/rules-engine/tests/fixtures/dwarf-fighter-5.json';
import { type ChatEntry, type SessionCharacter, SessionStateSchema } from '../../shared/protocol';
import { characterSheet } from '../character-sheet';
import { HostSession, type IntentOutcome } from './executor';

/**
 * O que muda um ataque (nota 0105): Brutal Strike com o Reckless Attack,
 * Studied Attacks, Steady Aim, Sundering e Staggering Blow, Tactical Master,
 * Empowered Strikes, Grappler e Peerless Aim. Guerreiro 5 de referência, com
 * as características dadas por ajustes do mestre (os efeitos do compêndio).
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
  walk([compendium.classes, compendium.feats]);
  return found;
}

type Steps = { character: { baseScores: SessionCharacter['baseScores']; steps: unknown } };

function table(...features: string[]) {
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
  for (const feature of features) session.handle(GM.playerId, { kind: 'adjustment.add', data: { characterId: id, name: feature, effects: featureEffects(feature) as never } });
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Tordek', position: { x: 0, y: 0 }, size: 'medium', characterId: id, ownerIds: [ANA.playerId] } });
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Ogre', position: { x: 100, y: 0 }, size: 'large', monsterId: 'ogre' } });
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Goblin', position: { x: 300, y: 0 }, size: 'small', monsterId: 'goblin_warrior' } });
  const tokenId = (name: string) => Object.values(session.state.tokens).find((t) => t.name === name)?.id ?? '';
  const character = (): SessionCharacter => session.state.characters[id] as SessionCharacter;
  const sheet = () => characterSheet(character(), compendium).sheet;
  const add = (itemId: string) => {
    session.handle(ANA.playerId, { kind: 'inventory.add', data: { characterId: id, itemId } });
    const instanceId = character().inventory.items.findLast((i) => i.itemId === itemId)?.instanceId ?? '';
    session.handle(ANA.playerId, { kind: 'inventory.update', data: { characterId: id, instanceId, equipped: true } });
    return instanceId;
  };
  const last = <K extends ChatEntry['kind']>(kind: K) => session.state.chat.findLast((e): e is Extract<ChatEntry, { kind: K }> => e.kind === kind);
  type Extra = Partial<{ riders: { id: string; options?: string[] }[]; disadvantage: boolean; mastery: 'push' | 'sap' | 'slow'; damageType: 'force'; target: string }>;
  const attack = (instanceId: string, rolls: number[], extra: Extra = {}) => {
    queue.push(...rolls);
    const { target, ...rest } = extra;
    const outcome = session.handle(ANA.playerId, { kind: 'attack.make', data: { attacker: { characterId: id, instanceId }, targetTokenId: tokenId(target ?? 'Ogre'), visibility: 'public', ...rest } });
    return { outcome, entry: last('attack_roll') };
  };
  const use = (featureId: string) => session.handle(ANA.playerId, { kind: 'feature.use', data: { characterId: id, featureId } });
  /** Começa o combate e passa até a vez de Tordek. */
  const fight = () => {
    session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [tokenId('Tordek'), tokenId('Ogre'), tokenId('Goblin')] } });
    for (let i = 0; i < 3 && session.state.combat?.combatants[session.state.combat.turn]?.tokenId !== tokenId('Tordek'); i++) session.handle(GM.playerId, { kind: 'combat.next', data: {} });
  };
  const effects = () => session.state.combat?.effects ?? [];
  const valid = () => SessionStateSchema.safeParse(session.state).success;
  return { session, queue, id, tokenId, character, sheet, add, attack, use, fight, effects, last, valid };
}

describe('HostSession: what changes an attack (note 0105)', () => {
  it('Brutal Strike: only with Reckless Attack, drops the Advantage, refuses Disadvantage, and Hamstring Blow lasts in combat', () => {
    const t = table('reckless_attack', 'brutal_strike');
    const sword = t.add('warhammer');
    t.fight();
    const brutal = { riders: [{ id: 'brutal_strike', options: ['hamstring_blow'] }] };
    expect(reason(t.attack(sword, [15], brutal).outcome)).toBe('Brutal Strike: só com Reckless Attack ativo');
    expect(applied(t.use('reckless_attack'))).toBe(true);
    // O Reckless dá Vantagem nos ataques com Força sozinho.
    expect(t.attack(sword, [15, 3, 4]).entry).toMatchObject({ mode: 'advantage', advantage: expect.arrayContaining([expect.stringContaining('Reckless Attack')]) as unknown });
    expect(reason(t.attack(sword, [15], { ...brutal, disadvantage: true }).outcome)).toMatch(/^Brutal Strike: não num ataque com Desvantagem/);
    const hit = t.attack(sword, [15, 4, 6], brutal).entry;
    expect(hit).toMatchObject({ mode: 'normal', advantage: [], hit: true, reminders: expect.arrayContaining([expect.stringMatching(/^Brutal Strike: sem a Vantagem/)]) as unknown });
    expect(hit?.damage?.groups.map((g) => g.source ?? 'arma')).toEqual(['arma', 'Brutal Strike']);
    expect(t.effects()).toEqual([expect.objectContaining({ kind: 'hamstring', targetTokenId: t.tokenId('Ogre'), until: expect.objectContaining({ at: 'turn_start', tokenId: t.tokenId('Tordek') }) as unknown })]);
    expect(t.valid()).toBe(true);
  });

  it('Sundering Blow helps the next attack of another creature; Staggering Blow gives Disadvantage on the next save', () => {
    const t = table('reckless_attack', 'brutal_strike', 'improved_brutal_strike', 'improved_brutal_strike_17');
    const sword = t.add('warhammer');
    t.fight();
    t.use('reckless_attack');
    // Nível 17: dois efeitos e 2d10.
    const hit = t.attack(sword, [15, 4, 6, 6], { riders: [{ id: 'brutal_strike', options: ['sundering_blow', 'staggering_blow'] }] }).entry;
    expect(hit?.damage?.groups.find((g) => g.source === 'Brutal Strike')?.dice).toBe('2d10');
    expect(t.effects().map((e) => e.kind).sort()).toEqual(['staggering', 'sundering']);
    // O próprio Tordek não ganha o +5.
    const own = t.attack(sword, [10, 4]).entry;
    expect(own?.modifier).toBe(hit?.modifier);
    // O Goblin ganha, e o efeito se gasta.
    t.queue.push(10, 3);
    t.session.handle(GM.playerId, { kind: 'attack.make', data: { attacker: { tokenId: t.tokenId('Goblin'), actionId: 'scimitar' }, targetTokenId: t.tokenId('Ogre'), visibility: 'public' } });
    expect(t.last('attack_roll')).toMatchObject({ attackerName: 'Goblin', modifier: 9 });
    expect(t.effects().map((e) => e.kind)).toEqual(['staggering']);
    // A salvaguarda do Ogre: Desvantagem, e o efeito se gasta.
    t.queue.push(12, 5);
    t.session.handle(GM.playerId, { kind: 'save.force', data: { source: { custom: { name: 'Armadilha', ability: 'dex', dc: 10, damage: [], onSuccess: 'none' } }, targetTokenIds: [t.tokenId('Ogre')], visibility: 'public' } });
    expect(t.last('save_roll')?.results[0]).toMatchObject({ mode: 'disadvantage', disadvantage: [expect.stringContaining('Staggering Blow')] });
    expect(t.effects()).toEqual([]);
    expect(t.valid()).toBe(true);
  });

  it('Studied Attacks: a miss gives Advantage on the next attack against the same creature', () => {
    const t = table('studied_attacks');
    const sword = t.add('warhammer');
    t.fight();
    expect(t.attack(sword, [2]).entry).toMatchObject({ hit: false, notes: expect.arrayContaining(['Studied Attacks: Vantagem no próximo ataque contra Ogre']) as unknown });
    expect(t.effects()).toEqual([expect.objectContaining({ kind: 'studied', targetTokenId: t.tokenId('Ogre'), until: expect.objectContaining({ at: 'turn_end' }) as unknown })]);
    // Contra outra criatura, não vale; contra o Ogre, vale e se gasta.
    expect(t.attack(sword, [15, 4], { target: 'Goblin' }).entry?.mode).toBe('normal');
    expect(t.attack(sword, [15, 3, 4]).entry).toMatchObject({ mode: 'advantage', advantage: ['Studied Attacks'] });
    expect(t.effects()).toEqual([]);
  });

  it('Steady Aim: Advantage on the next attack in the turn', () => {
    const t = table('steady_aim');
    const sword = t.add('warhammer');
    t.fight();
    expect(applied(t.use('steady_aim'))).toBe(true);
    expect(t.effects()).toEqual([expect.objectContaining({ kind: 'steady', sourceTokenId: t.tokenId('Tordek'), targetTokenId: t.tokenId('Tordek'), until: { at: 'turn_end', tokenId: t.tokenId('Tordek'), round: 1 } })]);
    expect(t.attack(sword, [15, 3, 4], { target: 'Goblin' }).entry).toMatchObject({ mode: 'advantage', advantage: ['Steady Aim'] });
    expect(t.attack(sword, [15, 4]).entry?.mode).toBe('normal');
  });

  it('Tactical Master swaps the mastery for one attack; Empowered Strikes deals Force with the Unarmed Strike', () => {
    const t = table('tactical_master', 'empowered_strikes');
    const sword = t.add('longsword');
    t.fight();
    expect(t.attack(sword, [15, 4], { mastery: 'slow' }).entry).toMatchObject({ mastery: { property: 'slow' }, notes: expect.arrayContaining(['Tactical Master: Slow no lugar de Sap']) as unknown });
    expect(t.effects().map((e) => e.kind)).toEqual(['slow']);
    // O Ataque Desarmado não tem maestria para trocar.
    expect(reason(t.attack('unarmed', [15], { mastery: 'push' }).outcome)).toBe('Só troca a maestria de uma arma cuja maestria você usa');
    expect(t.attack('unarmed', [15], { damageType: 'force' }).entry?.damage?.groups[0]?.type).toBe('force');
    expect(reason(t.attack(sword, [15], { damageType: 'force' }).outcome)).toBe('Este ataque não causa esse tipo de dano');
  });

  it('Grappler: Advantage against a creature grappled by you; without knowing who grappled, a reminder', () => {
    const t = table();
    t.session.handle(GM.playerId, { kind: 'adjustment.add', data: { characterId: t.id, name: 'Grappler', effects: [{ type: 'attack_advantage', id: 'grappler', name: 'Grappler', against: { grappledByYou: true } }] } });
    const sword = t.add('warhammer');
    t.session.handle(GM.playerId, { kind: 'condition.add', data: { target: { tokenId: t.tokenId('Ogre') }, condition: 'grappled' } });
    expect(t.attack(sword, [15, 4]).entry?.reminders).toContain('Grappler: Vantagem se foi você quem agarrou Ogre');
  });

  it('Peerless Aim: a miss becomes a hit, once until the start of the next turn', () => {
    const t = table('peerless_aim');
    const sword = t.add('warhammer');
    t.fight();
    t.attack(sword, [2]);
    const pending = Object.values(t.session.state.pendingAttacks)[0];
    expect(pending).toBeDefined();
    t.queue.push(5);
    expect(applied(t.session.handle(ANA.playerId, { kind: 'attack.resolve', data: { pendingId: pending?.id ?? '', inspiration: { selfId: 'peerless_aim' } } }))).toBe(true);
    expect(t.last('attack_roll')).toMatchObject({ hit: true, critical: false, notes: expect.arrayContaining(['Peerless Aim: o ataque acerta']) as unknown });
    expect(t.character().resourcesSpent).toMatchObject({ peerless_aim: 1 });
    // Sem usos, o erro não espera; no início do próximo turno, volta.
    t.attack(sword, [2]);
    expect(Object.keys(t.session.state.pendingAttacks)).toEqual([]);
    for (let i = 0; i < 3; i++) t.session.handle(GM.playerId, { kind: 'combat.next', data: {} });
    expect(t.character().resourcesSpent.peerless_aim).toBeUndefined();
    expect(t.valid()).toBe(true);
  });
});
