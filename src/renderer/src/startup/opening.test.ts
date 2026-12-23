import { describe, expect, it, vi } from 'vitest';
import { Opening, type OpeningStage, type OpeningView, stageSpans, type TimeStore } from './opening';

function memory(times: Record<string, number> = {}): TimeStore & { times: Record<string, number> } {
  const store = { times, read: () => store.times, write: (next: Record<string, number>) => { store.times = next; } };
  return store;
}

function fakeView() {
  const calls: { from: number; to: number; ms: number }[] = [];
  const fail = vi.fn();
  const view: OpeningView = { progress: (from, to, ms) => { calls.push({ from, to, ms }); return Promise.resolve(); }, fail };
  return { calls, fail, view };
}

const stage = (id: string, expectedMs: number, load: OpeningStage['load'] = () => Promise.resolve()): OpeningStage => ({ id, expectedMs, load });

describe('opening progress', () => {
  it('gives each stage the share it took last time, and never finishes a stage early', () => {
    const spans = stageSpans([stage('a', 100), stage('b', 100)], { b: 300 });
    expect(spans[0]).toEqual({ from: 0, to: 0.225, ms: 100 });
    expect(spans[1]?.from).toBe(0.25);
    expect(spans[1]?.ms).toBe(300);
    expect(spans[1]?.to).toBeLessThan(1);
  });

  it('runs the stages in order, once, and remembers how long each took', async () => {
    let clock = 0;
    const order: string[] = [];
    const work = (id: string, ms: number) => stage(id, 10, () => { order.push(id); clock += ms; return Promise.resolve(); });
    const store = memory();
    const opening = new Opening([work('a', 40), work('b', 120)], store, () => clock);
    const { view, calls } = fakeView();
    await opening.attach(view);
    await Promise.all([opening.run(), opening.run()]);
    expect(order).toEqual(['a', 'b']);
    expect(store.times).toEqual({ a: 40, b: 120 });
    const starts = calls.map((c) => c.from);
    expect(starts).toEqual([...starts].sort((x, y) => x - y));
  });

  it('shows a bar that opens midway where the work already is', async () => {
    let clock = 0;
    const slow = new Opening([stage('b', 100, () => new Promise<void>(() => {}))], memory(), () => clock);
    void slow.run();
    await Promise.resolve();
    clock = 50;
    const { view, calls } = fakeView();
    await slow.attach(view);
    expect(calls[0]).toEqual({ from: 0.45, to: 0.9, ms: 50 });
  });

  it('reports a failure and retries only the stage that failed', async () => {
    const first = vi.fn(() => Promise.resolve());
    const second = vi.fn(() => Promise.resolve()).mockRejectedValueOnce(new Error('broken'));
    const opening = new Opening([stage('a', 10, first), stage('b', 10, second)], memory());
    const { fail, view } = fakeView();
    await opening.attach(view);
    await expect(opening.run()).rejects.toThrow('broken');
    expect(fail).toHaveBeenCalledOnce();
    await opening.run();
    expect(first).toHaveBeenCalledOnce();
    expect(second).toHaveBeenCalledTimes(2);
  });
});
