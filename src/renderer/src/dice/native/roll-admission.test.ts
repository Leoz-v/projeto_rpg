import { describe, expect, it } from 'vitest';
import type { ChatEntry, SessionState } from '../../../../shared/protocol';
import { createNativeRollCursor, prepareNativeRoll } from './roll-admission';
import { createDicePhysics, MAX_PHYSICS_DICE } from './physics';

const roll = (id: string, extra: Partial<Extract<ChatEntry, { kind: 'roll' }>> = {}): ChatEntry =>
  ({ kind: 'roll', id, at: 1, authorId: 'player', visibility: 'public', rolls: [{ sides: 6, value: 4 }], total: 4, formula: '1d6', ...extra });
const minimal = (chat: ChatEntry[], id = 'campaign'): SessionState =>
  ({ campaign: { id, name: 'Test' }, chat, players: {} }) as SessionState;
const snapshot = (rev: number, chat: ChatEntry[], chatFrom = 0, chatEpoch = 0) =>
  ({ rev, state: minimal(chat), chatFrom, chatEpoch });
const stateEvent = (rev: number, chat: ChatEntry[], chatFrom = 0, chatEpoch = 0) =>
  ({ kind: 'state' as const, ...snapshot(rev, chat, chatFrom, chatEpoch) });

describe('authored native presentation admission', () => {
  it('replays a counterspell check and skips automatic cancellation', () => {
    const cast: Extract<ChatEntry, { kind: 'spell_cast' }> = {
      kind: 'spell_cast', id: 'counter', at: 1, authorId: 'player', characterId: 'character',
      characterName: 'A', spellName: 'Signal', spellId: 'signal', level: 3, castLevel: 3,
      using: { slot: { level: 3 } }, castingTime: '1 reaction', range: '60 ft', duration: 'Instantaneous',
      concentration: false, description: 'Test', notes: [],
    };
    expect(prepareNativeRoll({ ...cast, counter: { kind: 'automatic', entryId: 'cast', targetLevel: 3 } }, minimal([]))).toBeNull();
    const checked = prepareNativeRoll({ ...cast, counter: {
      kind: 'ability_check', entryId: 'cast', targetLevel: 4, ability: 'int', dc: 14, mode: 'advantage',
      natural: 15, dice: [4, 15], modifier: 3, total: 18, success: true, advantage: [], disadvantage: [], notes: [],
    } }, minimal([]));
    expect(checked?.dice.map(d => d.value)).toEqual([4, 15]);
  });

  it('uses recorded faces and never computes from formula or total', () => {
    const entry = roll('a', { rolls: [{ sides: 6, value: 2 }, { sides: 20, value: 13 }], total: 900, formula: '99d20+900' });
    const prepared = prepareNativeRoll(entry, minimal([]));
    expect(prepared?.dice).toEqual([{ id: 'a:0', kind: 'd6', value: 2 }, { id: 'a:1', kind: 'd20', value: 13 }]);
  });

  it('presents an NPC Hit Die from the actual rolled face, not the healing amount', () => {
    const entry: ChatEntry = { kind: 'npc_hit_die', id: 'npc-hd', at: 1, authorId: 'gm', tokenId: 'npc', tokenName: 'Giant',
      die: 20, roll: 13, conModifier: 4, healed: 2 };
    expect(prepareNativeRoll(entry, minimal([]))?.dice).toEqual([{ id: 'npc-hd:0', kind: 'd20', value: 13 }]);
    expect(prepareNativeRoll({ kind: 'hidden_roll', id: entry.id, at: 1, authorId: 'gm' }, minimal([]))).toBeNull();
  });

  it('skips hidden, already presented, unsupported and oversized entries', () => {
    const hidden: ChatEntry = { kind: 'hidden_roll', id: 'h', authorId: 'gm', at: 1 };
    for (const entry of [
      hidden, roll('done', { trayPresented: true }),
      roll('unsupported', { rolls: [{ sides: 7, value: 2 }] }),
      roll('invalid-percentile', { rolls: [{ sides: 100, value: 0 }] }),
      roll('too-many', { rolls: Array.from({ length: 17 }, () => ({ sides: 6, value: 2 })) }),
    ]) expect(prepareNativeRoll(entry, minimal([]))).toBeNull();
  });

  it('expands only recorded percentile faces into distinct tens and ones, including 100 = 00 + 0', () => {
    const entry = roll('percentile', {
      formula: '47d100',
      total: 999,
      rolls: [1, 9, 10, 47, 90, 99, 100].map((value) => ({ sides: 100, value, worldStyle: { diceColor: '#123456' } })),
    });
    const prepared = prepareNativeRoll(entry, minimal([]));
    expect(prepared?.dice.map(({ kind, value }) => [kind, value])).toEqual([
      ['d100', 0], ['d10ones', 1], ['d100', 0], ['d10ones', 9], ['d100', 10], ['d10ones', 0],
      ['d100', 40], ['d10ones', 7], ['d100', 90], ['d10ones', 0], ['d100', 90], ['d10ones', 9],
      ['d100', 0], ['d10ones', 0],
    ]);
    expect(prepared?.dice[0]?.id).toBe('percentile:0:tens');
    expect(prepared?.dice[1]?.id).toBe('percentile:0:ones');
    expect(prepared?.appearances['percentile:0:tens']?.bodyColor).toBe('#123456');
    expect(prepared?.appearances['percentile:0:ones']?.bodyColor).toBe('#123456');
  });

  it('charges two physical slots per percentile and passes the accepted pair to actual physics', () => {
    const rolls = Array.from({ length: MAX_PHYSICS_DICE / 2 }, () => ({ sides: 100, value: 100 }));
    const prepared = prepareNativeRoll(roll('eight', { rolls }), minimal([]));
    if (!prepared) throw new Error('Expected batch at the physical presentation limit');
    expect(prepared.dice).toHaveLength(MAX_PHYSICS_DICE);
    const app = createDicePhysics(prepared.dice, { maxSeconds: 0.5 });
    try {
      const frame = app.step(0.5);
      expect(frame.done).toBe(true);
      expect(frame.poses.map(({ id, kind, value }) => ({ id, kind, value }))).toEqual(prepared.dice);
    } finally {
      app.dispose();
    }
    const tooMany = roll('seventeen', { rolls: [...rolls, { sides: 3, value: 1 }] });
    expect(prepareNativeRoll(tooMany, minimal([]))).toBeNull();
  });

  it('admits recorded d3 results and keeps an ordinary d10 distinct from percentile ones', () => {
    const prepared = prepareNativeRoll(roll('mixed', { rolls: [{ sides: 3, value: 1 }, { sides: 10, value: 10 }] }), minimal([]));
    expect(prepared?.dice).toEqual([{ id: 'mixed:0', kind: 'd3', value: 1 }, { id: 'mixed:1', kind: 'd10', value: 10 }]);
  });

  it('keeps the physical index and immutable score labels of mixed custom dice', () => {
    const state = { ...minimal([]), customDiceTerms: [{ denomination: 'w', label: 'Revised', values: [9, 9, 9, 9] }] };
    const entry = roll('custom', {
      rolls: [
        { sides: 4, value: 3, custom: { denomination: 'w', score: -3, effectiveScore: 1, values: [0, -3, -3, 7] } },
        { sides: 6, value: 4, custom: { denomination: 'z', score: 0, values: [-1000, -1, 7, 0, 7, 1000] } },
        { sides: 6, value: 6 },
      ],
    });
    const batch = prepareNativeRoll(entry, state);
    expect(batch?.dice.map(die => die.value)).toEqual([3, 4, 6]);
    expect(batch?.appearances['custom:0']?.faceLabels).toEqual(['0', '-3', '-3', '7']);
    expect(batch?.appearances['custom:1']?.faceLabels).toEqual(['-1000', '-1', '7', '0', '7', '1000']);
    expect(batch?.appearances['custom:2']?.faceLabels).toBeUndefined();
    if (!batch) throw new Error('Missing custom batch');
    const physics = createDicePhysics(batch.dice, { maxSeconds: 0.5 });
    try {
      const frame = physics.step(0.5);
      expect(frame.done).toBe(true);
      expect(frame.poses.map(die => die.value)).toEqual([3, 4, 6]);
    } finally { physics.dispose(); }
  });

  it('never looks up missing, malformed or mismatched custom face snapshots in the live catalog', () => {
    const state = { ...minimal([]), customDiceTerms: [{ denomination: 'w', label: 'Revised', values: [1, 2, 3, 4] }] };
    for (const custom of [
      { denomination: 'w', score: 2 },
      { denomination: 'w', score: 2, values: [1, 2, 3] },
      { denomination: 'w', score: 2, values: [1, 9, 3, 4] },
      { denomination: 'w', score: 2, values: [1, 2, 1001, 4] },
    ]) expect(prepareNativeRoll(roll('old', { rolls: [{ sides: 4, value: 2, custom }] }), state)).toBeNull();
  });

  it('preserves actual custom damage rolls even when recorded terms omit custom label metadata', () => {
    const entry: ChatEntry = {
      kind: 'damage_roll', id: 'damage', authorId: 'player', at: 1,
      characterId: 'c', characterName: 'Test', label: 'Weapon', visibility: 'public', critical: false,
      bonus: 0, total: 3, groups: [{ dice: '1dw+1d6', type: 'fire', total: 3,
        rolls: [{ sides: 4, value: 2, custom: { denomination: 'w', score: -3, values: [0, -3, -3, 7] } },
          { sides: 6, value: 6 }],
        diceTerms: [{ sides: 4, count: 1, total: -3, results: [{ face: 2, status: 'kept' }] },
          { sides: 6, count: 1, total: 6, results: [{ face: 6, status: 'kept' }] }],
      }],
    };
    const batch = prepareNativeRoll(entry, minimal([]));
    expect(batch?.dice.map(die => die.value)).toEqual([2, 6]);
    expect(batch?.appearances['damage:0']?.faceLabels).toEqual(['0', '-3', '-3', '7']);
  });


  it('keeps custom modifier dice separate from the primary d20 and fixed bonuses silent', () => {
    const entry: ChatEntry = {
      kind: 'd20_roll', id: 'check', authorId: 'player', at: 1,
      characterId: 'c', characterName: 'Test', visibility: 'public',
      target: { kind: 'ability', ability: 'str' }, mode: 'normal',
      dice: [14], natural: 14, modifier: 0, total: 14, critical: false, fumble: false,
      parts: [], advantage: [], disadvantage: [], notes: [], reminders: [],
      modifierDice: [{ subtract: false, rolls: [
        { sides: 4, value: 1, custom: { denomination: 'w', score: 0, values: [0, -3, -3, 7] } },
        { sides: 6, value: 6, fixed: true },
      ] }],
    };
    const batch = prepareNativeRoll(entry, minimal([]));
    expect(batch?.dice.map(die => [die.kind, die.value])).toEqual([['d20', 14], ['d4', 1]]);
    expect(batch?.appearances['check:1']?.faceLabels).toEqual(['0', '-3', '-3', '7']);
  });


  it('preserves a historical result and a projected private result as text/animation respectively without exposing a hidden record', () => {
    const secret = roll('private', { visibility: 'gm' });
    expect(prepareNativeRoll(secret, minimal([]))?.dice[0]?.value).toBe(4);
    const cursor = createNativeRollCursor(snapshot(10, [roll('past')]));
    expect(cursor.accept(stateEvent(11, [roll('past'), secret])).entries.map(entry => entry.id)).toEqual(['private']);
    expect(cursor.accept(stateEvent(12, [roll('past'), secret])).entries).toEqual([]);
  });

  it('ignores reprojected history and establishes a baseline on a resync or clear', () => {
    const past = roll('past');
    const hidden: ChatEntry = { kind: 'hidden_roll', id: 'old-secret', authorId: 'gm', at: 2 };
    const cursor = createNativeRollCursor(snapshot(10, [past, hidden], 8, 1));
    expect(cursor.accept(stateEvent(11, [past, roll('old-secret'), roll('new')], 8, 1)).entries.map(entry => entry.id)).toEqual(['new']);
    expect(cursor.accept(stateEvent(12, [roll('missing')], 25, 2))).toEqual({ entries: [], reset: true });
    expect(cursor.accept(stateEvent(13, [roll('missing'), roll('after')], 25, 2)).entries.map(entry => entry.id)).toEqual(['after']);
    expect(cursor.accept(stateEvent(14, [], 0, 3)).reset).toBe(true);
  });

  it('uses local equipped visuals only for the local roller and applies explicit shared overrides', () => {
    const local = { playerId: 'player', library: { styleFor: () => ({
      diceColor: '#123456', material: 'metal' as const, texture: 'marble' as const, outlineColor: '', edgeColor: '',
    }) } };
    const own = prepareNativeRoll(roll('local'), minimal([]), local);
    expect(own?.appearances['local:0']).toMatchObject({
      bodyColor: '#123456', material: 'metal', texture: 'marble', edgeColor: '', outlineColor: '',
    });
    const explicit = roll('world', { rolls: [{ sides: 6, value: 4,
      worldStyle: { diceColor: '#ffeedd', material: 'glass', texture: 'cloudy' } }] });
    expect(prepareNativeRoll(explicit, minimal([]), local)?.appearances['world:0']).toMatchObject({
      bodyColor: '#ffeedd', material: 'glass', texture: 'cloudy', edgeColor: '#26344d', outlineColor: '#0d1828',
    });
    const state = { ...minimal([]), diceRollFinishes: { free: 'ember' as const } };
    expect(prepareNativeRoll(roll('role'), state, local)?.appearances['role:0']).toMatchObject({
      bodyColor: '#943a25', material: 'plastic', texture: 'none',
    });
    const other = { ...local, library: { styleFor: (_kind: string, _denomination: string | undefined, own: boolean) => own ? { material: 'metal' as const } : undefined } };
    expect(prepareNativeRoll(roll('other', { authorId: 'someone' }), minimal([]), other)?.appearances['other:0']?.material).toBe('plastic');
  });


  it('uses the recorded visual style for a shared or styled die', () => {
    const entry = roll('style', { rolls: [{ sides: 6, value: 4, worldStyle: { diceColor: '#123456' } }] });
    const prepared = prepareNativeRoll(entry, minimal([]));
    expect(prepared?.appearances['style:0']?.bodyColor).toBe('#123456');
  });
});
