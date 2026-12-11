import { describe, expect, it } from 'vitest';
import { savingThrowReadingOrder } from './components/SavingThrowsCard';

describe('responsive saving-throw order', () => {
  it('follows visual pairs in DOM order so the one-column list and Tab sequence agree', () => {
    const base = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
    expect(savingThrowReadingOrder(base)).toEqual(['str', 'int', 'dex', 'wis', 'con', 'cha']);
    expect(base).toEqual(['str', 'dex', 'con', 'int', 'wis', 'cha']);
  });

  it('keeps a trailing unmatched save and handles empty lists', () => {
    expect(savingThrowReadingOrder(['a', 'b', 'c', 'd', 'e'])).toEqual(['a', 'c', 'b', 'd', 'e']);
    expect(savingThrowReadingOrder(['a'])).toEqual(['a']);
    expect(savingThrowReadingOrder([])).toEqual([]);
  });
});
