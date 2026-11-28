import { randomUUID } from 'node:crypto';
import { type Effect, loadSrdCompendium } from 'rules-engine';
import { CharacterSchema } from 'rules-engine/schemas';
import { describe, expect, it } from 'vitest';
import dwarfMonk from '../../../packages/rules-engine/tests/fixtures/dwarf-monk-6.json';
import tieflingRogue from '../../../packages/rules-engine/tests/fixtures/tiefling-rogue-5.json';
import { type ChatEntry, type Intent, type SessionCharacter, SessionStateSchema } from '../../shared/protocol';
import { characterSheet } from '../character-sheet';
import { HostSession, type IntentOutcome } from './executor';

/**
 * Opções do Sneak Attack (Cunning Strike, Devious Strikes) e o Quivering Palm
 * (nota 0085). Ladino 5: Rapier +7 (1d8+4), Sneak Attack 3d6, CD 15. Monge 6:
 * Desarmado +7 (1d8+4), CD 13. Goblin Warrior: CA 15, DES +2, CON +0.
 */

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };

const applied = (o: IntentOutcome): boolean => o.result.status === 'applied';
const reason = (o: IntentOutcome): string | undefined => (o.result.status === 'rejected' ? o.result.message : undefined);

function table(who: 'rogue' | 'monk', goblinSize: 'small' | 'huge' = 'small') {
  const queue: number[] = [];
  const session = new HostSession({ id: randomUUID(), name: 'Beco' }, GM, {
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
  session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Beco', width: 20, height: 20 } });
  const mapId = Object.keys(session.state.maps)[0] ?? '';
  session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Lia' } });
  const id = Object.keys(session.state.characters)[0] ?? '';
  const fixture = (who === 'rogue' ? tieflingRogue : dwarfMonk) as unknown as { character: { baseScores: SessionCharacter['baseScores']; steps: unknown } };
  session.handle(ANA.playerId, { kind: 'character.update', data: { characterId: id, baseScores: fixture.character.baseScores ?? undefined, steps: CharacterSchema.shape.steps.parse(fixture.character.steps) } });
  const place = (name: string, x: number, data: Partial<Extract<Intent, { kind: 'token.create' }>['data']>) =>
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name, position: { x, y: 0 }, size: 'medium', ...data } });
  place('Lia', 0, { characterId: id, ownerIds: [ANA.playerId] });
  place('Goblin', 100, { size: goblinSize, monsterId: 'goblin_warrior' });
  place('Outro', 0, { monsterId: 'goblin_warrior' });
  const tokenId = (name: string) => Object.values(session.state.tokens).find((t) => t.name === name)?.id ?? '';
  const character = (): SessionCharacter => session.state.characters[id] as SessionCharacter;
  const add = (itemId: string, equipped = false) => {
    session.handle(ANA.playerId, { kind: 'inventory.add', data: { characterId: id, itemId } });
    const instanceId = character().inventory.items.findLast((i) => i.itemId === itemId)?.instanceId ?? '';
    if (equipped) session.handle(ANA.playerId, { kind: 'inventory.update', data: { characterId: id, instanceId, equipped: true } });
    return instanceId;
  };
  const rapier = who === 'rogue' ? add('rapier', true) : 'unarmed';
  const last = <K extends ChatEntry['kind']>(kind: K) => session.state.chat.findLast((e): e is Extract<ChatEntry, { kind: K }> => e.kind === kind);
  const all = <K extends ChatEntry['kind']>(kind: K) => session.state.chat.filter((e): e is Extract<ChatEntry, { kind: K }> => e.kind === kind);
  /** Ataque contra o Goblin com o Sneak Attack e as opções. */
  const strike = (options: string[] | undefined, rolls: number[], target = 'Goblin') => {
    queue.push(...rolls);
    const riders = who === 'rogue' ? [{ id: 'sneak_attack', ...(options ? { options } : {}) }] : undefined;
    const outcome = session.handle(ANA.playerId, { kind: 'attack.make', data: { attacker: { characterId: id, instanceId: rapier }, targetTokenId: tokenId(target), visibility: 'public', ...(riders ? { riders } : {}) } });
    return { outcome, entry: last('attack_roll') };
  };
  const groups = () => (last('attack_roll')?.damage?.groups ?? []).map((g) => [g.source, g.dice]);
  const adjust = (effects: unknown[]) => session.handle(GM.playerId, { kind: 'adjustment.add', data: { characterId: id, name: 'Teste', effects: effects as Effect[] } });
  const use = (featureId: string, data: Partial<Extract<Intent, { kind: 'feature.use' }>['data']> = {}) => session.handle(ANA.playerId, { kind: 'feature.use', data: { characterId: id, featureId, ...data } });
  const goblin = () => Object.values(session.state.tokens).find((t) => t.name === 'Goblin');
  const conditions = () => goblin()?.conditions.active.map((c) => c.condition);
  const valid = () => SessionStateSchema.safeParse(session.state).success;
  return { session, queue, id, tokenId, character, add, strike, groups, last, all, adjust, use, goblin, conditions, valid };
}

