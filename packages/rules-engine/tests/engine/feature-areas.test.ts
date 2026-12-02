import { describe, expect, it } from 'vitest';
import { EffectSchema } from '../../src/schemas/effect';
import { derive } from './helpers';

/** As áreas das características (nota 0113). */

describe('ally auras', () => {
  it('join by id: the largest radius, the effects added up, the numbers of the owner', () => {
    const sheet = derive({
      adjustments: [
        {
          id: 'a',
          name: 'Teste',
          effects: [
            { type: 'ally_aura', id: 'aura_of_protection', radius: 10, effects: [{ type: 'flat_bonus', target: 'save.all', value: { ability: 'cha', min: 1 } }] },
            { type: 'ally_aura', id: 'aura_of_protection', effects: [{ type: 'immunity', condition: 'frightened' }] },
            { type: 'ally_aura', id: 'aura_of_protection', radius: 30 },
            { type: 'ally_aura', id: 'aura_of_protection', enemyTurnStart: { bonus: [{ ability: 'cha' }, { proficiency: 1 }], type: 'radiant' } },
          ],
        },
      ],
    });
    // Guerreiro anão de referência: CAR 10 (+0, mínimo 1 no bônus), proficiência +2.
    expect(sheet.allyAuras).toHaveLength(1);
    expect(sheet.allyAuras[0]).toMatchObject({
      id: 'aura_of_protection',
      radius: 30,
      effects: [{ type: 'flat_bonus', target: 'save.all', value: 1 }, { type: 'immunity', condition: 'frightened' }],
      enemyTurnStart: { amount: 2, type: 'radiant' },
    });
  });

  it('an aura without a radius from any source does not count', () => {
    const sheet = derive({ adjustments: [{ id: 'a', name: 'Teste', effects: [{ type: 'ally_aura', id: 'x', effects: [{ type: 'immunity', condition: 'charmed' }] }] }] });
    expect(sheet.allyAuras).toEqual([]);
  });
});

describe('the other area features', () => {
  it('Sculpt Spells on the sheet; the chosen heal and the feature area in the data', () => {
    const sheet = derive({ adjustments: [{ id: 'a', name: 'Teste', effects: [{ type: 'sculpt_spells', spell: { school: 'evocation' } }] }] });
    expect(sheet.sculptSpells).toMatchObject({ name: 'Teste', spell: { school: 'evocation' } });
    const use = (extra: Record<string, unknown>) => EffectSchema.safeParse({ type: 'feature_use', id: 'x', name: 'X', parts: [{ kind: 'heal', dice: '2d6', chosen: true }], ...extra }).success;
    expect(use({})).toBe(true);
    expect(use({ area: { shape: 'cube', size: 15, origin: 'point' }, areaAllies: { resistancesFrom: 'circle_of_the_land', reminder: 'meia cobertura' } })).toBe(true);
  });
});
