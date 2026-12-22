import { randomUUID } from 'node:crypto';
import { loadSrdCompendium, monsterProficiencyBonus, npcHitDice, hitDieHealing, abilityModifier } from 'rules-engine';
import { describe, expect, it, vi } from 'vitest';
import { IntentSchema, SessionStateSchema } from '../../shared/protocol';
import { HostSession } from './executor';

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const OWNER = { playerId: randomUUID(), displayName: 'Ana' };
const STRANGER = { playerId: randomUUID(), displayName: 'Outra pessoa' };

function setup(owned = true, requestedId = 'goblin_warrior') {
  const creature = compendium.creatures.find(c => c.id === requestedId);
  if (!creature) throw new Error('Missing Goblin Warrior');
  const creatureId = creature.id;
  const rng = { roll: vi.fn((sides: number) => sides) };
  const session = new HostSession({ id: randomUUID(), name: 'Mesa' }, GM, {
    rng, now: Date.now, newId: randomUUID,
    monsterExists: id => id === creature.id, monsterHpMax: id => id === creature.id ? creature.hp.average : undefined,
    creature: id => id === creature.id ? creature : undefined,
    assetExists: () => false, pruneSteps: steps => steps, itemProblems: () => [], characterSheet: () => undefined,
    item: () => undefined, spell: () => undefined,
  });
  session.connect(OWNER);
  session.connect(STRANGER);
  session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Mapa', width: 10, height: 10 } });
  const mapId = session.state.activeMapId ?? '';
  for (const [name, x] of [['A', 0], ['B', 100]] as const) {
    session.handle(GM.playerId, { kind: 'token.create', data: { name, mapId, position: { x, y: 0 }, size: 'small', monsterId: creature.id, ownerIds: owned ? [OWNER.playerId] : [] } });
  }
  const a = Object.values(session.state.tokens).find(t => t.name === 'A')?.id ?? '';
  const b = Object.values(session.state.tokens).find(t => t.name === 'B')?.id ?? '';
  function current() {
    const hp = session.state.tokens[a]?.hp;
    if (!hp) throw new Error('Missing token HP');
    return hp;
  }
  function reset(mode: 'roll' | 'average', playerId = OWNER.playerId, expectedHp = current()) {
    return session.handle(playerId, { kind: 'monster.hp_reset', data: { tokenId: a, monsterId: creatureId, mode, expectedHp } }).result;
  }
  return { session, a, b, creature, rng, current, reset };
}

describe('NPC vitality header Host contract', () => {
  it('derives proficiency for fractional and high CRs in the rules engine', () => {
    expect([0, .125, .5, 1, 4, 5, 20, 21, 30].map(monsterProficiencyBonus)).toEqual([2, 2, 2, 2, 2, 3, 6, 7, 9]);
  });
  it('rolls the published formula once for the selected full-health NPC', () => {
    const t = setup();
    const beforeB = t.session.state.tokens[t.b];
    expect(t.reset('roll').status).toBe('applied');
    const entry = t.session.state.chat.findLast(e => e.kind === 'roll');
    expect(entry).toMatchObject({ formula: t.creature.hp.formula, visibility: 'gm' });
    if (entry?.kind !== 'roll') throw new Error('Missing roll');
    expect(t.current()).toEqual({ max: entry.total, damage: 0, temp: 0 });
    expect(t.session.state.tokens[t.b]).toBe(beforeB);
    expect(t.creature.hp.average).toBe(beforeB?.hp?.max);
    expect(SessionStateSchema.safeParse(t.session.state).success).toBe(true);
    expect(t.rng.roll).toHaveBeenCalled();
  });
  it('preserves injured current HP and temporary HP, and average applies the published full value', () => {
    const t = setup();
    t.session.handle(GM.playerId, { kind: 'hp.change', data: { target: { tokenId: t.a }, change: { kind: 'damage', amount: 3 } } });
    t.session.handle(GM.playerId, { kind: 'hp.change', data: { target: { tokenId: t.a }, change: { kind: 'temp', amount: 2 } } });
    const old = t.current();
    expect(t.reset('roll').status).toBe('applied');
    const rolled = t.current();
    expect(rolled.max - rolled.damage).toBe(old.max - old.damage);
    expect(rolled.temp).toBe(2);
    const draws = t.rng.roll.mock.calls.length;
    expect(t.reset('average').status).toBe('applied');
    expect(t.current()).toEqual({ max: t.creature.hp.average, damage: 0, temp: 2 });
    expect(t.rng.roll.mock.calls).toHaveLength(draws);
  });
  it('rejects non-owners and stale confirmations before rolling', () => {
    const t = setup();
    const old = t.current();
    expect(t.reset('roll', STRANGER.playerId).status).toBe('rejected');
    t.session.handle(GM.playerId, { kind: 'hp.change', data: { target: { tokenId: t.a }, change: { kind: 'damage', amount: 1 } } });
    const before = t.session.state;
    expect(t.reset('roll', OWNER.playerId, old).status).toBe('rejected');
    expect(t.session.state).toBe(before);
    expect(t.rng.roll).not.toHaveBeenCalled();
    expect(IntentSchema.safeParse({ kind: 'monster.hp_reset', data: {
      tokenId: t.a, monsterId: t.creature.id, mode: 'roll', expectedHp: t.current(), formula: '100d100',
    } }).success).toBe(false);
  });
});