const option = (id: string, dice: number, parts: unknown[]) => ({ type: 'rider_option', rider: 'sneak_attack', id, name: id, dice, parts });
const limit = (max: number) => ({ type: 'rider_option_limit', rider: 'sneak_attack', max });

describe('HostSession: Cunning Strike (note 0085)', () => {
  it('Trip trades a Sneak Attack die for a DEX save against Prone, after the damage', () => {
    const t = table('rogue');
    // d20 15 + 7 = 22; Rapier 1d8 = 5; Sneak Attack 2d6 = 3 + 3; DES do Goblin: 2 + 2 = 4 contra CD 15.
    const { outcome, entry } = t.strike(['trip'], [15, 5, 3, 3, 2]);
    expect(applied(outcome)).toBe(true);
    expect(t.groups()).toEqual([
      [undefined, '1d8'],
      ['Sneak Attack', '2d6'],
    ]);
    expect(t.last('feature_used')).toMatchObject({ featureName: 'Sneak Attack: Trip', featureId: 'trip', attackOf: entry?.id, notes: ['1 dado(s) de Sneak Attack'] });
    expect(t.last('save_roll')).toMatchObject({ label: 'Sneak Attack: Trip', ability: 'dex', dc: 15 });
    expect(t.conditions()).toEqual(['prone']);
    expect(t.valid()).toBe(true);
  });

  it('Trip leaves out a target larger than Large', () => {
    const t = table('rogue', 'huge');
    t.strike(['trip'], [15, 5, 3, 3]);
    expect(t.last('feature_used')?.notes).toContain('Goblin: grande demais para Sneak Attack: Trip');
    expect(t.last('save_roll')).toBeUndefined();
    expect(t.conditions()).toEqual([]);
  });

  it("Poison needs a Poisoner's Kit, and the failure notes the repeated save", () => {
    const t = table('rogue');
    expect(reason(t.strike(['poison'], [15]).outcome)).toBe("Poison: precisa de Poisoner's Kit no inventário");
    expect(t.last('attack_roll')).toBeUndefined();
    t.add('poisoners_kit');
    // CON do Goblin: 1 + 0 contra CD 15.
    t.strike(['poison'], [15, 5, 3, 3, 1]);
    expect(t.conditions()).toEqual(['poisoned']);
    expect(t.last('feature_used')?.notes).toContain('Na falha: Envenenado por 1 minuto; repete a salvaguarda no fim de cada turno dele');
  });

  it('a miss uses nothing; Withdraw is just the note', () => {
    const t = table('rogue');
    t.strike(['withdraw'], [2]);
    expect(t.last('attack_roll')?.hit).toBe(false);
    expect(t.last('feature_used')).toBeUndefined();
    t.strike(['withdraw'], [15, 5, 3, 3]);
    expect(t.last('feature_used')?.notes).toEqual(['1 dado(s) de Sneak Attack', 'Logo depois do ataque, você se move até metade do seu Deslocamento sem provocar Ataques de Oportunidade']);
  });

  it('one option per attack, two with Improved Cunning Strike, and all the dice can go', () => {
    const t = table('rogue');
    t.add('poisoners_kit');
    expect(reason(t.strike(['trip', 'withdraw'], [15]).outcome)).toBe('Sneak Attack: no máximo 1 opção(ões) por ataque');
    t.adjust([limit(2)]);
    t.strike(['trip', 'withdraw'], [15, 5, 3, 2]);
    expect(t.groups()[1]).toEqual(['Sneak Attack', '1d6']);
    expect(t.all('feature_used').map((e) => e.featureId)).toEqual(['trip', 'withdraw']);
    t.adjust([limit(3)]);
    t.strike(['trip', 'withdraw', 'poison'], [15, 5, 19, 19]);
    expect(t.groups()).toEqual([[undefined, '1d8']]);
    expect(t.all('feature_used')).toHaveLength(5);
  });

  it('each option starts from what the one before left: Trip and Poison both stay', () => {
    const t = table('rogue');
    t.add('poisoners_kit');
    t.adjust([limit(2)]);
    // Sneak Attack 1d6 = 3; DES 2 + 2 contra 15; CON 1 + 0 contra 15.
    t.strike(['trip', 'poison'], [15, 5, 3, 2, 1]);
    expect(t.conditions()).toEqual(['prone', 'poisoned']);
    expect(t.valid()).toBe(true);
  });

  it('Knock Out: Unconscious that the attack damage does not end, but other damage does', () => {
    const t = table('rogue');
    t.adjust([option('knock', 1, [{ kind: 'save', ability: 'con', dc: { ability: 'dex' }, conditions: ['unconscious'], endsOnDamage: true }])]);
    t.strike(['knock'], [15, 5, 3, 3, 1]);
    expect(t.conditions()).toEqual(['unconscious']);
    const proposalId = t.last('attack_roll')?.damage?.proposalId ?? '';
    expect(applied(t.session.handle(GM.playerId, { kind: 'damage.apply', data: { proposalId, amount: 1 } }))).toBe(true);
    expect(t.conditions()).toEqual(['unconscious']);
    t.session.handle(GM.playerId, { kind: 'hp.change', data: { target: { tokenId: t.tokenId('Goblin') }, change: { kind: 'damage', amount: 1 } } });
    expect(t.conditions()).toEqual([]);
  });

  it('Obscure: Blinded until the end of the target next turn, in combat', () => {
    const t = table('rogue');
    t.adjust([option('blind', 1, [{ kind: 'save', ability: 'dex', dc: { ability: 'dex' }, conditions: ['blinded'], until: 'target_turn_end' }])]);
    t.queue.push(20, 1);
    t.session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [t.tokenId('Lia'), t.tokenId('Goblin')] } });
    t.strike(['blind'], [15, 5, 3, 3, 1]);
    expect(t.goblin()?.conditions.active.map((c) => [c.condition, c.until?.at, c.until?.tokenId])).toEqual([['blinded', 'turn_end', t.tokenId('Goblin')]]);
    // Fora do combate, a duração fica com a mesa.
    t.session.handle(GM.playerId, { kind: 'combat.end', data: {} });
    t.strike(['blind'], [15, 5, 3, 3, 1], 'Outro');
    expect(t.last('feature_used')?.notes).toContain('Fora do combate: a duração por turno fica com a mesa');
  });
});

