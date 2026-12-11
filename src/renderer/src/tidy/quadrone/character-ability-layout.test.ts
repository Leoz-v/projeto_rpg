import { describe, expect, it } from 'vitest';
import { characterAbilityLayout } from './components/character-ability-layout';

describe('Quadrone character header responsive ability badges', () => {
  it('matches upstream width thresholds for six abilities', () => {
    expect(characterAbilityLayout(41.49, 6)).toBe('abilities-size-compact');
    expect(characterAbilityLayout(41.5, 6)).toBe('abilities-size-small');
    expect(characterAbilityLayout(44.49, 6)).toBe('abilities-size-small');
    expect(characterAbilityLayout(44.5, 6)).toBe('');
  });

  it('accounts for additional abilities and ignores unavailable measurements', () => {
    expect(characterAbilityLayout(44.5, 7)).toBe('abilities-size-compact');
    expect(characterAbilityLayout(48.5, 7)).toBe('');
    expect(characterAbilityLayout(0, 6)).toBe('');
    expect(characterAbilityLayout(NaN, 6)).toBe('');
  });
});