describe('NPC temporary maximum HP', () => {
  it('retains the base, adjustment and temporary HP across damage, healing, manual max and resets', () => {
    const t = setup();
    const base = t.current().max;
    const adjust = (value: number, expected: number, expectedBase: number, who = OWNER.playerId) => t.session.handle(who, {
      kind: 'monster.hp_temp_max', data: { tokenId: t.a, value, expected, expectedBase },
    }).result;
    expect(adjust(5, 0, base, STRANGER.playerId).status).toBe('rejected');
    expect(adjust(5, 0, base).status).toBe('applied');
    expect(t.current()).toEqual({ max: base + 5, tempMax: 5, damage: 0, temp: 0 });
    expect(t.session.viewFor(OWNER.playerId).tokens[t.a]?.hp?.tempMax).toBe(5);
    expect(t.session.viewFor(STRANGER.playerId).tokens[t.a]?.hp).toBeFalsy();
    const change = (kind: 'damage' | 'healing' | 'temp' | 'max', amount: number) =>
      t.session.handle(GM.playerId, { kind: 'hp.change', data: { target: { tokenId: t.a }, change: { kind, amount } } }).result;
    expect(change('temp', 2).status).toBe('applied');
    expect(change('damage', 5).status).toBe('applied');
    expect(change('healing', 1).status).toBe('applied');
    expect(t.current()).toEqual({ max: base + 5, tempMax: 5, damage: 2, temp: 0 });
    expect(adjust(-2, 0, base).status).toBe('rejected');
    expect(adjust(-base, 5, base).status).toBe('rejected');
    expect(change('max', 20).status).toBe('applied');
    expect(t.current()).toEqual({ max: 25, tempMax: 5, damage: 2, temp: 0 });
    expect(adjust(-2, 5, 20).status).toBe('applied');
    expect(t.current()).toEqual({ max: 18, tempMax: -2, damage: 2, temp: 0 });
    expect(t.reset('average').status).toBe('applied');
    expect(t.current()).toEqual({ max: base - 2, tempMax: -2, damage: 0, temp: 0 });
    expect(adjust(0, -2, base).status).toBe('applied');
    expect(t.current()).toEqual({ max: base, damage: 0, temp: 0 });
    expect(t.session.state.tokens[t.b]?.hp).toEqual({ max: base, damage: 0, temp: 0 });
    expect(SessionStateSchema.safeParse(t.session.state).success).toBe(true);
  });
  it('does not revive a zero-HP NPC when the temporary maximum increases', () => {
    const t = setup();
    const base = t.current().max;
    t.session.handle(GM.playerId, { kind: 'hp.change', data: { target: { tokenId: t.a }, change: { kind: 'damage', amount: base } } });
    expect(t.session.handle(GM.playerId, { kind: 'monster.hp_temp_max', data: { tokenId: t.a, value: 4, expected: 0, expectedBase: base } }).result.status).toBe('applied');
    expect(t.current()).toEqual({ max: base + 4, tempMax: 4, damage: base + 4, temp: 0 });
    expect(t.session.state.tokens[t.a]?.dead).toBe(true);
  });
});

