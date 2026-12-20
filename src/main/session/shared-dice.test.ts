import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { applyPatch, ChatEntrySchema, IntentSchema, SessionStateSchema, MAX_SHARED_DICE_PER_PLAYER, type SharedDie } from '../../shared/protocol';
import { HostSession } from './executor';
import type { SessionDeps } from './context';

function table(resolveFace: (sides: number) => number = sides => sides - 1) {
  const gm = { playerId: randomUUID(), displayName: 'Mestre' };
  const owner = { playerId: randomUUID(), displayName: 'Ana' };
  const other = { playerId: randomUUID(), displayName: 'Bruno' };
  let rolls = 0;
  const deps: SessionDeps = {
    rng: { roll: (sides) => { rolls++; return resolveFace(sides); } },
    now: () => 1, newId: randomUUID, monsterExists: () => false, assetExists: () => false,
    pruneSteps: (steps) => steps, itemProblems: () => [], characterSheet: () => undefined,
    monsterHpMax: () => undefined, creature: () => undefined, item: () => undefined, spell: () => undefined,
  };
  const session = new HostSession({ id: randomUUID(), name: 'Dados' }, gm, deps);
  session.connect(owner);
  session.connect(other);
  return { session, gm, owner, other, rolls: () => rolls, reopen: () => new HostSession(session.state.campaign, gm, deps, session.state) };
}

function firstDie(session: HostSession): SharedDie {
  const die = session.state.sharedDice?.[0];
  if (!die) throw new Error('Expected a shared die');
  return die;
}

describe('interactive presentation preferences', () => {
  it('honors the GM policy, each roller preference, and the privacy boundary', () => {
    const { session, gm, owner, other, rolls, reopen } = table();
    const policy = (value: 'opt_in' | 'opt_out' | 'disabled', playerId = gm.playerId) =>
      session.handle(playerId, { kind: 'dice.interactive_policy', data: { policy: value } });
    const chat = (playerId: string, interactive: 'table' | 'always' | 'never' | 'requested', visibility: 'public' | 'gm' = 'public', formula = '1d6') =>
      session.handle(playerId, { kind: 'dice.roll', data: { formula, interactive, visibility } });
    expect(policy('opt_out', other.playerId).result).toMatchObject({ code: 'not_allowed' });
    expect(chat(owner.playerId, 'table').result.status).toBe('applied');
    expect(session.state.pendingTrayRolls).toBeUndefined();
    expect(chat(owner.playerId, 'always').result.status).toBe('applied');
    expect(session.state.pendingTrayRolls?.map(p => p.authorId)).toEqual([owner.playerId]);
    expect(chat(owner.playerId, 'always').result.status).toBe('applied');
    expect(session.state.pendingTrayRolls).toHaveLength(1);
    expect(rolls()).toBe(3);

    expect(policy('opt_out').result.status).toBe('applied');
    expect(reopen().state.interactiveDicePolicy).toBe('opt_out');
    expect(chat(other.playerId, 'never').result.status).toBe('applied');
    expect(chat(other.playerId, 'requested').result.status).toBe('applied');
    expect(chat(other.playerId, 'table', 'gm').result.status).toBe('applied');
    expect(session.viewFor(owner.playerId).chat.at(-1)).not.toMatchObject({ kind: 'roll', visibility: 'gm' });
    expect(chat(other.playerId, 'table', 'public', '9d6').result.status).toBe('applied');
    expect(session.state.pendingTrayRolls).toHaveLength(1);
    expect(chat(other.playerId, 'table').result.status).toBe('applied');
    expect(session.state.pendingTrayRolls?.map(p => p.authorId)).toEqual([owner.playerId, other.playerId]);
    expect(session.viewFor(gm.playerId).pendingTrayRolls?.[1]).not.toHaveProperty('result');

    expect(policy('disabled').result.status).toBe('applied');
    expect(chat(gm.playerId, 'always').result.status).toBe('applied');
    expect(session.handle(gm.playerId, { kind: 'dice.tray_roll_start', data: { formula: '1d6', interactive: 'always', autoSpawn: true } }).result.status).toBe('applied');
    expect(session.state.pendingTrayRolls).toHaveLength(2);
    expect(session.state.sharedDice).toBeUndefined();
    expect(rolls()).toBe(18);
  });
});

