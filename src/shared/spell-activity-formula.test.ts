import { describe, expect, it } from 'vitest';
import { spellActivityFormula } from './spell-activity-formula';
describe('spell activity formula projection', () => {
  it('shows declared damage and healing without evaluating a cast', () => {
    expect(spellActivityFormula({damage:[{dice:'2d6'},{dice:'1d4',addModifier:true}]})).toBe('2d6 / 1d4 + mod.');
    expect(spellActivityFormula({healing:{dice:'2d8',addModifier:true}})).toBe('2d8 + mod.');
    expect(spellActivityFormula({healing:'full'})).toBe('PV máximos');
    expect(spellActivityFormula({kind:'buff',effects:[]})).toBeUndefined();
    expect(spellActivityFormula({damage:[null,{}]})).toBeUndefined();
  });
});
