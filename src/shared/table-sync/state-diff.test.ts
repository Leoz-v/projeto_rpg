import { describe, expect, it } from 'vitest';
import { applyPatch, PatchOpSchema } from '../protocol';
import { diffState } from './state-diff';

/** O resultado aplicado do outro lado do IPC, com objetos novos. */
const through = <T extends object>(before: T, after: T): T => applyPatch(structuredClone(before), structuredClone(diffState(before, after)));

describe('diffState', () => {
  it('sends nothing for the same content, even in new objects', () => {
    const state = { tokens: { a: { x: 1, tags: ['p'] } }, chat: [{ id: 1 }] };
    expect(diffState(state, state)).toEqual([]);
    expect(diffState(state, structuredClone(state))).toEqual([]);
  });

  it('points at the changed field only', () => {
    const before = { tokens: { 'a/b': { x: 1, y: 2 }, c: { x: 3 } } };
    const after = { tokens: { ...before.tokens, 'a/b': { x: 5, y: 2 } } };
    expect(diffState(before, after)).toEqual([{ op: 'replace', path: '/tokens/a~1b/x', value: 5 }]);
  });

  it('slides the chat window instead of sending it again', () => {
    const chat = Array.from({ length: 200 }, (_, id) => ({ id, text: 'x' }));
    const before = { chat };
    const after = { chat: [...chat.slice(2), { id: 200, text: 'x' }, { id: 201, text: 'x' }] };
    expect(diffState(before, after)).toHaveLength(4);
    expect(through(before, after)).toEqual(after);
  });

  it('keeps the key order the lists depend on', () => {
    const before = { tokens: { a: 1, b: 2 } };
    const after = { tokens: { b: 2, a: 1 } };
    expect(Object.keys(through(before, after).tokens)).toEqual(['b', 'a']);
  });

  it('reproduces random edits exactly', () => {
    let seed = 7;
    const next = (n: number): number => { seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648; return Math.floor((seed / 2_147_483_648) * n); };
    const value = (depth: number): unknown => {
      const kind = depth > 3 ? next(4) : next(7);
      if (kind === 0) return null;
      if (kind === 1) return next(5);
      if (kind === 2) return `s${next(5)}`;
      if (kind === 3) return next(2) === 0 ? undefined : true;
      if (kind === 4) return Array.from({ length: next(5) }, () => value(depth + 1));
      return Object.fromEntries(Array.from({ length: next(5) }, () => [`k${next(8)}/~`, value(depth + 1)]));
    };
    const edit = (node: unknown, depth: number): unknown => {
      if (next(4) === 0) return value(depth);
      if (Array.isArray(node)) {
        const items: unknown[] = node.flatMap((item: unknown) => (next(5) === 0 ? [] : [next(3) === 0 ? edit(item, depth + 1) : item]));
        return next(2) === 0 ? [...items, value(depth + 1)] : items;
      }
      if (typeof node !== 'object' || node === null) return node;
      const entries = Object.entries(node).flatMap(([k, v]: [string, unknown]) => (next(5) === 0 ? [] : [[k, next(3) === 0 ? edit(v, depth + 1) : v]]));
      return { ...Object.fromEntries(entries), ...(next(2) === 0 ? { [`n${next(4)}`]: value(depth + 1) } : {}) };
    };
    let state: { d: unknown } = { d: value(0) };
    for (let i = 0; i < 3_000; i++) {
      const after = { d: i % 50 === 0 ? value(0) : edit(state.d, 0) };
      const ops = diffState(state, after);
      for (const op of ops) expect(PatchOpSchema.safeParse(op).success).toBe(true);
      const result = through(state, after);
      expect(result).toStrictEqual(after);
      expect(JSON.stringify(result)).toBe(JSON.stringify(after));
      state = after;
    }
  });
});