describe('public tray presentation', () => {
  it('resolves once, hides pending faces even from the GM client, and settles on disconnect', () => {
    const { session, gm, owner, other, rolls, reopen } = table();
    const start = session.handle(owner.playerId, { kind: 'dice.tray_roll_start', data: { formula: '2d6+2', label: 'Ensaio' } });
    if (!start.change) throw new Error('Expected pending roll');
    const item = session.state.pendingTrayRolls?.[0];
    if (!item) throw new Error('Expected pending slots');
    const fixed = item.result;
    expect(fixed).toMatchObject({ total: 12, rolls: [{ value: 5 }, { value: 5 }] });
    expect(rolls()).toBe(2);
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
    for (const player of [gm, owner, other]) {
      expect(session.viewFor(player.playerId).pendingTrayRolls?.[0]).not.toHaveProperty('result');
      const patch = session.patchFor(start.change, player.playerId);
      expect(JSON.stringify(patch.ops)).not.toContain('"result"');
    }
    const slot = { kind: 'dice.tray_roll_throw', data: { id: item.id, slot: 0 } } as const;
    expect(session.handle(other.playerId, slot).result).toMatchObject({ code: 'not_allowed' });
    expect(session.handle(owner.playerId, slot).result.status).toBe('applied');
    expect(session.handle(owner.playerId, slot).result.status).toBe('rejected');
    expect(session.state.chat.map(row => row.kind)).toEqual(['tray_throw']);
    const recovered = reopen();
    recovered.settleExpiredTrayRolls();
    expect(recovered.state.chat.at(-1)).toMatchObject({ id: fixed?.id, total: 12, trayPresented: true });
    expect(session.disconnect(owner.playerId)).toBeDefined();
    expect(session.state.chat.at(-1)).toMatchObject({ id: fixed?.id, total: 12, trayPresented: true });
    expect(session.state.pendingTrayRolls).toEqual([]);
    session.connect(owner);
    expect(session.handle(owner.playerId, slot).result.status).toBe('rejected');
    expect(session.state.chat.filter(row => row.kind === 'roll')).toHaveLength(1);
    expect(rolls()).toBe(2);
  });

  it('matches a parked group by size and preserves pre-rolled faces without touching invalid selections', () => {
    let pick = 0;
    const { session, gm, owner, other, rolls } = table(() => ++pick + 1);
    for (const sides of [8, 6, 12] as const) session.handle(owner.playerId, { kind: 'dice.place', data: { sides } });
    session.handle(other.playerId, { kind: 'dice.place', data: { sides: 6 } });
    const [d8, d6, wrong, foreign] = session.state.sharedDice ?? [];
    if (!d8 || !d6 || !wrong || !foreign) throw new Error('Expected parked dice');
    const ref = (die: SharedDie) => ({ id: die.id, expectedRevision: die.revision });
    const start = session.handle(owner.playerId, { kind: 'dice.tray_roll_start', data: { formula: '1d6+1d8+1d6' } });
    expect(start.result.status).toBe('applied');
    const id = session.state.pendingTrayRolls?.[0]?.id ?? '';
    const launch = { anchorId: d8.id, flick: { position: { x: .3, y: .4 }, direction: { x: .9, y: .3 } } };
    const send = (dice: { id: string; expectedRevision: number }[], playerId = owner.playerId) =>
      session.handle(playerId, { kind: 'dice.tray_roll_parked', data: { id, dice, launch } });
    expect(send([ref(d8), ref(wrong)]).result.status).toBe('rejected');
    expect(send([ref(d8), ref(foreign)]).result).toMatchObject({ code: 'not_allowed' });
    expect(send([ref(d8)], other.playerId).result).toMatchObject({ code: 'not_allowed' });
    expect(send([{ ...ref(d8), expectedRevision: 9 }, ref(d6)]).result.status).toBe('rejected');
    session.handle(gm.playerId, { kind: 'dice.tray_access', data: { access: 'gm' } });
    expect(send([ref(d8), ref(d6)]).result).toMatchObject({ code: 'not_allowed' });
    session.handle(gm.playerId, { kind: 'dice.tray_access', data: { access: 'everyone' } });
    expect(session.state.sharedDice).toEqual([d8, d6, wrong, foreign]);
    expect(session.state.chat).toEqual([]);
    expect(send([ref(d8), ref(d6)]).result.status).toBe('applied');
    expect(session.state.pendingTrayRolls?.[0]?.slots.map(slot => slot.thrown)).toEqual([true, true, false]);
    expect(session.state.chat.at(-1)).toMatchObject({ kind: 'tray_throw', rolls: [{ sides: 8, value: 3 }, { sides: 6, value: 2 }],
      sharedGroup: [{ id: d8.id }, { id: d6.id }],
    });
    expect(session.state.sharedDice).toMatchObject([{ face: 3, revision: 2 }, { face: 2, revision: 2 }, wrong, foreign]);
    expect(send([ref(d8), ref(d6)]).result.status).toBe('rejected');
    const parkedD6 = session.state.sharedDice?.find(die => die.id === d6.id);
    if (!parkedD6) throw new Error('Expected parked d6');
    expect(session.handle(owner.playerId, { kind: 'dice.tray_roll_parked', data: { id, dice: [ref(parkedD6)] } }).result.status).toBe('applied');
    expect(session.state.chat.at(-1)).toMatchObject({ kind: 'roll', id, total: 9, trayPresented: true,
      rolls: [{ value: 2 }, { value: 3 }, { value: 4 }],
    });
    expect(session.state.pendingTrayRolls).toEqual([]);
    expect(rolls()).toBe(3);
  });

  it('adds only missing owned parked dice without resolving or disclosing the pending roll', () => {
    const { session, gm, owner, other, rolls } = table();
    session.handle(owner.playerId, { kind: 'dice.place', data: { sides: 6 } });
    session.handle(other.playerId, { kind: 'dice.place', data: { sides: 8 } });
    session.handle(gm.playerId, { kind: 'dice.tray_finish', data: { finish: 'jade' } });
    session.handle(gm.playerId, { kind: 'dice.tray_effect', data: { effect: 'max_sparkles' } });
    expect(session.handle(owner.playerId, { kind: 'dice.tray_roll_start', data: { formula: '2d6+1d8+1d3' } }).result.status).toBe('applied');
    const pending = session.state.pendingTrayRolls?.[0];
    if (!pending) throw new Error('Expected pending roll');
    const spawn = { kind: 'dice.tray_roll_spawn', data: { id: pending.id } } as const;
    expect(session.handle(other.playerId, spawn).result).toMatchObject({ code: 'not_allowed' });
    session.handle(gm.playerId, { kind: 'dice.tray_access', data: { access: 'gm' } });
    expect(session.handle(owner.playerId, spawn).result).toMatchObject({ code: 'not_allowed' });
    session.handle(gm.playerId, { kind: 'dice.tray_access', data: { access: 'everyone' } });
    // A slot already thrown on the card no longer needs a parked die.
    session.handle(owner.playerId, { kind: 'dice.tray_roll_throw', data: { id: pending.id, slot: 0 } });
    expect(session.handle(owner.playerId, spawn).result.status).toBe('applied');
    const tray = session.state.sharedDice ?? [];
    expect(tray.map(die => [die.ownerId, die.sides, die.face])).toEqual([
      [owner.playerId, 6, null], [other.playerId, 8, null], [owner.playerId, 8, null],
    ]);
    expect(tray[2]).toMatchObject({ finish: 'jade', effect: 'max_sparkles', revision: 1 });
    expect(new Set(tray.map(die => JSON.stringify(die.position))).size).toBe(3);
    expect(session.handle(owner.playerId, spawn).result.status).toBe('applied');
    expect(session.state.sharedDice).toEqual(tray);
    expect(session.state.chat.map(row => row.kind)).toEqual(['tray_throw']);
    expect(session.viewFor(other.playerId).pendingTrayRolls?.[0]).not.toHaveProperty('result');
    expect(rolls()).toBe(4);
  });

  it('automatically places only eligible gaps when requested and otherwise leaves the roll usable', () => {
    const { session, gm, owner, rolls } = table();
    session.handle(owner.playerId, { kind: 'dice.place', data: { sides: 6 } });
    expect(session.handle(owner.playerId, { kind: 'dice.tray_roll_start', data: { formula: '2d6+1d8', autoSpawn: true } }).result.status).toBe('applied');
    const state = session.viewFor(owner.playerId);
    expect(state.sharedDice?.map(die => [die.sides, die.face])).toEqual([[6, null], [6, null], [8, null]]);
    expect(state.pendingTrayRolls?.[0]).not.toHaveProperty('result');
    expect(state.pendingTrayRolls?.[0]).not.toHaveProperty('autoSpawn');
    expect(state.chat).toEqual([]);
    expect(rolls()).toBe(3);
    const id = state.pendingTrayRolls?.[0]?.id ?? '';
    session.handle(owner.playerId, { kind: 'dice.tray_roll_finish', data: { id } });
    session.handle(gm.playerId, { kind: 'dice.tray_access', data: { access: 'gm' } });
    expect(session.handle(owner.playerId, { kind: 'dice.tray_roll_start', data: { formula: '1d12', autoSpawn: true } }).result.status).toBe('applied');
    expect(session.state.sharedDice).toEqual(state.sharedDice);
    const blockedId = session.state.pendingTrayRolls?.[0]?.id ?? '';
    expect(session.handle(owner.playerId, { kind: 'dice.tray_roll_throw', data: { id: blockedId, slot: 0 } }).result.status).toBe('applied');
    expect(rolls()).toBe(4);
  });

  it('leaves the tray untouched if there is not room for every missing die', () => {
    const { session, owner, rolls } = table();
    for (let i = 0; i < 7; i++) session.handle(owner.playerId, { kind: 'dice.place', data: { sides: 4 } });
    session.handle(owner.playerId, { kind: 'dice.tray_roll_start', data: { formula: '2d6' } });
    const before = session.state.sharedDice;
    const id = session.state.pendingTrayRolls?.[0]?.id ?? '';
    const attempt = session.handle(owner.playerId, { kind: 'dice.tray_roll_spawn', data: { id } });
    expect(attempt.result.status).toBe('rejected');
    expect(session.state.sharedDice).toEqual(before);
    expect(session.state.pendingTrayRolls?.[0]?.slots.map(slot => slot.thrown)).toEqual([false, false]);
    expect(rolls()).toBe(2);
    session.handle(owner.playerId, { kind: 'dice.tray_roll_finish', data: { id } });
    expect(session.handle(owner.playerId, { kind: 'dice.tray_roll_start', data: { formula: '2d6', autoSpawn: true } }).result.status).toBe('applied');
    expect(session.state.sharedDice).toEqual(before);
    expect(session.state.pendingTrayRolls?.[0]?.slots.map(slot => slot.thrown)).toEqual([false, false]);
  });

  it('throws all unplayed slots in formula order when dragging the last die', () => {
    const { session, owner, rolls } = table();
    session.handle(owner.playerId, { kind: 'dice.tray_roll_start', data: { formula: '1d6+1d8+1d20' } });
    const id = session.state.pendingTrayRolls?.[0]?.id ?? '';
    session.handle(owner.playerId, { kind: 'dice.tray_roll_throw', data: { id, slot: 1 } });
    const flick = { position: { x: 0.4, y: 0.5 }, direction: { x: 1, y: 0 } };
    const drag = IntentSchema.parse({ kind: 'dice.tray_roll_throw', data: { id, slot: 2, allRemaining: true, flick } });
    expect(session.handle(owner.playerId, drag).result.status).toBe('applied');
    expect(session.state.chat.map(entry => entry.kind)).toEqual(['tray_throw', 'tray_throw', 'roll']);
    expect(session.state.chat[1]).toMatchObject({ flick, rolls: [{ sides: 6, value: 5 }, { sides: 20, value: 19 }] });
    expect(session.state.chat[2]).toMatchObject({ id, total: 31, revealWith: session.state.chat[1]?.id });
    expect(rolls()).toBe(3);
  });

  it('plays each slot once and links the final result to the last animation', () => {
    const { session, owner, rolls } = table();
    expect(session.handle(owner.playerId, { kind: 'dice.tray_roll_start', data: { formula: '9d6' } }).result.status).toBe('rejected');
    expect(rolls()).toBe(0);
    session.handle(owner.playerId, { kind: 'dice.tray_roll_start', data: { formula: '1d6+1d8' } });
    const id = session.state.pendingTrayRolls?.[0]?.id ?? '';
    expect(session.handle(owner.playerId, { kind: 'dice.tray_roll_throw', data: { id, slot: 1 } }).result.status).toBe('applied');
    expect(session.handle(owner.playerId, { kind: 'dice.tray_roll_throw', data: { id, slot: 0 } }).result.status).toBe('applied');
    expect(session.state.chat.map(row => row.kind)).toEqual(['tray_throw', 'tray_throw', 'roll']);
    expect(session.state.chat.at(-1)).toMatchObject({ id, total: 12, revealWith: session.state.chat[1]?.id });
    expect(rolls()).toBe(2);
  });
});