describe('NPC Hit Dice', () => {
  it('spends only the published reserve and restores it on a long rest', () => {
    const t = setup();
    const pool = npcHitDice(t.creature.hp.formula);
    if (!pool) throw new Error('Missing published dice');
    const base = t.current().max;
    const beforeOther = t.session.state.tokens[t.b];
    // Preserve the separate maximum/temporary HP state during short-rest healing.
    expect(t.session.handle(GM.playerId, { kind: 'monster.hp_temp_max', data: { tokenId: t.a, value: 3, expected: 0, expectedBase: base } }).result.status).toBe('applied');
    const damage = base + 1;
    expect(t.session.handle(GM.playerId, { kind: 'hp.change', data: { target: { tokenId: t.a }, change: { kind: 'damage', amount: damage } } }).result.status).toBe('applied');
    expect(t.session.handle(GM.playerId, { kind: 'hp.change', data: { target: { tokenId: t.a }, change: { kind: 'temp', amount: 2 } } }).result.status).toBe('applied');
    const spend = (count: number, expectedSpent: number, who = GM.playerId) => t.session.handle(who, {
      kind: 'monster.rest', data: { tokenId: t.a, kind: 'short', hitDice: { count, die: pool.die, expectedCount: pool.count, expectedSpent } },
    }).result;
    expect(spend(1, 0, OWNER.playerId).status).toBe('rejected');
    expect(spend(pool.count + 1, 0).status).toBe('rejected');
    expect(t.rng.roll).not.toHaveBeenCalled();
    expect(spend(1, 0).status).toBe('applied');
    const healed = Math.min(damage, hitDieHealing(pool.die, abilityModifier(t.creature.abilities.con)));
    expect(t.current()).toEqual({ max: base + 3, damage: damage - healed, temp: 2, tempMax: 3 });
    expect(t.session.state.tokens[t.a]?.npcHitDiceSpent).toBe(1);
    expect(t.session.state.tokens[t.b]).toBe(beforeOther);
    const chat = t.session.state.chat.findLast(entry => entry.kind === 'npc_hit_die');
    expect(chat).toMatchObject({ tokenId: t.a, die: pool.die, roll: pool.die, healed, diceTerms: [{ sides: pool.die, results: [{ face: pool.die, status: 'kept' }] }] });
    expect(t.session.viewFor(OWNER.playerId).chat.some(entry => entry.kind === 'npc_hit_die')).toBe(true);
    expect(t.session.viewFor(STRANGER.playerId).chat.some(entry => entry.kind === 'npc_hit_die')).toBe(false);
    expect(t.session.viewFor(STRANGER.playerId).tokens[t.a]?.npcHitDiceSpent).toBeUndefined();
    expect(spend(1, 0).status).toBe('rejected');
    if (pool.count > 1) expect(spend(pool.count - 1, 1).status).toBe('applied');
    expect(t.session.state.tokens[t.a]?.npcHitDiceSpent).toBe(pool.count);
    expect(spend(1, pool.count).status).toBe('rejected');
    expect(t.session.handle(GM.playerId, { kind: 'monster.rest', data: { tokenId: t.a, kind: 'long' } }).result.status).toBe('applied');
    expect(t.session.state.tokens[t.a]?.npcHitDiceSpent).toBe(0);
    expect(t.current()).toEqual({ max: base + 3, damage: 0, temp: 0, tempMax: 3 });
    expect(SessionStateSchema.safeParse(t.session.state).success).toBe(true);
  });
});

describe('NPC Hit Dice and restricted healing', () => {
  it('honors healing restrictions from the actual creature block', () => {
    const t = setup(true, 'swarm_of_bats');
    const pool = npcHitDice(t.creature.hp.formula);
    if (!pool) throw new Error('Missing published swarm dice');
    expect(t.session.handle(GM.playerId, { kind: 'hp.change', data: { target: { tokenId: t.a }, change: { kind: 'damage', amount: 2 } } }).result.status).toBe('applied');
    expect(t.session.handle(GM.playerId, { kind: 'monster.rest', data: { tokenId: t.a, kind: 'short', hitDice: { count: 1, die: pool.die, expectedCount: pool.count, expectedSpent: 0 } } }).result.status).toBe('applied');
    expect(t.current().damage).toBe(2);
    expect(t.session.state.tokens[t.a]?.npcHitDiceSpent).toBe(1);
    expect(t.session.state.chat.findLast(entry => entry.kind === 'npc_hit_die')).toMatchObject({ healed: 0, blocked: 'Swarm' });
  });
});

