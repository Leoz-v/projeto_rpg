import { describe, expect, it } from 'vitest';
import { journalSelection } from './journal-selection';

describe('authorized journal page selection', () => {
  const entries = [{id: 'a'}, {id: 'b'}, {id: 'c'}];
  it('navigates within the current ordered list', () => {
    expect(journalSelection(entries, 'b')).toEqual({ active: entries[1], previous: entries[0], next: entries[2] });
    expect(journalSelection(entries, 'c').next).toBeUndefined();
  });
  it('does not show a selected page outside the current search or visible list', () => {
    expect(journalSelection([entries[2]!], 'a')).toEqual({ active: entries[2], previous: undefined, next: undefined });
    expect(journalSelection([], 'a')).toEqual({ active: undefined, previous: undefined, next: undefined });
  });
});