describe('shared dice', () => {
  it('shares only the connected author’s selected finish and restores dice state on reopen', () => {
    const { session, gm, owner, other, reopen } = table();
    const command = { kind: 'dice.player_finish', data: { finish: 'amethyst' } } as const;
    expect(IntentSchema.safeParse({ ...command, data: { finish: 'amethyst', playerId: other.playerId } }).success).toBe(false);
    session.handle(gm.playerId, { kind: 'dice.player_finish', data: { finish: 'ivory' } });
    const change = session.handle(owner.playerId, command).change;
    if (!change) throw new Error('Expected a player appearance patch');
    expect(session.patchFor(change, other.playerId).ops).toEqual([{ op: 'add', path: '/players/' + owner.playerId + '/sharedRollFinish', value: 'amethyst' }]);
    expect(session.viewFor(other.playerId).players[other.playerId]?.sharedRollFinish).toBeUndefined();
    session.handle(gm.playerId, { kind: 'dice.roll_finish', data: { role: 'save', finish: 'jade' } });
    session.handle(gm.playerId, { kind: 'dice.term_save', data: { denomination: 'w', label: 'Runas', values: [0, 1, 2, 3] } });
    session.handle(gm.playerId, { kind: 'dice.tray_finish', data: { finish: 'ember' } });
    session.handle(gm.playerId, { kind: 'dice.tray_effect', data: { effect: 'always_sparkles' } });
    session.handle(gm.playerId, { kind: 'dice.tray_access', data: { access: 'gm' } });
    session.handle(gm.playerId, { kind: 'dice.place', data: { sides: 6 } });

    const restored = reopen();
    expect(restored.state.players[gm.playerId]?.sharedRollFinish).toBe('ivory');
    restored.connect(owner);
    const state = restored.viewFor(owner.playerId);
    expect(state.players[owner.playerId]).toMatchObject({ connected: true, sharedRollFinish: 'amethyst' });
    expect(state).toMatchObject({
      diceRollFinishes: { save: 'jade' }, customDiceTerms: [{ denomination: 'w' }],
      sharedDiceAccess: 'gm', sharedDiceDefaultFinish: 'ember', sharedDiceDefaultEffect: 'always_sparkles',
      sharedDice: [{ finish: 'ember' }],
    });
    restored.handle(owner.playerId, { kind: 'dice.player_finish', data: { finish: null } });
    expect(restored.viewFor(gm.playerId).players[owner.playerId]?.sharedRollFinish).toBeUndefined();
  });

  it('allows only the GM to set bounded visual effects for public roll types', () => {
    const { session, gm, owner, reopen } = table();
    const command = { kind: 'dice.roll_effect', data: { role: 'free', effect: 'max_confetti' } } as const;
    expect(session.handle(owner.playerId, command).result).toMatchObject({ code: 'not_allowed' });
    expect(IntentSchema.safeParse({ ...command, data: { ...command.data, effect: 'PlaySoundCustom' } }).success).toBe(false);
    const change = session.handle(gm.playerId, command).change;
    if (!change) throw new Error('Expected a campaign effects patch');
    expect(session.patchFor(change, owner.playerId).ops).toEqual([{ op: 'add', path: '/diceRollEffects', value: { free: 'max_confetti' } }]);
    const restored = reopen();
    restored.connect(owner);
    expect(restored.viewFor(owner.playerId).diceRollEffects).toEqual({ free: 'max_confetti' });
    restored.handle(gm.playerId, { kind: 'dice.roll_effect', data: { role: 'free', effect: 'none' } });
    expect(restored.viewFor(owner.playerId).diceRollEffects).toEqual({ free: 'none' });
  });

  it('publishes strictly bounded dice styles, keeps other scopes and restores after reopen', () => {
    const { session, gm, owner, reopen } = table();
    const command = { kind: 'dice.role_style', data: { role: 'fire', scope: 'd6', style: { diceColor: '#fe3108', material: 'metal' } } } as const;
    expect(session.handle(owner.playerId, command).result).toMatchObject({ code: 'not_allowed' });
    for (const data of [
      { ...command.data, role: 'unknown' },
      { ...command.data, scope: 'd10000' },
      { ...command.data, style: {} },
      { ...command.data, style: { texture: 'random' } },
      { ...command.data, style: { system: 'custom', diceColor: '#ffffff' } },
    ]) expect(IntentSchema.safeParse({ ...command, data }).success).toBe(false);
    const change = session.handle(gm.playerId, command).change;
    if (!change) throw new Error('Expected a style patch');
    expect(session.patchFor(change, owner.playerId).ops).toEqual([
      { op: 'add', path: '/diceRoleStyles', value: { fire: { d6: command.data.style } } },
    ]);
    session.handle(gm.playerId, { ...command, data: { role: 'fire', scope: 'global', style: { texture: 'marble' } } });
    const restored = reopen();
    restored.connect(owner);
    expect(restored.viewFor(owner.playerId).diceRoleStyles?.fire).toEqual({ global: { texture: 'marble' }, d6: command.data.style });
    restored.handle(gm.playerId, { ...command, data: { ...command.data, style: null } });
    expect(restored.viewFor(owner.playerId).diceRoleStyles?.fire).toEqual({ global: { texture: 'marble' } });
  });

  it('publishes only built-in world visuals and snapshots them without changing dice or leaking secret rolls', () => {
    const { session, gm, owner, other, reopen, rolls } = table();
    const sun = { alias: 'sun', name: 'Sol', sides: 6, style: { diceColor: '#aa4400', texture: 'marble' } } as const;
    const moon = { ...sun, alias: 'moon', name: 'Lua', style: { diceColor: '#0022ee' } } as const;
    const publish = { kind: 'dice.world_design_save', data: sun } as const;
    expect(session.handle(owner.playerId, publish).result).toMatchObject({ code: 'not_allowed' });
    expect(IntentSchema.safeParse({ ...publish, data: { ...sun, style: { ...sun.style, model: 'data:local' } } }).success).toBe(false);
    expect(session.handle(gm.playerId, publish).result.status).toBe('applied');
    expect(session.handle(gm.playerId, { ...publish, data: moon }).result.status).toBe('applied');
    expect(reopen().viewFor(other.playerId).worldDiceDesigns).toEqual([moon, sun]);
    const formula = '1d6[die:world:sun]-1d6[die:world:moon]+2';
    const roll = { kind: 'dice.roll', data: { formula, visibility: 'public' } } as const;
    expect(session.handle(owner.playerId, { ...roll, data: { ...roll.data, formula: '1d6+1d20[die:world:sun]' } }).result.status).toBe('rejected');
    expect(rolls()).toBe(0);
    expect(session.handle(owner.playerId, roll).result.status).toBe('applied');
    expect(session.viewFor(other.playerId).chat.at(-1)).toMatchObject({
      total: 2, rolls: [{ sides: 6, value: 5, worldStyle: sun.style }, { sides: 6, value: 5, worldStyle: moon.style }],
      diceTerms: [{ sign: 1 }, { sign: -1 }],
    });
    expect(rolls()).toBe(2);
    const secret = session.handle(owner.playerId, { ...roll, data: { ...roll.data, visibility: 'gm' } });
    expect(secret.result.status).toBe('applied');
    if (!secret.change) throw new Error('Expected a secret world design roll');
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
    const projected = session.patchFor(secret.change, other.playerId).ops.flatMap(op =>
      op.op === 'add' && op.path.startsWith('/chat/') ? [ChatEntrySchema.parse(op.value)] : []);
    expect(projected.map(row => row.kind)).toEqual(['hidden_roll']);
    expect(projected[0]).not.toHaveProperty('rolls');
    expect(session.viewFor(other.playerId).chat.at(-1)).toMatchObject({ kind: 'hidden_roll' });
    expect(session.viewFor(other.playerId).chat.at(-1)).not.toHaveProperty('rolls');
    expect(session.handle(gm.playerId, { kind: 'dice.world_design_remove', data: { alias: 'sun' } }).result.status).toBe('applied');
    expect(session.handle(owner.playerId, roll).result.status).toBe('rejected');
    expect(session.viewFor(other.playerId).chat.find(row => row.kind === 'roll')).toMatchObject({ rolls: [
      { worldStyle: sun.style }, { worldStyle: moon.style },
    ] });
  });

  it('lets only the GM publish or reset individual campaign roll finishes', () => {
    const { session, gm, owner } = table();
    const command = { kind: 'dice.roll_finish', data: { role: 'save', finish: 'jade' } } as const;
    expect(session.handle(owner.playerId, command).result).toMatchObject({ code: 'not_allowed' });
    const change = session.handle(gm.playerId, command).change;
    if (!change) throw new Error('Expected a campaign colors patch');
    expect(session.patchFor(change, owner.playerId).ops).toEqual([{ op: 'add', path: '/diceRollFinishes', value: { save: 'jade' } }]);
    expect(session.viewFor(owner.playerId).diceRollFinishes).toEqual({ save: 'jade' });
    expect(IntentSchema.safeParse({ ...command, data: { role: 'unknown', finish: 'jade' } }).success).toBe(false);
    expect(IntentSchema.safeParse({ ...command, data: { role: 'save', finish: { texture: 'custom' } } }).success).toBe(false);
    session.handle(gm.playerId, { kind: 'dice.roll_finish', data: { role: 'check', finish: 'ember' } });
    session.handle(gm.playerId, { kind: 'dice.roll_finish', data: { role: 'save', finish: null } });
    expect(session.viewFor(owner.playerId).diceRollFinishes).toEqual({ check: 'ember' });
    expect(session.viewFor(owner.playerId).sharedDiceDefaultFinish).toBeUndefined();
  });

  it('inherits the default effect only for new dice, with an explicit opt-out', () => {
    const { session, gm, owner } = table();
    expect(session.handle(owner.playerId, { kind: 'dice.place', data: { sides: 6 } }).result.status).toBe('applied');
    const oldDie = firstDie(session);
    const command = { kind: 'dice.tray_effect', data: { effect: 'always_sparkles' } } as const;
    expect(session.handle(owner.playerId, command).result).toMatchObject({ code: 'not_allowed' });
    expect(session.handle(gm.playerId, command).result.status).toBe('applied');
    expect(session.viewFor(owner.playerId).sharedDiceDefaultEffect).toBe('always_sparkles');
    expect(session.handle(owner.playerId, { kind: 'dice.place', data: { sides: 8 } }).result.status).toBe('applied');
    expect(session.handle(owner.playerId, { kind: 'dice.place', data: { sides: 12, effect: 'none' } }).result.status).toBe('applied');
    expect(session.handle(gm.playerId, { kind: 'dice.tray_effect', data: { effect: 'none' } }).result.status).toBe('applied');
    expect(firstDie(session)).toEqual(oldDie);
    const [withEffect, withoutEffect] = session.state.sharedDice?.slice(1) ?? [];
    if (!withEffect || !withoutEffect) throw new Error('Expected new dice');
    expect(withEffect.effect).toBe('always_sparkles');
    expect(withoutEffect.effect).toBeUndefined();
    for (const die of [withEffect, withoutEffect]) {
      expect(session.handle(owner.playerId, { kind: 'dice.throw', data: {
        id: die.id, expectedRevision: die.revision,
      } }).result.status).toBe('applied');
      const entry = session.state.chat.at(-1);
      if (entry?.kind !== 'roll') throw new Error('Expected a roll');
      expect(entry.sharedThrow?.effect).toBe(die === withEffect ? 'sparkles' : undefined);
    }
  });
  it('applies the campaign finish only at placement and preserves explicit choices', () => {
    const { session, gm, owner } = table();
    expect(session.handle(owner.playerId, { kind: 'dice.place', data: { sides: 6 } }).result.status).toBe('applied');
    const oldDie = firstDie(session);
    const command = { kind: 'dice.tray_finish', data: { finish: 'jade' } } as const;
    expect(session.handle(owner.playerId, command).result).toMatchObject({ code: 'not_allowed' });
    expect(session.handle(gm.playerId, command).result.status).toBe('applied');
    expect(session.viewFor(owner.playerId).sharedDiceDefaultFinish).toBe('jade');
    expect(session.handle(owner.playerId, { kind: 'dice.place', data: { sides: 8 } }).result.status).toBe('applied');
    expect(session.handle(owner.playerId, { kind: 'dice.place', data: { sides: 12, finish: 'midnight' } }).result.status).toBe('applied');
    expect(session.handle(gm.playerId, { kind: 'dice.tray_finish', data: { finish: 'midnight' } }).result.status).toBe('applied');
    expect(firstDie(session)).toEqual(oldDie);
    expect(session.state.sharedDice?.slice(1).map(die => die.finish)).toEqual(['jade', 'midnight']);
  });
  it('reserves the shared tray for the GM without changing ordinary rolls or existing dice', () => {
    const { session, owner, gm, rolls } = table();
    expect(session.handle(owner.playerId, { kind: 'dice.place', data: { sides: 6 } }).result.status).toBe('applied');
    const die = firstDie(session);
    const ref = { id: die.id, expectedRevision: die.revision };
    const before = session.viewFor(owner.playerId);
    const lock = { kind: 'dice.tray_access', data: { access: 'gm' } } as const;
    expect(session.handle(owner.playerId, lock).result).toMatchObject({ code: 'not_allowed' });
    const outcome = session.handle(gm.playerId, lock);
    if (!outcome.change) throw new Error('Expected a state change');
    expect(applyPatch(before, session.patchFor(outcome.change, owner.playerId).ops).sharedDiceAccess).toBe('gm');
    for (const intent of [
      { kind: 'dice.place', data: { sides: 6 } },
      { kind: 'dice.move', data: { ...ref, position: { x: 0.4, y: 0.6 } } },
      { kind: 'dice.restyle', data: { ...ref, finish: 'jade' } },
      { kind: 'dice.effect', data: { ...ref, effect: 'max_confetti' } },
      { kind: 'dice.remove', data: ref },
      { kind: 'dice.throw', data: ref },
      { kind: 'dice.throw_group', data: { dice: [ref, { id: randomUUID(), expectedRevision: 1 }] } },
    ] as const) {
      expect(session.handle(owner.playerId, IntentSchema.parse(intent)).result).toMatchObject({ code: 'not_allowed' });
    }
    expect(firstDie(session)).toEqual(die);
    expect(rolls()).toBe(0);
    expect(session.handle(owner.playerId, { kind: 'dice.roll', data: { formula: '1d20', visibility: 'public' } }).result.status).toBe('applied');
    expect(session.handle(gm.playerId, { kind: 'dice.throw', data: ref }).result.status).toBe('applied');
    expect(rolls()).toBe(2);
    expect(session.handle(gm.playerId, { kind: 'dice.tray_access', data: { access: 'everyone' } }).result.status).toBe('applied');
    expect(session.viewFor(owner.playerId).sharedDiceAccess).toBe('everyone');
    expect(session.handle(owner.playerId, { kind: 'dice.place', data: { sides: 8 } }).result.status).toBe('applied');
  });
  it('syncs a public die and restores it during reconnect, leaving ordinary rolls independent', () => {
    const { session, owner, other, rolls } = table();
    const before = session.viewFor(other.playerId);
    const placed = session.handle(owner.playerId, { kind: 'dice.place', data: { sides: 6 } });
    expect(placed.result.status).toBe('applied');
    if (!placed.change) throw new Error('Expected a state change');
    const die = firstDie(session);
    expect(die).toMatchObject({ ownerId: owner.playerId, sides: 6, face: null, revision: 1 });
    const patch = session.patchFor(placed.change, other.playerId);
    expect(applyPatch(before, patch.ops).sharedDice).toEqual([die]);

    session.handle(owner.playerId, { kind: 'dice.roll', data: { formula: '1d20', visibility: 'gm' } });
    expect(firstDie(session)).toEqual(die);
    expect(session.viewFor(other.playerId).chat.at(-1)?.kind).toBe('hidden_roll');

    session.handle(owner.playerId, { kind: 'dice.throw', data: { id: die.id, expectedRevision: 1 } });
    expect(rolls()).toBe(2);
    expect(firstDie(session)).toMatchObject({ face: 5, revision: 2 });
    expect(session.viewFor(other.playerId).chat.at(-1)).toMatchObject({ kind: 'roll', visibility: 'public', total: 5 });
    session.disconnect(owner.playerId);
    session.connect(owner);
    expect(session.viewFor(owner.playerId).sharedDice).toEqual(session.state.sharedDice);
  });

  it('enforces ownership, rejects stale moves, and lets the Host remove a die', () => {
    const { session, owner, other, gm, rolls } = table();
    session.handle(owner.playerId, { kind: 'dice.place', data: { sides: 8 } });
    const { id } = firstDie(session);
    const data = { id, expectedRevision: 1 };
    const position = { x: 0.4, y: 0.6 };
    expect(session.handle(other.playerId, { kind: 'dice.move', data: { ...data, position } }).result).toMatchObject({ code: 'not_allowed' });
    expect(session.handle(other.playerId, { kind: 'dice.throw', data }).result).toMatchObject({ code: 'not_allowed' });
    expect(rolls()).toBe(0);
    expect(session.handle(owner.playerId, { kind: 'dice.move', data: { ...data, position } }).result.status).toBe('applied');
    expect(firstDie(session)).toMatchObject({ position, revision: 2 });
    expect(session.handle(gm.playerId, { kind: 'dice.remove', data }).result).toMatchObject({ code: 'rule_violation' });
    expect(session.handle(gm.playerId, { kind: 'dice.remove', data: { id, expectedRevision: 2 } }).result.status).toBe('applied');
    expect(session.state.sharedDice).toEqual([]);
  });


  it('records flick direction for playback but computes the face and rest position on the Host', () => {
    const { session, owner, other, rolls } = table();
    session.handle(owner.playerId, { kind: 'dice.place', data: { sides: 6 } });
    const { id } = firstDie(session);
    const flick = { position: { x: 0.9, y: 0.5 }, direction: { x: 0.8, y: -0.3 } };
    const data = { id, expectedRevision: 1, flick };
    expect(session.handle(other.playerId, { kind: 'dice.throw', data }).result).toMatchObject({ code: 'not_allowed' });
    expect(session.handle(owner.playerId, { kind: 'dice.throw', data }).result.status).toBe('applied');
    expect(firstDie(session)).toMatchObject({ face: 5, revision: 2, position: { x: 0.95, y: 0.446 } });
    expect(session.viewFor(other.playerId).chat.at(-1)).toMatchObject({
      kind: 'roll', visibility: 'public', rolls: [{ sides: 6, value: 5 }], sharedThrow: { id, flick },
    });
    expect(session.handle(owner.playerId, { kind: 'dice.throw', data }).result).toMatchObject({ code: 'rule_violation' });
    expect(rolls()).toBe(1);
    expect(IntentSchema.safeParse({ kind: 'dice.throw', data: { ...data, face: 6 } }).success).toBe(false);
    expect(IntentSchema.safeParse({ kind: 'dice.throw', data: { ...data, flick: { ...flick, direction: { x: 1, y: 1 } } } }).success).toBe(false);
  });


  it('rolls a mixed selection in one atomic public entry and validates all dice before RNG', () => {
    const { session, owner, other, rolls } = table();
    session.handle(owner.playerId, { kind: 'dice.place', data: { sides: 6 } });
    session.handle(owner.playerId, { kind: 'dice.place', data: { sides: 8 } });
    session.handle(other.playerId, { kind: 'dice.place', data: { sides: 12 } });
    const [a, b, foreign] = session.state.sharedDice ?? [];
    if (!a || !b || !foreign) throw new Error('Missing shared dice');
    const ref = (die: SharedDie) => ({ id: die.id, expectedRevision: die.revision });
    const invalid = (dice: ReturnType<typeof ref>[]) => session.handle(owner.playerId, { kind: 'dice.throw_group', data: { dice } });
    expect(invalid([ref(a), ref(foreign)]).result).toMatchObject({ code: 'not_allowed' });
    expect(invalid([ref(a), ref(a)]).result).toMatchObject({ code: 'rule_violation' });
    expect(invalid([ref(a), { ...ref(b), expectedRevision: 2 }]).result).toMatchObject({ code: 'rule_violation' });
    expect(rolls()).toBe(0);
    expect(session.state.chat).toHaveLength(0);
    expect(session.state.sharedDice).toEqual([a, b, foreign]);

    const flick = { position: { x: 0.4, y: 0.5 }, direction: { x: 0.6, y: 0 } };
    const badAnchor = session.handle(owner.playerId, { kind: 'dice.throw_group', data: {
      dice: [ref(a), ref(b)], launch: { anchorId: foreign.id, flick },
    } });
    expect(badAnchor.result).toMatchObject({ code: 'rule_violation' });
    expect(rolls()).toBe(0);
    const result = session.handle(owner.playerId, { kind: 'dice.throw_group', data: {
      dice: [ref(a), ref(b)], launch: { anchorId: a.id, flick },
    } });
    expect(result.result.status).toBe('applied');
    expect(rolls()).toBe(2);
    expect(session.state.chat).toHaveLength(1);
    expect(session.state.chat[0]).toMatchObject({
      kind: 'roll', formula: '1d6+1d8', total: 12, visibility: 'public',
      rolls: [{ sides: 6, value: 5 }, { sides: 8, value: 7 }],
      sharedGroup: [{ id: a.id, flick }, { id: b.id, flick: { ...flick, position: { x: 0.51, y: 0.5 } } }],
    });
    expect(session.state.sharedDice).toMatchObject([
      { id: a.id, revision: 2, face: 5 }, { id: b.id, revision: 2, face: 7 }, { id: foreign.id, revision: 1, face: null },
    ]);
  });

  it('counts percentile dice as one result, including 100 and a mixed group', () => {
    const { session, owner, other, rolls } = table(sides => sides);
    session.handle(owner.playerId, { kind: 'dice.place', data: { sides: 100 } });
    const { id } = firstDie(session);
    const data = { id, expectedRevision: 1 };
    expect(session.handle(other.playerId, { kind: 'dice.throw', data }).result).toMatchObject({ code: 'not_allowed' });
    expect(rolls()).toBe(0);
    expect(session.handle(owner.playerId, { kind: 'dice.throw', data }).result.status).toBe('applied');
    expect(rolls()).toBe(1);
    expect(firstDie(session)).toMatchObject({ id, sides: 100, face: 100, revision: 2 });
    expect(session.viewFor(other.playerId).chat.at(-1)).toMatchObject({
      kind: 'roll', formula: '1d100', total: 100, rolls: [{ sides: 100, value: 100 }], sharedThrow: { id },
    });

    session.handle(owner.playerId, { kind: 'dice.place', data: { sides: 6 } });
    const dice = (session.state.sharedDice ?? []).map(({ id, revision }) => ({ id, expectedRevision: revision }));
    expect(session.handle(owner.playerId, { kind: 'dice.throw_group', data: { dice } }).result.status).toBe('applied');
    expect(rolls()).toBe(3);
    expect(session.state.chat).toHaveLength(2);
    expect(session.viewFor(other.playerId).chat.at(-1)).toMatchObject({
      kind: 'roll', formula: '1d100+1d6', total: 106, rolls: [{ sides: 100, value: 100 }, { sides: 6, value: 6 }],
      sharedGroup: dice.map(({ id }) => ({ id })),
    });
    session.disconnect(owner.playerId);
    session.connect(owner);
    expect(session.viewFor(owner.playerId).sharedDice).toEqual(session.state.sharedDice);
  });

  it('persists only supported finishes and snapshots the finish of each thrown die', () => {
    const { session, owner, other, gm, rolls } = table();
    expect(IntentSchema.safeParse({ kind: 'dice.place', data: { sides: 100, finish: 'https://example.com/finish' } }).success).toBe(false);
    session.handle(owner.playerId, { kind: 'dice.place', data: { sides: 100, finish: 'jade' } });
    const die = firstDie(session);
    expect(session.viewFor(other.playerId).sharedDice?.[0]?.finish).toBe('jade');
    const ref = { id: die.id, expectedRevision: die.revision };
    expect(session.handle(other.playerId, { kind: 'dice.restyle', data: { ...ref, finish: 'ember' } }).result)
      .toMatchObject({ code: 'not_allowed' });
    expect(session.handle(gm.playerId, { kind: 'dice.restyle', data: { ...ref, finish: 'ember' } }).result.status).toBe('applied');
    expect(firstDie(session)).toEqual({ ...die, finish: 'ember', revision: 2 });
    expect(session.handle(owner.playerId, { kind: 'dice.restyle', data: { ...ref, finish: 'ivory' } }).result)
      .toMatchObject({ code: 'rule_violation' });
    expect(rolls()).toBe(0);
    session.handle(owner.playerId, { kind: 'dice.place', data: { sides: 6, finish: 'amethyst' } });
    const dice = (session.state.sharedDice ?? []).map(({ id, revision }) => ({ id, expectedRevision: revision }));
    expect(session.handle(owner.playerId, { kind: 'dice.throw_group', data: { dice } }).result.status).toBe('applied');
    session.handle(owner.playerId, { kind: 'dice.restyle', data: { id: die.id, expectedRevision: 3, finish: 'ivory' } });
    expect(firstDie(session)).toMatchObject({ finish: 'ivory', face: 99 });
    expect(session.viewFor(other.playerId).chat.at(-1)).toMatchObject({
      kind: 'roll', sharedGroup: [{ id: die.id, finish: 'ember' }, { finish: 'amethyst' }],
    });
    session.handle(owner.playerId, { kind: 'dice.throw', data: { id: die.id, expectedRevision: 4 } });
    expect(session.state.chat.at(-1)).toMatchObject({ kind: 'roll', sharedThrow: { id: die.id, finish: 'ivory' } });
    expect(rolls()).toBe(3);
  });

  it('resolves shared effects from public faces and emits at most one per batch', () => {
    const { session, owner, other, gm, rolls } = table(sides => sides === 100 ? 100 : 1);
    const action = (kind: 'dice.place', data: { sides: 6 | 100 }): void => {
      expect(session.handle(owner.playerId, { kind, data }).result.status).toBe('applied');
    };
    action('dice.place', { sides: 100 });
    action('dice.place', { sides: 6 });
    const [percentile, low] = session.state.sharedDice ?? [];
    if (!percentile || !low) throw new Error('Shared dice missing');
    const ref = { id: percentile.id, expectedRevision: 1 };
    expect(IntentSchema.safeParse({ kind: 'dice.effect', data: { ...ref, effect: 'PlaySoundCustom' } }).success).toBe(false);
    expect(IntentSchema.safeParse({ kind: 'dice.throw', data: { ...ref, effect: 'confetti' } }).success).toBe(false);
    expect(session.handle(other.playerId, { kind: 'dice.effect', data: { ...ref, effect: 'max_confetti' } }).result)
      .toMatchObject({ code: 'not_allowed' });
    expect(session.handle(gm.playerId, { kind: 'dice.effect', data: { ...ref, effect: 'max_confetti' } }).result.status).toBe('applied');
    expect(session.handle(owner.playerId, { kind: 'dice.effect', data: { id: low.id, expectedRevision: 1, effect: 'min_sparkles' } }).result.status).toBe('applied');
    expect(firstDie(session)).toMatchObject({ face: null, position: percentile.position, revision: 2 });
    expect(rolls()).toBe(0);

    session.handle(owner.playerId, { kind: 'dice.roll', data: { formula: '1d100', visibility: 'gm' } });
    expect(session.viewFor(other.playerId).chat.at(-1)?.kind).toBe('hidden_roll');
    const dice = [percentile, low].map(({ id }) => ({ id, expectedRevision: 2 }));
    expect(session.handle(owner.playerId, { kind: 'dice.throw_group', data: { dice } }).result.status).toBe('applied');
    expect(session.viewFor(other.playerId).chat.at(-1)).toMatchObject({
      kind: 'roll', total: 101, sharedGroup: [{ id: percentile.id, effect: 'confetti' }, { id: low.id }],
    });
    const publicEntry = session.state.chat.at(-1);
    if (publicEntry?.kind !== 'roll') throw new Error('Public throw missing');
    expect(publicEntry.sharedGroup?.map(entry => entry.effect)).toEqual(['confetti', undefined]);

    expect(session.handle(owner.playerId, { kind: 'dice.effect', data: { id: low.id, expectedRevision: 3, effect: 'max_sparkles' } }).result.status).toBe('applied');
    expect(session.handle(owner.playerId, { kind: 'dice.throw', data: { id: low.id, expectedRevision: 4 } }).result.status).toBe('applied');
    const miss = session.state.chat.at(-1);
    if (miss?.kind !== 'roll') throw new Error('Public throw missing');
    expect(miss.sharedThrow?.effect).toBeUndefined();
    expect(rolls()).toBe(4);
  });

  it('preserves the group spacing when a throw reaches the edge of the tray', () => {
    const { session, owner } = table();
    session.handle(owner.playerId, { kind: 'dice.place', data: { sides: 4 } });
    session.handle(owner.playerId, { kind: 'dice.place', data: { sides: 6 } });
    const [a, b] = session.state.sharedDice ?? [];
    if (!a || !b) throw new Error('Missing shared dice');
    const result = session.handle(owner.playerId, { kind: 'dice.throw_group', data: {
      dice: [a, b].map(({ id, revision }) => ({ id, expectedRevision: revision })),
      launch: { anchorId: a.id, flick: { position: { x: 0.9, y: 0.5 }, direction: { x: 1, y: 0 } } },
    } });
    expect(result.result.status).toBe('applied');
    expect(session.state.sharedDice?.map(die => die.position)).toEqual([{ x: 0.84, y: 0.5 }, { x: 0.95, y: 0.5 }]);
  });

  it('rejects forged properties, out-of-range positions, and too many dice per owner', () => {
    const { session, owner } = table();
    expect(IntentSchema.safeParse({ kind: 'dice.place', data: { sides: 6, face: 6 } }).success).toBe(false);
    expect(IntentSchema.safeParse({ kind: 'dice.move', data: { id: randomUUID(), expectedRevision: 1, position: { x: 100, y: 0.5 } } }).success).toBe(false);
    for (let i = 0; i < MAX_SHARED_DICE_PER_PLAYER; i++) {
      expect(session.handle(owner.playerId, { kind: 'dice.place', data: { sides: 4 } }).result.status).toBe('applied');
    }
    expect(session.handle(owner.playerId, { kind: 'dice.place', data: { sides: 4 } }).result).toMatchObject({ code: 'rule_violation' });
  });
});
