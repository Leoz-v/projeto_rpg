import { describe, expect, it, vi } from 'vitest';
import type { ChatEntry } from '../../../shared/protocol';
import { createDiceChatReveal, initiativeRoster } from './chat-reveal';

const entry = (id: string, extra: Record<string, unknown> = {}): ChatEntry =>
  ({ id, kind: 'roll', ...extra }) as ChatEntry;

function deferred() {
  let finish = () => {};
  let fail = () => {};
  const done = new Promise<void>((resolve, reject) => {
    finish = resolve;
    fail = () => { reject(new Error('WebGL unavailable')); };
  });
  return { done, finish, fail };
}

describe('dice chat reveal', () => {
  it('masks only projected initiative and uses the old visual order with current rows', async () => {
    const tracker = createDiceChatReveal();
    const animation = deferred();
    tracker.observe([
      entry('init', { kind: 'initiative_roll', results: [{ tokenId: 'hero' }] }),
      entry('redacted', { kind: 'hidden_roll', results: [{ tokenId: 'hidden' }] }),
    ], [{ entryId: 'init', done: animation.done }], { order: ['wolf', 'gone', 'hero'], showCurrent: false });
    const mask = tracker.initiativeSnapshot();
    expect(mask).toEqual({ order: ['wolf', 'gone', 'hero'], showCurrent: false, tokens: new Set(['hero']) });
    const host = [
      { tokenId: 'hero', initiative: 18, modifier: 2 },
      { tokenId: 'wolf', initiative: null, modifier: null },
      { tokenId: 'event', initiative: 4, modifier: 0 },
    ];
    expect(initiativeRoster(host, mask).map((row) => row.tokenId)).toEqual(['wolf', 'hero', 'event']);
    expect(host.map((row) => row.tokenId)).toEqual(['hero', 'wolf', 'event']);
    animation.finish();
    await animation.done;
    await Promise.resolve();
    expect(tracker.initiativeSnapshot()).toBeNull();
    expect(initiativeRoster(host, tracker.initiativeSnapshot())).toBe(host);
  });

  it('retains the original order during overlapping initiative rolls and clears on combat end', async () => {
    const tracker = createDiceChatReveal();
    const a = deferred();
    const b = deferred();
    tracker.observe([entry('a', { kind: 'initiative_roll', results: [{ tokenId: 'hero' }] })],
      [{ entryId: 'a', done: a.done }], { order: ['hero', 'wolf'], showCurrent: true });
    tracker.observe([entry('b', { kind: 'initiative_roll', results: [{ tokenId: 'wolf' }] })],
      [{ entryId: 'b', done: b.done }], { order: ['wolf', 'hero'], showCurrent: true });
    expect(tracker.initiativeSnapshot()?.order).toEqual(['hero', 'wolf']);
    a.finish();
    await a.done;
    await Promise.resolve();
    expect(tracker.initiativeSnapshot()?.tokens).toEqual(new Set(['wolf']));
    tracker.clearInitiative();
    expect(tracker.initiativeSnapshot()).toBeNull();
    expect(tracker.snapshot()).toEqual(new Set(['b']));
    b.finish();
  });

  it('holds only related new rows until all their animations finish', async () => {
    const tracker = createDiceChatReveal();
    const a = deferred();
    const b = deferred();
    const c = deferred();
    tracker.observe([
      entry('item', { kind: 'item_used' }),
      entry('healing', { kind: 'spell_applied', spellOf: { entryId: 'item' } }),
      entry('ordinary', { kind: 'message' }),
      entry('secret', { kind: 'hidden_roll', entryOf: 'healing' }),
      entry('independent'),
    ], [
      { entryId: 'healing', done: a.done }, { entryId: 'healing', done: b.done },
      { entryId: 'independent', done: c.done },
    ]);
    expect(tracker.snapshot()).toEqual(new Set(['item', 'healing', 'independent']));
    a.finish();
    await a.done;
    expect(tracker.snapshot().has('healing')).toBe(true);
    b.finish();
    await b.done;
    await Promise.resolve();
    expect(tracker.snapshot()).toEqual(new Set(['independent']));
    c.finish();
    await c.done;
    await Promise.resolve();
    expect(tracker.snapshot().size).toBe(0);
  });

  it('reveals spell conditions with only their actual projected roll', async () => {
    const tracker = createDiceChatReveal();
    const animation = deferred();
    tracker.observe([
      entry('failed-save', { kind: 'save_roll' }),
      entry('imposed', { kind: 'condition_changed', revealWith: 'failed-save' }),
      entry('manual', { kind: 'condition_changed' }),
      entry('hidden-save', { kind: 'hidden_roll' }),
      entry('no-visible-roll', { kind: 'condition_changed', revealWith: 'hidden-save' }),
      entry('ordinary', { kind: 'message' }),
    ], [{ entryId: 'failed-save', done: animation.done }]);
    expect(tracker.snapshot()).toEqual(new Set(['failed-save', 'imposed']));
    tracker.observe([entry('late', { kind: 'condition_changed', revealWith: 'failed-save' })], []);
    expect(tracker.snapshot()).toEqual(new Set(['failed-save', 'imposed', 'late']));
    animation.finish();
    await animation.done;
    await Promise.resolve();
    expect(tracker.snapshot().size).toBe(0);
    tracker.observe([entry('after', { kind: 'condition_changed', revealWith: 'failed-save' })], []);
    expect(tracker.snapshot().size).toBe(0);
  });

  it('reveals applied damage and derived healing with the triggering attack', async () => {
    const tracker = createDiceChatReveal();
    const attack = deferred();
    const other = deferred();
    tracker.observe([entry('strike', { kind: 'attack_roll' }), entry('other')], [
      { entryId: 'strike', done: attack.done }, { entryId: 'other', done: other.done },
    ]);
    tracker.observe([
      entry('damage', { kind: 'damage_applied', revealWith: 'strike' }),
      entry('drain', { kind: 'spell_applied', revealWith: 'strike', spellOf: { entryId: 'old-cast' } }),
      entry('manual', { kind: 'damage_applied' }),
      entry('separate-heal', { kind: 'spell_applied', spellOf: { entryId: 'old-cast' } }),
    ], []);
    expect(tracker.snapshot()).toEqual(new Set(['strike', 'other', 'damage', 'drain']));
    attack.finish();
    await attack.done;
    await Promise.resolve();
    expect(tracker.snapshot()).toEqual(new Set(['other']));
    tracker.observe([entry('settled-damage', { kind: 'damage_applied', revealWith: 'strike' })], []);
    expect(tracker.snapshot()).toEqual(new Set(['other']));
    other.finish();
  });

  it('holds concentration loss and lifted effects, but not unrelated or manual notices', async () => {
    const tracker = createDiceChatReveal();
    const animation = deferred();
    tracker.observe([
      entry('save', { kind: 'concentration_save' }),
      entry('ended', { kind: 'concentration', revealWith: 'save' }),
      entry('lifted', { kind: 'spell_effect_ended', revealWith: 'ended' }),
      entry('cleared', { kind: 'condition_changed', revealWith: 'ended' }),
      entry('decision', { kind: 'legendary_resistance', saveEntryId: 'save' }),
      entry('manual', { kind: 'concentration' }),
      entry('ordinary', { kind: 'message' }),
    ], [{ entryId: 'save', done: animation.done }]);
    expect(tracker.snapshot()).toEqual(new Set(['save', 'ended', 'lifted', 'cleared', 'decision']));
    animation.finish();
    await animation.done;
    await Promise.resolve();
    expect(tracker.snapshot().size).toBe(0);
  });

  it('reveals a later linked row with its roll without re-hiding history', async () => {
    const tracker = createDiceChatReveal();
    const animation = deferred();
    tracker.observe([entry('live', { spellOf: { entryId: 'history' } })], [{ entryId: 'live', done: animation.done }]);
    tracker.observe([entry('later', { kind: 'inspiration_roll', entryOf: 'live' })], []);
    expect(tracker.snapshot()).toEqual(new Set(['live', 'later']));
    animation.finish();
    await animation.done;
    await Promise.resolve();
    expect(tracker.snapshot().size).toBe(0);
  });


  it('does not extend the original deadline when a new roll links to it', async () => {
    vi.useFakeTimers();
    try {
      const tracker = createDiceChatReveal(100);
      const a = deferred();
      const b = deferred();
      tracker.observe([entry('first')], [{ entryId: 'first', done: a.done }]);
      await vi.advanceTimersByTimeAsync(70);
      tracker.observe([entry('second', { entryOf: 'first' })], [{ entryId: 'second', done: b.done }]);
      await vi.advanceTimersByTimeAsync(30);
      expect(tracker.snapshot()).toEqual(new Set(['second']));
      await vi.advanceTimersByTimeAsync(70);
      expect(tracker.snapshot().size).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('fails open on timeout, failed animation and table cleanup', async () => {
    vi.useFakeTimers();
    try {
      const tracker = createDiceChatReveal(100);
      const stuck = deferred();
      tracker.observe([entry('stuck')], [{ entryId: 'stuck', done: stuck.done }]);
      await vi.advanceTimersByTimeAsync(100);
      expect(tracker.snapshot().size).toBe(0);

      const failed = deferred();
      tracker.observe([entry('failed')], [{ entryId: 'failed', done: failed.done }]);
      failed.fail();
      await vi.advanceTimersByTimeAsync(0);
      expect(tracker.snapshot().size).toBe(0);

      tracker.observe([entry('left')], [{ entryId: 'left', done: stuck.done }]);
      tracker.clear();
      expect(tracker.snapshot().size).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
