import { describe, expect, it, vi } from 'vitest';
import { addDice, criticalDice, maxDice, maximumDiceRng, rerollDamageDice, rollActionDamage, rollDice } from '../src';
import { DiceSchema, SpellAmountSchema, SpellDamageSchema } from '../src/schemas';

const values = [0, -2, 8, -2];
describe('campaign damage dice', () => {
  it('preserves custom terms during spell scaling and criticals, without admitting them as table dice', () => {
    expect(DiceSchema.safeParse('1dw').success).toBe(false);
    expect(SpellDamageSchema.safeParse({ dice: '1dw+2', perSlot: '1dw', type: 'force' }).success).toBe(true);
    expect(SpellDamageSchema.safeParse({ dice: '100000dw', type: 'force' }).success).toBe(false);
    expect(addDice('1dw+1d4+2', '1dw', 2)).toBe('3dw+1d4+2');
    expect(criticalDice('1dw+1d4+2')).toBe('2dw+2d4+2');
    const physical = vi.fn(() => 2);
    const rng = { roll: physical, customFaces: (key: string) => key === 'w' ? values : [] };
    const rolled = rollActionDamage([{ dice: '1dw+1d4+6', type: 'force' }], true, rng)[0];
    expect(rolled).toMatchObject({ dice: '2dw+2d4+6', total: 6, rolls: [
      { sides: 4, value: 2, custom: { score: -2, values } }, { sides: 4, value: 2, custom: { score: -2, values } },
      { sides: 4, value: 2 }, { sides: 4, value: 2 },
    ] });
    expect(rollDice('1dw', maximumDiceRng(rng))).toMatchObject({ total: 8, rolls: [{ value: 3, fixed: true }] });
    physical.mockClear();
    expect(() => rollDice('1d4+1dw', { roll: physical })).toThrow('dw');
    expect(physical).not.toHaveBeenCalled();
  });

  it('maximizes campaign healing by score rather than face index, including subtraction', () => {
    expect(SpellAmountSchema.safeParse({ dice: '1dw+2', perSlot: '1dw' }).success).toBe(true);
    expect(DiceSchema.safeParse('1dw').success).toBe(false);
    expect(maxDice('1dw+2')).toBe('1dw+2');
    expect(maxDice('1dw+2', { customFaces: () => values })).toBe('10');
    expect(maxDice('4-1dw', { customFaces: () => values })).toBe('6');
    expect(maxDice('1dw-1dw+2', { customFaces: () => values })).toBe('12');
    expect(maxDice('2d8+3')).toBe('19');
  });

  it('rerolls using the original face map, even after the campaign die changes', () => {
    const initial = rollActionDamage([{ dice: '1d4-1dw+8', type: 'force' }], false, { roll: () => 2, customFaces: () => values });
    const replay = rerollDamageDice(initial, [{ group: 0, die: 1 }], { roll: () => 3, customFaces: () => [99, 99, 99, 99] });
    expect(replay).toMatchObject({ ok: true,
      groups: [{ total: 2, rolls: [{ value: 2 }, { value: 3, custom: { score: 8, values } }] }],
      rerolled: [{ before: 2, after: 3, beforeScore: -2, custom: { score: 8, values } }],
    });
    expect(initial[0]?.total).toBe(12);
  });
});
