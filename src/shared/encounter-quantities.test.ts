import { describe, expect, it } from 'vitest';
import { encounterQuantityBounds } from './encounter-quantities';
import { EncounterBlueprintSchema } from './protocol';

describe('encounter quantity formulas', () => {
  it('normalizes numeric dice and computes exact signed bounds', () => {
    expect(encounterQuantityBounds(' 2D4 + d6 - 1 ')).toEqual({ formula: '2d4+1d6-1', min: 2, max: 13 });
    expect(encounterQuantityBounds('1d8-1')).toEqual({ formula: '1d8-1', min: 0, max: 7 });
    expect(encounterQuantityBounds('10-1d6')).toEqual({ formula: '10-1d6', min: 4, max: 9 });
  });
  it.each(['1d100', '99999d6', '1d4-5', '0d6+1', '1da', '1d6*2', '2', '1d6+999999-999999', '1d6-1d6'])('rejects unsafe or unbounded expression %s', formula => {
    expect(encounterQuantityBounds(formula)).toBeUndefined();
  });
  it('requires the exact formula bounds, valid slot count and preview count', () => {
    const row = { monsterId: 'goblin_warrior', min: 1, quantityFormula: '1d3', positions: Array.from({length: 3}, (_, i) => ({x: i * 100, y: 0})), equipment: [] };
    const variant = { name: 'Normal', loot: [], enemies: [row], rolledQuantities: [2] };
    const valid = (v: unknown) => EncounterBlueprintSchema.safeParse({ variants: [v] }).success;
    expect(valid(variant)).toBe(true);
    expect(valid({ ...variant, rolledQuantities: [4] })).toBe(false);
    expect(valid({ ...variant, rolledQuantities: [] })).toBe(false);
    expect(valid({ ...variant, enemies: [{...row, min: 0}] })).toBe(false);
    expect(valid({ ...variant, enemies: [{...row, positions: row.positions.slice(0,2)}] })).toBe(false);
  });
});
