import { describe, expect, it } from 'vitest';
import { mountMovementCost, mountProblem, underwaterAttack } from '../../src';

/** Combate montado e subaquático (nota 0136). */

describe('mounted and underwater combat (note 0136)', () => {
  it('needs a mount at least one size larger, and mounting costs half the Speed', () => {
    expect(mountProblem('medium', 'large')).toBeUndefined();
    expect(mountProblem('small', 'medium')).toBeUndefined();
    expect(mountProblem('medium', 'medium')).toBe('A montaria precisa ser pelo menos um tamanho maior que quem monta');
    expect(mountMovementCost(30)).toBe(15);
    expect(mountMovementCost(25)).toBe(12);
  });

  it('impedes melee weapons without a Swim Speed unless they pierce, and ranged weapons by the normal range', () => {
    expect(underwaterAttack({ kind: 'melee', swims: false, damageType: 'slashing' })).toEqual({ disadvantage: "Debaixo d'água: arma corpo a corpo sem deslocamento de natação" });
    expect(underwaterAttack({ kind: 'melee', swims: false, damageType: 'piercing' })).toEqual({});
    expect(underwaterAttack({ kind: 'melee', swims: true, damageType: 'bludgeoning' })).toEqual({});
    expect(underwaterAttack({ kind: 'ranged', swims: true, distanceFeet: 80, normalRange: 80 })).toEqual({ disadvantage: "Debaixo d'água: ataque à distância" });
    expect(underwaterAttack({ kind: 'ranged', swims: true, distanceFeet: 85, normalRange: 80 })).toEqual({ miss: "Debaixo d'água: alvo além do alcance normal" });
  });
});
