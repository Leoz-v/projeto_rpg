import { describe, expect, it } from 'vitest';
import { type AttackRider, ridersOnHit } from '../../src/engine/attack-riders';
import { damageReactionProblem } from '../../src/engine/damage-reactions';
import { ItemUseSchema } from '../../src/schemas/item-use';

/** Os itens no ataque e nas reações (nota 0117). */

const source = { kind: 'item' as const, id: 'oathbow', name: 'Oathbow' };
const rider: AttackRider = { id: 'oathbow', name: 'Oathbow', dice: '3d6', types: ['piercing'], mode: 'auto', oncePerTurn: false, injured: false, natural20: false, sneak: false, forgoAdvantage: false, marked: 'oathbow', source };

describe('extra damage only against the marked target', () => {
  it('applies with the mark, not without it', () => {
    const on = ridersOnHit([rider], [], { target: { type: 'humanoid', injured: false, marks: ['oathbow'] }, natural: 12, used: new Set() });
    expect(on.applied.map((a) => a.rider.id)).toEqual(['oathbow']);
    const off = ridersOnHit([rider], [], { target: { type: 'humanoid', injured: false, marks: [] }, natural: 12, used: new Set() });
    expect(off.applied).toEqual([]);
  });
});

describe('a damage reaction only against ranged weapon attacks', () => {
  it('checks the range and the weapon', () => {
    const gloves = { name: 'Gloves', trigger: 'attack_hit' as const, attackRange: 'ranged' as const, weaponOnly: true };
    const parts = [{ type: 'piercing' as const, amount: 8, resisted: false, vulnerable: false }];
    expect(damageReactionProblem(gloves, { attackHit: true, parts, amount: 8, attackRange: 'ranged', weaponAttack: true })).toBeUndefined();
    expect(damageReactionProblem(gloves, { attackHit: true, parts, amount: 8, attackRange: 'melee', weaponAttack: true })).toBe('Gloves só vale num ataque à distância');
    expect(damageReactionProblem(gloves, { attackHit: true, parts, amount: 8, attackRange: 'ranged', weaponAttack: false })).toBe('Gloves só vale num ataque com arma');
  });
});

describe('the item attack part', () => {
  it('takes a fixed bonus or the sum of ability and proficiency, not both', () => {
    const use = (part: Record<string, unknown>) => ItemUseSchema.safeParse({ parts: [{ kind: 'attack', range: 'ranged', ...part }] }).success;
    expect(use({ bonus: 7, damage: [{ dice: '2d10', type: 'force' }], perCharge: true })).toBe(true);
    expect(use({ bonusFrom: [{ ability: 'dex' }, { proficiency: 1 }], onHitConditions: ['restrained'] })).toBe(true);
    expect(use({})).toBe(false);
    expect(use({ bonus: 7, bonusFrom: [{ ability: 'dex' }] })).toBe(false);
  });
});
