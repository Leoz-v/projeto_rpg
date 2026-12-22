import { describe, expect, it } from 'vitest';
import { type FollowState, followMarks, resolveTarget } from './marked-targets';

describe('marked targets', () => {
  it('uses the first marked token until the form has its own choice', () => {
    expect(resolveTarget(null, ['b', 'a'], ['a', 'b'])).toBe('b');
    expect(resolveTarget('a', ['b'], ['a', 'b'])).toBe('a');
    expect(resolveTarget(null, [], ['a'])).toBe('');
  });

  it('keeps an explicit "no target" and drops a choice that left the map', () => {
    expect(resolveTarget('', ['b'], ['a', 'b'])).toBe('');
    expect(resolveTarget('gone', ['b'], ['a', 'b'])).toBe('b');
    expect(resolveTarget('gone', [], ['a', 'b'])).toBe('');
  });

  it('lets a new mark replace the choice, but not clearing the marks', () => {
    const chosen: FollowState<string> = { marks: 'a', choice: 'c' };
    expect(followMarks(chosen, ['a'])).toBe(chosen);
    expect(followMarks(chosen, ['b'])).toEqual({ marks: 'b', choice: null });
    const cleared = followMarks(chosen, []);
    expect(cleared).toEqual({ marks: '', choice: 'c' });
    // Marcar de novo o mesmo token também é uma marcação nova.
    expect(followMarks(cleared, ['a'])).toEqual({ marks: 'a', choice: null });
  });
});