describe('Important NPC death saves', () => {
  function configure(t: ReturnType<typeof setup>, who = GM.playerId) {
    return t.session.handle(who, { kind: 'monster.death_saves', data: { tokenId: t.a, enabled: true } }).result;
  }
  function hp(t: ReturnType<typeof setup>, amount: number, kind: 'damage' | 'healing' = 'damage', id = t.a) {
    return t.session.handle(GM.playerId, { kind: 'hp.change', data: { target: { tokenId: id }, change: { kind, amount } } }).result;
  }
  function deathRoll(t: ReturnType<typeof setup>, natural: number, who = GM.playerId) {
    t.rng.roll.mockReturnValueOnce(natural);
    return t.session.handle(who, { kind: 'monster.death_roll', data: { tokenId: t.a } }).result;
  }
  it('opts only one NPC in, GM only, and preserves ordinary monster death', () => {
    const t = setup();
    expect(configure(t, OWNER.playerId).status).toBe('rejected');
    expect(configure(t).status).toBe('applied');
    expect(hp(t, t.current().max).status).toBe('applied');
    const dying = t.session.state.tokens[t.a];
    expect(dying).toMatchObject({ dead: false, npcDeathSaves: { successes: 0, failures: 0, stable: false, dead: false } });
    expect(dying?.conditions.active).toContainEqual({ condition: 'unconscious' });
    expect(t.session.viewFor(OWNER.playerId).tokens[t.a]?.npcDeathSaves).toBeDefined();
    expect(t.session.viewFor(STRANGER.playerId).tokens[t.a]?.npcDeathSaves).toBeUndefined();
    expect(hp(t, t.creature.hp.average, 'damage', t.b).status).toBe('applied');
    expect(t.session.state.tokens[t.b]).toMatchObject({ dead: true });
    expect(t.session.state.tokens[t.b]?.npcDeathSaves).toBeUndefined();
    expect(SessionStateSchema.safeParse(t.session.state).success).toBe(true);
  });
  it('stabilizes after 3 successes, resumes on damage, and clears after healing', () => {
    const t = setup();
    configure(t);
    hp(t, t.current().max);
    for (let i = 0; i < 3; i++) expect(deathRoll(t, 15).status).toBe('applied');
    expect(t.session.state.tokens[t.a]?.npcDeathSaves).toEqual({ successes: 0, failures: 0, stable: true, dead: false });
    expect(deathRoll(t, 20).status).toBe('rejected');
    hp(t, 1);
    expect(t.session.state.tokens[t.a]?.npcDeathSaves).toEqual({ successes: 0, failures: 1, stable: false, dead: false });
    hp(t, 1, 'healing');
    expect(t.session.state.tokens[t.a]?.npcDeathSaves).toEqual({ successes: 0, failures: 0, stable: false, dead: false });
    expect(t.session.state.tokens[t.a]?.conditions.active).toEqual([]);
  });
  it('natural 1 counts twice, 20 restores 1 HP, and 3 failures kill', () => {
    const t = setup();
    configure(t);
    hp(t, t.current().max);
    expect(deathRoll(t, 1).status).toBe('applied');
    expect(t.session.state.tokens[t.a]?.npcDeathSaves?.failures).toBe(2);
    expect(deathRoll(t, 20).status).toBe('applied');
    expect(t.current().max - t.current().damage).toBe(1);
    hp(t, 1);
    deathRoll(t, 1);
    deathRoll(t, 2);
    expect(t.session.state.tokens[t.a]).toMatchObject({ dead: true, npcDeathSaves: { failures: 3, dead: true } });
    expect(hp(t, 1, 'healing').status).toBe('rejected');
    expect(t.session.handle(GM.playerId, { kind: 'token.dead', data: { tokenId: t.a, dead: false } }).result.status).toBe('applied');
    expect(hp(t, 1, 'healing').status).toBe('applied');
    expect(t.session.state.tokens[t.a]?.npcDeathSaves?.dead).toBe(false);
  });
  it('applies exhaustion to death saves and records the Host d20 privately', () => {
    const t = setup();
    configure(t);
    t.session.handle(GM.playerId, { kind: 'exhaustion.set', data: { target: { tokenId: t.a }, level: 2 } });
    hp(t, t.current().max);
    expect(deathRoll(t, 12).status).toBe('applied');
    expect(t.session.state.tokens[t.a]?.npcDeathSaves?.failures).toBe(1);
    expect(t.session.state.chat.at(-1)).toMatchObject({ kind: 'npc_d20_roll', target: { kind: 'death_save' }, total: 8, visibility: 'gm' });
  });
  it('massive damage kills immediately and a stranger cannot roll', () => {
    const t = setup();
    configure(t);
    hp(t, t.current().max);
    expect(deathRoll(t, 20, STRANGER.playerId).status).toBe('rejected');
    expect(hp(t, t.current().max).status).toBe('applied');
    expect(t.session.state.tokens[t.a]?.dead).toBe(true);
  });
  it('counts two failures from an actual critical damage proposal', () => {
    const t = setup();
    configure(t);
    hp(t, t.current().max);
    const action = t.creature.actions.find(a => a.kind === 'attack');
    if (!action) throw new Error('Missing attack');
    t.rng.roll.mockImplementation(sides => sides);
    expect(t.session.handle(GM.playerId, { kind: 'attack.make', data: { attacker: { tokenId: t.b, actionId: action.id }, targetTokenId: t.a, visibility: 'public' } }).result.status).toBe('applied');
    const proposalId = Object.keys(t.session.state.proposals)[0];
    if (!proposalId) throw new Error('Missing proposal');
    expect(t.session.handle(GM.playerId, { kind: 'damage.apply', data: { proposalId, amount: 1 } }).result.status).toBe('applied');
    expect(t.session.state.tokens[t.a]?.npcDeathSaves).toMatchObject({ failures: 2, dead: false });
  });
  it('does not auto-defeat an unowned important monster at zero until death', () => {
    const t = setup(false);
    configure(t);
    t.rng.roll.mockImplementation(sides => sides === 20 ? 12 : sides);
    expect(t.session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [t.a, t.b] } }).result.status).toBe('applied');
    expect(t.session.handle(GM.playerId, { kind: 'combat.options', data: { autoDefeat: true, autoBegin: false, autoEnd: false } }).result.status).toBe('applied');
    hp(t, t.current().max);
    expect(t.session.state.combat?.combatants.find(c => c.tokenId === t.a)?.defeated).not.toBe(true);
    hp(t, t.current().max);
    expect(t.session.state.combat?.combatants.find(c => c.tokenId === t.a)?.defeated).toBe(true);
  });
  it('auto-begin updates defeat if the first death save kills the NPC', () => {
    const t = setup(false);
    configure(t);
    hp(t, t.current().max);
    expect(deathRoll(t, 1).status).toBe('applied');
    expect(t.session.handle(GM.playerId, { kind: 'combat.prepare', data: { tokenIds: [t.a, t.b] } }).result.status).toBe('applied');
    expect(t.session.handle(GM.playerId, { kind: 'combat.options', data: { autoDefeat: true, autoBegin: true, autoEnd: false } }).result.status).toBe('applied');
    t.session.handle(GM.playerId, { kind: 'combat.set_initiative', data: { tokenId: t.a, initiative: 19 } });
    t.rng.roll.mockReturnValueOnce(1);
    expect(t.session.handle(GM.playerId, { kind: 'combat.set_initiative', data: { tokenId: t.b, initiative: 5 } }).result.status).toBe('applied');
    expect(t.session.state.combat?.preparing).toBe(false);
    expect(t.session.state.tokens[t.a]?.dead).toBe(true);
    expect(t.session.state.combat?.combatants.find(c => c.tokenId === t.a)?.defeated).toBe(true);
  });
  it('rolls automatically in combat, not a second time through the sheet', () => {
    const t = setup();
    configure(t);
    hp(t, t.current().max);
    t.rng.roll.mockImplementation(sides => sides === 20 ? 12 : sides);
    expect(t.session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [t.a] } }).result.status).toBe('applied');
    expect(t.session.state.tokens[t.a]?.npcDeathSaves?.successes).toBe(1);
    expect(deathRoll(t, 15).status).toBe('rejected');
    expect(t.session.handle(GM.playerId, { kind: 'combat.next', data: {} }).result.status).toBe('applied');
    expect(t.session.state.tokens[t.a]?.npcDeathSaves?.successes).toBe(2);
  });
});

