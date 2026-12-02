import { describe, expect, it } from 'vitest';
import { applyOwnUse, inspirationUseless, selfUseLabel } from '../../src/engine/inspiration';
import { hitDieHealing } from '../../src/engine/rest';
import { EffectSchema } from '../../src/schemas/effect';
import { derive } from './helpers';

/** Os itens na ficha e na defesa (nota 0116). */

describe('the sheet', () => {
  it('crit immunity, defense against a range and the Hit Die healing', () => {
    const sheet = derive({
      adjustments: [
        {
          id: 'a',
          name: 'Teste',
          effects: [
            { type: 'crit_immunity' },
            { type: 'defense_against', range: 'ranged', ac: 2 },
            { type: 'defense_against', range: 'ranged', resistance: true, weaponOnly: true },
            { type: 'hit_die_healing', double: true },
          ],
        },
      ],
    });
    expect(sheet.critImmunity).toBe(true);
    expect(sheet.defenseAgainst.map((d) => [d.range, d.ac, d.resistance, d.weaponOnly])).toEqual([
      ['ranged', 2, false, false],
      ['ranged', 0, true, true],
    ]);
    expect(sheet.hitDieHealing).toEqual({ double: true, maximum: false });
    expect(hitDieHealing(4, 3, true)).toBe(14);
    expect(hitDieHealing(1, -3, true)).toBe(2);
  });
});

describe('a self use paid with item charges that makes a save succeed', () => {
  it('only in saves, with exactly one way to pay', () => {
    const ring = { type: 'self_inspiration', id: 'ring', name: 'Ring', charges: 1, use: 'succeed', rolls: ['save'], ability: 'dex' };
    expect(EffectSchema.safeParse(ring).success).toBe(true);
    expect(EffectSchema.safeParse({ ...ring, rolls: ['attack'] }).success).toBe(false);
    expect(EffectSchema.safeParse({ ...ring, resource: 'x' }).success).toBe(false);
    expect(EffectSchema.safeParse({ ...ring, charges: undefined }).success).toBe(false);
  });

  it('does not change the d20 and is useless outside a save', () => {
    const use = { use: 'succeed' as const, bonus: 0 };
    expect(applyOwnUse({ mode: 'normal', natural: 3, total: 5 }, use, { roll: () => 20 })).toMatchObject({ total: 5, natural: 3, expression: '0' });
    expect(inspirationUseless({ steps: [], critical: false, fumble: false }, 'attack', 'succeed')).toBe('Só numa salvaguarda');
    expect(inspirationUseless({ steps: [], critical: false, fumble: false }, 'save', 'succeed')).toBeUndefined();
    expect(selfUseLabel({ name: 'Ring of Evasion', ...use })).toBe('Ring of Evasion (passa)');
  });
});
