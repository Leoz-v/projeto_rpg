import { describe, expect, it } from 'vitest';
import { areaDurationSeconds, areaRestSeconds } from '../../src/engine/area-duration';

describe('area duration', () => {
  it('converts simple numeric durations to game seconds', () => {
    expect(areaDurationSeconds('1 round')).toBe(6);
    expect(areaDurationSeconds('1 minute')).toBe(60);
    expect(areaDurationSeconds('Concentration, up to 10 minutes')).toBe(600);
    expect(areaDurationSeconds('Concentration up to 10 minutes')).toBe(600);
    expect(areaDurationSeconds('5 seconds')).toBe(5);
    expect(areaDurationSeconds('8 hours')).toBe(28800);
  });
  it('uses the minimum game time for completed rests', () => {
    expect(areaRestSeconds('short')).toBe(3600);
    expect(areaRestSeconds('long')).toBe(28800);
  });
  it('leaves ambiguous, permanent and instantaneous durations manual', () => {
    for (const duration of ['Instantaneous', 'Until dispelled', '1 minute or until triggered', '0 rounds', '999999999999999999 days']) {
      expect(areaDurationSeconds(duration)).toBeUndefined();
    }
  });
});