describe('HostSession: Quivering Palm (note 0085)', () => {
  const palm = compendium.subclasses.flatMap((s) => s.levels.flatMap((l) => l.grants.flatMap((g) => (g.kind === 'feature' && g.feature.id === 'quivering_palm' ? g.feature.effects : []))));

  it('marks the target of an unarmed hit for 4 Focus Points, one at a time, and ends with the CON save', () => {
    const t = table('monk');
    t.adjust(palm);
    const first = t.strike(undefined, [15, 5]).entry;
    expect(reason(t.use('quivering_palm_end'))).toBe('Quivering Palm: encerrar: ninguém está marcado');
    expect(applied(t.use('quivering_palm', { entryId: first?.id ?? '' }))).toBe(true);
    expect(t.character().resourcesSpent['focus_points']).toBe(4);
    expect(t.character().marks).toEqual({ quivering_palm: { tokenId: t.tokenId('Goblin'), targetName: 'Goblin' } });
    // Marcar outro substitui.
    const second = t.strike(undefined, [15, 5], 'Outro').entry;
    t.session.handle(GM.playerId, { kind: 'resource.restore', data: { characterId: t.id, resourceId: 'focus_points', amount: 4 } });
    expect(applied(t.use('quivering_palm', { entryId: second?.id ?? '' }))).toBe(true);
    expect(t.character().marks['quivering_palm']?.targetName).toBe('Outro');
    // 10d12 de energia, rolados antes, todos 6; CON: 1 + 0 contra CD 13.
    t.queue.push(6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 1);
    expect(reason(t.use('quivering_palm_end', { targetTokenId: t.tokenId('Goblin') }))).toBe('Quivering Palm: encerrar: o alvo é o marcado');
    expect(applied(t.use('quivering_palm_end'))).toBe(true);
    const save = t.last('save_roll');
    expect(save).toMatchObject({ ability: 'con', dc: 13, results: [{ targetName: 'Outro', success: false, damage: { total: 60 } }] });
    expect(t.character().marks).toEqual({});
    expect(t.valid()).toBe(true);
  });
});
