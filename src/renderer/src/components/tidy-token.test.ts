import { describe, expect, it } from 'vitest';
import { makeToken } from '../../../shared/protocol/test-fixtures';
import { toTidyNpcToken } from './tidy-token';

describe('Tidy NPC token bridge', () => {
  it('keeps separate HP and identity for tokens sharing one monster template', () => {
    const first = makeToken({ id: 'a', monsterId: 'goblin', hp: { max: 20, damage: 8, temp: 3 } });
    const second = makeToken({ id: 'b', monsterId: 'goblin', hp: { max: 7, damage: 0, temp: 0 } });
    expect(toTidyNpcToken(first)).toMatchObject({ id: 'a', hp: { max: 20, damage: 8, current: 12, temp: 3 } });
    expect(toTidyNpcToken(second)).toMatchObject({ id: 'b', hp: { max: 7, damage: 0, current: 7, temp: 0 } });
    expect(first.hp).toEqual({ max: 20, damage: 8, temp: 3 });
  });

  it('does not invent current HP when the host redacts it', () => {
    expect(toTidyNpcToken(makeToken({ hp: null })).hp).toBeUndefined();
  });
});
