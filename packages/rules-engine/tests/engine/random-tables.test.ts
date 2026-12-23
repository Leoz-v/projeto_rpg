import { describe, expect, it } from 'vitest';
import { diceBounds, MAX_RANDOM_TABLE_ROLLS, type RandomTable, randomTableCoverage, RandomTableSchema, rolledCreatures, type Rng, rollRandomTable } from '../../src';

/** Devolve as faces na ordem pedida; depois da última, repete 1. */
const faces = (...values: number[]): Rng => ({ roll: () => values.shift() ?? 1 });
const SUB = '00000000-0000-4000-8000-000000000001';
const text = (value: string) => ({ kind: 'text' as const, text: value });

describe('random tables', () => {
  it('knows the lowest and highest total of the dice', () => {
    expect(diceBounds('1d100')).toEqual({ min: 1, max: 100 });
    expect(diceBounds('2d6+3')).toEqual({ min: 5, max: 15 });
    expect(diceBounds('1d8-1d4')).toEqual({ min: -3, max: 7 });
  });

  it('finds what no row covers and rows the dice never reach', () => {
    expect(randomTableCoverage('1d6', [{ min: 5, max: 5 }, { min: 1, max: 3 }])).toEqual({ gaps: [{ min: 4, max: 4 }, { min: 6, max: 6 }], unreachable: [] });
    expect(randomTableCoverage('2d4', [{ min: 1, max: 1 }, { min: 2, max: 9 }])).toEqual({ gaps: [], unreachable: [{ min: 1, max: 1 }] });
    expect(randomTableCoverage('1d4', [{ min: 1, max: 4 }, { min: 8, max: 9 }])).toEqual({ gaps: [], unreachable: [{ min: 8, max: 9 }] });
  });

  it('refuses overlapping rows, dice floods and tables without dice', () => {
    const table = (dice: string, ...ranges: [number, number][]) => RandomTableSchema.safeParse({ name: 'T', dice, rows: ranges.map(([min, max]) => ({ min, max, results: [text('x')] })) }).success;
    expect(table('1d6', [1, 3], [4, 6])).toBe(true);
    expect(table('1d6', [4, 6], [1, 4])).toBe(false);
    expect(table('1d6', [3, 1])).toBe(false);
    expect(table('999d6', [1, 3])).toBe(false);
    expect(table('0d6', [1, 3])).toBe(false);
    expect(table('5', [1, 5])).toBe(false);
  });

  it('rolls amounts, multiplied coins and another table', () => {
    const sub: RandomTable = { name: 'Gemas', dice: '1d4', rows: [{ min: 1, max: 4, results: [text('rubi')] }] };
    const table: RandomTable = { name: 'Covil', dice: '1d6', rows: [{ min: 1, max: 6, results: [
      { kind: 'creature', name: 'Wolf', monsterId: 'wolf', count: '2d4' },
      { kind: 'coins', coin: 'gp', amount: '1d6', times: 10 },
      { kind: 'table', tableId: SUB, count: '2' },
    ] }] };
    const rolled = rollRandomTable(table, (id) => (id === SUB ? sub : undefined), faces(5, 3, 4, 6, 2, 3));
    expect(rolled.roll.total).toBe(5);
    expect(rolled.results).toMatchObject([
      { kind: 'creature', monsterId: 'wolf', count: 7 }, { kind: 'coins', coin: 'gp', amount: 60 },
      { kind: 'table', roll: { name: 'Gemas', roll: { total: 2 } } }, { kind: 'table', roll: { roll: { total: 3 } } },
    ]);
  });

  it('adds up the known creatures of a roll, nested tables included', () => {
    const wolves = { kind: 'creature' as const, name: 'Wolf', monsterId: 'wolf', count: '2' };
    const sub: RandomTable = { name: 'S', dice: '1d4', rows: [{ min: 1, max: 4, results: [wolves, { kind: 'creature', name: 'Bicho', count: '3' }] }] };
    const table: RandomTable = { ...sub, rows: [{ min: 1, max: 4, results: [wolves, { kind: 'creature', name: 'Ogre', monsterId: 'ogre', count: '1' }, { kind: 'creature', name: 'Bat', monsterId: 'bat', count: '0' }, { kind: 'table', tableId: SUB, count: '2' }] }] };
    expect(rolledCreatures(rollRandomTable(table, () => sub, faces()))).toEqual([{ monsterId: 'wolf', count: 6 }, { monsterId: 'ogre', count: 1 }]);
  });

  it('answers with no result in a gap and for a table that is gone', () => {
    const table: RandomTable = { name: 'T', dice: '1d6', rows: [{ min: 1, max: 1, results: [{ kind: 'table', tableId: SUB, count: '1' }] }] };
    expect(rollRandomTable(table, () => undefined, faces(6))).toMatchObject({ results: [] });
    expect(rollRandomTable(table, () => undefined, faces(6)).row).toBeUndefined();
    expect(rollRandomTable(table, () => undefined, faces(1)).results).toEqual([{ kind: 'unrolled', reason: 'missing' }]);
  });

  it('stops a table that keeps rolling on itself', () => {
    let rolls = 0;
    const loop: RandomTable = { name: 'Laço', dice: '1d6', rows: [{ min: 1, max: 6, results: [{ kind: 'table', tableId: SUB, count: '20' }] }] };
    const rolled = rollRandomTable(loop, () => loop, { roll: () => { rolls += 1; return 1; } });
    expect(rolls).toBeLessThanOrEqual(MAX_RANDOM_TABLE_ROLLS);
    expect(JSON.stringify(rolled)).toContain('"limit"');
  });
});