describe('Optional NPC loyalty', () => {
  function important(t: ReturnType<typeof setup>, enabled = true) {
    return t.session.handle(GM.playerId, { kind: 'monster.death_saves', data: { tokenId: t.a, enabled } }).result;
  }
  function loyalty(t: ReturnType<typeof setup>, value: number | null, expected: number | null, player = GM.playerId, tokenId = t.a) {
    return t.session.handle(player, { kind: 'monster.loyalty', data: { tokenId, expected, value } });
  }
  it('requires an important NPC and GM authority, and preserves independent instances', () => {
    const t = setup();
    expect(loyalty(t, 10, null).result.status).toBe('rejected');
    expect(important(t).status).toBe('applied');
    expect(loyalty(t, 10, null, OWNER.playerId).result.status).toBe('rejected');
    expect(loyalty(t, 10, null, STRANGER.playerId).result.status).toBe('rejected');
    expect(loyalty(t, 10, null).result.status).toBe('applied');
    expect(t.session.state.tokens[t.a]?.npcLoyalty).toBe(10);
    expect(t.session.state.tokens[t.b]?.npcLoyalty).toBeUndefined();
    expect(loyalty(t, 20, null).result.status).toBe('rejected');
    expect(t.session.state.tokens[t.a]?.npcLoyalty).toBe(10);
  });
  it('allows both ends of the 0–20 range and explicit removal', () => {
    const t = setup();
    important(t);
    expect(loyalty(t, 0, null).result.status).toBe('applied');
    expect(t.session.state.tokens[t.a]?.npcLoyalty).toBe(0);
    for (const value of [-1, 21, 1.5]) {
      expect(IntentSchema.safeParse({ kind: 'monster.loyalty', data: { tokenId: t.a, expected: 0, value } }).success).toBe(false);
    }
    expect(loyalty(t, 20, 0).result.status).toBe('applied');
    expect(loyalty(t, null, 20).result.status).toBe('applied');
    expect(t.session.state.tokens[t.a]?.npcLoyalty).toBeUndefined();
    expect(SessionStateSchema.safeParse(t.session.state).success).toBe(true);
  });
  it('keeps snapshots and partial or whole-token patches private even from the owner', () => {
    const t = setup();
    important(t);
    const outcome = loyalty(t, 12, null);
    expect(outcome.result.status).toBe('applied');
    if (!outcome.change) throw new Error('Missing loyalty patch');
    const change = outcome.change;
    expect(t.session.viewFor(GM.playerId).tokens[t.a]?.npcLoyalty).toBe(12);
    expect(t.session.patchFor(change, GM.playerId).ops).toContainEqual({ op: 'add', path: '/tokens/' + t.a + '/npcLoyalty', value: 12 });
    for (const player of [OWNER, STRANGER]) {
      expect(t.session.viewFor(player.playerId).tokens[t.a]?.npcLoyalty).toBeUndefined();
      expect(t.session.patchFor(change, player.playerId).ops.some(op => op.path.includes('npcLoyalty'))).toBe(false);
      const whole = t.session.patchFor({ ...change, ops: [{ op: 'replace', path: '/tokens/' + t.a, value: t.session.state.tokens[t.a] }] }, player.playerId);
      expect(JSON.stringify(whole)).not.toContain('npcLoyalty');
      const collection = t.session.patchFor({ ...change, ops: [{ op: 'replace', path: '/tokens', value: t.session.state.tokens }] }, player.playerId);
      expect(collection.ops).toContainEqual(expect.objectContaining({ op: 'replace', path: '/tokens' }));
      expect(JSON.stringify(collection)).not.toContain('npcLoyalty');
    }
  });
  it('retains a hidden score when importance is switched off and reuses it on reactivation', () => {
    const t = setup();
    important(t);
    loyalty(t, 5, null);
    expect(important(t, false).status).toBe('applied');
    expect(t.session.state.tokens[t.a]?.npcLoyalty).toBe(5);
    expect(loyalty(t, 6, 5).result.status).toBe('rejected');
    expect(important(t, true).status).toBe('applied');
    expect(loyalty(t, 6, 5).result.status).toBe('applied');
    expect(t.session.state.tokens[t.a]?.npcLoyalty).toBe(6);
  });
});
