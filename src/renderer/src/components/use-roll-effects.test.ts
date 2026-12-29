import { describe, expect, it } from 'vitest';
import type { ChatEntry } from '../../../shared/protocol';
import { rollEffect } from './use-roll-effects';

const effect = (fields: Partial<ChatEntry>) => rollEffect(fields as ChatEntry);

describe('live dice effects', () => {
  it('uses the kept face, independently of the modified total and discarded dice', () => {
    expect(effect({ kind: 'attack_roll', dice: [1, 20], natural: 20, total: 25 })).toBe('gold');
    expect(effect({ kind: 'd20_roll', dice: [20, 1], natural: 1, total: 7 })).toBe('fumble');
    expect(effect({ kind: 'npc_d20_roll', dice: [20, 16], natural: 16, total: 20 })).toBeUndefined();
    expect(effect({ kind: 'attack_roll', natural: 19, critical: true })).toBe('gold');
  });

  it('does not infer a verdict for ambiguous pools, other dice or hidden rolls', () => {
    const twenty = { sides: 20, value: 20 };
    expect(effect({ kind: 'roll', rolls: [twenty] })).toBe('gold');
    expect(effect({ kind: 'roll', rolls: [twenty, { sides: 20, value: 1 }] })).toBeUndefined();
    expect(effect({ kind: 'roll', rolls: [{ sides: 6, value: 1 }] })).toBeUndefined();
    expect(effect({ kind: 'hidden_roll' })).toBeUndefined();
  });

  it('uses the host verdict for damage, concentration and death saves', () => {
    expect(effect({ kind: 'damage_roll', critical: true })).toBe('steel');
    expect(effect({ kind: 'damage_roll', critical: false })).toBeUndefined();
    expect(effect({ kind: 'concentration_save', success: true })).toBe('save');
    expect(effect({ kind: 'concentration_save', success: false })).toBeUndefined();
    expect(effect({ kind: 'death_save', outcome: 'revived' })).toBe('life');
    expect(effect({ kind: 'death_save', outcome: 'two_failures' })).toBe('death');
  });
});
