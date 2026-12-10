import { describe, expect, it } from 'vitest';
import { affordableUseCharges, sharedActivityUses } from './activity-resources';

describe('activity resource presentation', () => {
  it('offers only costs that can be paid, including fixed and zero costs', () => {
    expect(affordableUseCharges(1, 3, 2)).toEqual([1, 2]);
    expect(affordableUseCharges(2, undefined, 2)).toEqual([2]);
    expect(affordableUseCharges(2, undefined, 1)).toEqual([]);
    expect(affordableUseCharges(0, undefined, 0)).toEqual([0]);
    expect(affordableUseCharges(1, 3, 0)).toEqual([]);
  });
  it('rejects invalid or unsupported costs', () => {
    expect(affordableUseCharges(undefined, 3, 2)).toEqual([]);
    expect(affordableUseCharges(3, 1, 10)).toEqual([]);
    expect(affordableUseCharges(1, 11, 20)).toEqual([]);
    expect(affordableUseCharges(1, 3, 1.5)).toEqual([]);
  });
  it('describes dawn recharge without calculating it', () => {
    expect(sharedActivityUses({ available: 0, max: 7, regain: '1d6+1' })).toEqual({ available: 0, max: 7, scope: 'item', recovery: 'Amanhecer: 1d6+1' });
    expect(sharedActivityUses({ available: 1, max: 1 })).toEqual({ available: 1, max: 1, scope: 'item' });
  });
});
