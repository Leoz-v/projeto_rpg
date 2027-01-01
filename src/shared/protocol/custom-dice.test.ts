import { describe, expect, it } from 'vitest';
import { ChatDiceFormulaSchema, CustomDiceTermSchema, CustomDiceTermsSchema, FormulaSchema, StyledChatDiceFormulaSchema, chatDiceParts } from './index';

describe('campaign dice validation', () => {
  it('restricts custom terms to the separate chat grammar', () => {
    for (const formula of ['1dw', '1d3+1dw-1', '1d100', '5', '1dw-1d4+2', '1d1', '2d7+1d37', '1d99']) {
      expect(ChatDiceFormulaSchema.safeParse(formula).success).toBe(true);
    }
    for (const formula of ['80dw+21d6', '1dww', '1d0', '1d07', '1d101', '1d1000', '1d-5', '1d2.5', '1df', '1dd', '1dc', '1dw+1.5', '1dw+1000000001', '1dw+']) {
      expect(ChatDiceFormulaSchema.safeParse(formula).success).toBe(false);
    }
    expect(FormulaSchema.safeParse('1dw').success).toBe(false);
  });

  it('accepts world tags only on explicit chat dice, without relaxing the dice limits', () => {
    const formula = '2d6[die:world:sun_1]-1d100[die:world:moon]+3';
    expect(StyledChatDiceFormulaSchema.safeParse(formula).success).toBe(true);
    expect(ChatDiceFormulaSchema.safeParse(formula).success).toBe(false);
    expect([...chatDiceParts(formula)]).toEqual([
      { count: 2, denomination: '6', sign: 1, worldDesign: 'sun_1' },
      { count: 1, denomination: '100', sign: -1, worldDesign: 'moon' },
      { flat: 3 },
    ]);
    expect(StyledChatDiceFormulaSchema.safeParse('1d7+1d6[die:world:sun]').success).toBe(true);
    for (const invalid of ['1dw[die:world:sun]', '1d7[die:world:sun]', '1d6[die:alice:sun]', '1d6[die:world:sun+1]', '1d6[die:world:]',
      '1d6[die:world:1sun]', '1d6[die:world:' + 'a'.repeat(25) + ']', '100d6[die:world:sun]+1d6']) {
      expect(StyledChatDiceFormulaSchema.safeParse(invalid).success).toBe(false);
    }
  });

  it('validates the supported physical shapes, score ranges and unique denominations', () => {
    const term = { denomination: 'w', label: 'Runas', values: [0, 1, 1, -3] };
    expect(CustomDiceTermSchema.safeParse(term).success).toBe(true);
    expect(CustomDiceTermSchema.safeParse({ ...term, values: [0, 1, 2] }).success).toBe(false);
    expect(CustomDiceTermSchema.safeParse({ ...term, values: [0, 0, 0, 1001] }).success).toBe(false);
    expect(CustomDiceTermsSchema.safeParse([term, term]).success).toBe(false);
  });
});
