import { describe, expect, it } from 'vitest';
import { MAX_RNG, rollActionDamage } from 'rules-engine';
import { recordedDiceTerms, withRecordedDamageTerms } from './damage-playback';

describe('recorded damage terms', () => {
  it('preserves each authored term after critical doubling, without including flat damage', () => {
    const rolls = [1, 2, 3, 4, 3, 4, 2, 3];
    const groups = rollActionDamage([{ dice: '1d6+1d6-1d4+20', type: 'fire' }, { dice: '1d8', type: 'cold' }], true, {
      roll: () => rolls.shift() ?? 0,
    }).map(withRecordedDamageTerms);
    expect(groups[0]).toMatchObject({ dice: '2d6+2d6-2d4+20', total: 23, diceTerms: [
      { count: 2, sides: 6, total: 3 }, { count: 2, sides: 6, total: 7 }, { count: 2, sides: 4, total: 7, sign: -1 },
    ] });
    expect(groups[1]).toMatchObject({ dice: '2d8', type: 'cold', total: 5, diceTerms: [{ count: 2, sides: 8, total: 5 }] });
  });

  it('does not invent terms for fixed, misaligned or unrecorded damage', () => {
    const [maximum] = rollActionDamage([{ dice: '2d6', type: 'fire' }], false, MAX_RNG).map(withRecordedDamageTerms);
    expect(maximum?.rolls).toEqual([{ sides: 6, value: 6, fixed: true }, { sides: 6, value: 6, fixed: true }]);
    expect(maximum?.diceTerms).toBeUndefined();
    expect(recordedDiceTerms('2d6', [{ sides: 6, value: 2 }])).toEqual({});
    expect(recordedDiceTerms('1d6', [{ sides: 4, value: 2 }])).toEqual({});
    expect(recordedDiceTerms('missing', [{ sides: 6, value: 2 }])).toEqual({});
  });
});
