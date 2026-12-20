import { describe, expect, it } from 'vitest';
import type { ChatEntry, SessionState } from '../../../../shared/protocol';
import { createNativeRollCursor, prepareNativeRoll } from './roll-admission';

const roll = (id: string, extra: Partial<Extract<ChatEntry, { kind: 'roll' }>> = {}): ChatEntry =>
  ({ kind: 'roll', id, at: 1, authorId: 'player', visibility: 'public', rolls: [{ sides: 6, value: 4 }], total: 4, formula: '1d6', ...extra });
const minimal = (chat: ChatEntry[], id = 'campaign'): SessionState =>
  ({ campaign: { id, name: 'Test' }, chat, players: {} }) as SessionState;
const snapshot = (rev: number, chat: ChatEntry[], chatFrom = 0, chatEpoch = 0) =>
  ({ rev, state: minimal(chat), chatFrom, chatEpoch });
const stateEvent = (rev: number, chat: ChatEntry[], chatFrom = 0, chatEpoch = 0) =>
  ({ kind: 'state' as const, ...snapshot(rev, chat, chatFrom, chatEpoch) });

describe('authored native presentation admission', () => {
  it('uses recorded faces and never computes from formula or total', () => {
    const entry = roll('a', { rolls: [{ sides: 6, value: 2 }, { sides: 20, value: 13 }], total: 900, formula: '99d20+900' });
    const prepared = prepareNativeRoll(entry, minimal([]));
    expect(prepared?.dice).toEqual([{ id: 'a:0', kind: 'd6', value: 2 }, { id: 'a:1', kind: 'd20', value: 13 }]);
  });

  it('skips hidden, already presented, unsupported and oversized entries', () => {
    const hidden: ChatEntry = { kind: 'hidden_roll', id: 'h', authorId: 'gm', at: 1 };
    for (const entry of [
      hidden, roll('done', { trayPresented: true }),
      roll('d3', { rolls: [{ sides: 3, value: 2 }] }),
      roll('d100', { rolls: [{ sides: 100, value: 100 }] }),
      roll('too-many', { rolls: Array.from({ length: 17 }, () => ({ sides: 6, value: 2 })) }),
    ]) expect(prepareNativeRoll(entry, minimal([]))).toBeNull();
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

  it('uses the recorded visual style for a shared or styled die', () => {
    const entry = roll('style', { rolls: [{ sides: 6, value: 4, worldStyle: { diceColor: '#123456' } }] });
    const prepared = prepareNativeRoll(entry, minimal([]));
    expect(prepared?.appearances['style:0']?.bodyColor).toBe('#123456');
  });
});
