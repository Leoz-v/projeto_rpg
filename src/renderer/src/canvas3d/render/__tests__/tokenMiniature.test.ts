import { describe, expect, it } from 'vitest';
import { fitMiniature, pickClip } from '../tokenMiniature';

describe('token miniature', () => {
  it('finds the clips by the usual names', () => {
    const names = ['attack', 'idle', 'walk'];
    expect(pickClip(names, 'idle')).toBe('idle');
    expect(pickClip(names, 'walk')).toBe('walk');
    expect(pickClip(['Armature|WalkCycle', 'Goblin_Idle01'], 'idle')).toBe('Goblin_Idle01');
    expect(pickClip(['CharacterArmature|Run', 'CharacterArmature|Walk'], 'walk')).toBe('CharacterArmature|Walk');
  });

  it('does not mistake part of a word, and uses a single unnamed clip while resting', () => {
    expect(pickClip(['trunk_swing', 'removed'], 'walk')).toBeUndefined();
    expect(pickClip(['Take 001'], 'idle')).toBe('Take 001');
    expect(pickClip(['Take 001'], 'walk')).toBeUndefined();
    expect(pickClip(['walk'], 'idle')).toBeUndefined();
    expect(pickClip([], 'idle')).toBeUndefined();
  });

  it('fits any unit to the token base, by height or by footprint', () => {
    expect(fitMiniature({ x: 0.7, y: 1.8, z: 0.4 }, 1.5)).toBeCloseTo(1);
    expect(fitMiniature({ x: 70, y: 180, z: 40 }, 1.5)).toBeCloseTo(0.01);
    expect(fitMiniature({ x: 4, y: 1, z: 2 }, 3) * 4).toBeCloseTo(2.85);
    expect(fitMiniature({ x: 0, y: 0, z: 0 }, 1.5)).toBe(1);
  });
});
