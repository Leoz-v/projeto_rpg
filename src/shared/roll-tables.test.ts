import { randomUUID } from 'node:crypto';
import type { RandomTable, RandomTableResult } from 'rules-engine/schemas';
import { describe, expect, it } from 'vitest';
import { buildRollTableFile, readRollTableFile, type RollTableRecord } from './roll-tables';

const [A, B] = [randomUUID(), randomUUID()];
const table = (name: string, ...results: RandomTableResult[]): RandomTable => ({ name, dice: '1d4', rows: [{ min: 1, max: 4, results }] });
const record = (id: string, value: RandomTable): RollTableRecord => ({ id, revision: 3, table: value });
const text = { kind: 'text' as const, text: 'Nada' };
const file = (...records: RollTableRecord[]) => buildRollTableFile(records, '1.0.0', new Date(0));

describe('roll table file', () => {
  it('round-trips the tables and the links between them', () => {
    const source = [record(A, table('Covil', { kind: 'table', tableId: B, count: '2' })), record(B, table('Gemas', text))];
    expect(readRollTableFile(file(...source), 'tabelas.json')).toEqual({ fileName: 'tabelas.json', problems: [], tables: source.map(({ id, table: value }) => ({ ref: id, table: value })) });
  });

  it('turns a link to a table that did not come into text, and says so', () => {
    const read = readRollTableFile(file(record(A, table('Covil', { kind: 'table', tableId: B, count: '2' }))), 'x');
    expect(read.tables[0]?.table.rows[0]?.results).toEqual([{ kind: 'text', text: expect.stringContaining('outra tabela') as string }]);
    expect(read.problems).toEqual([expect.stringContaining('Covil')]);
  });

  it('leaves invalid tables out and refuses other files', () => {
    const json = JSON.parse(file(record(A, table('Boa', text)), record(B, table('Ruim', text)))) as { version: number; tables: { table: { dice: string } }[] };
    expect(readRollTableFile(JSON.stringify({ ...json, version: 1 }), 'x').tables).toHaveLength(2);
    const bad = json.tables[1];
    if (bad) bad.table.dice = '9999d100';
    const read = readRollTableFile(JSON.stringify(json), 'x');
    expect(read.tables.map((each) => each.table.name)).toEqual(['Boa']);
    expect(read.problems).toHaveLength(1);
    expect(() => readRollTableFile('{', 'x')).toThrow(/JSON/);
    expect(() => readRollTableFile('{"format":"vtt-homebrew"}', 'x')).toThrow(/tabelas exportadas/);
    expect(() => readRollTableFile(JSON.stringify({ ...json, version: 3 }), 'x')).toThrow(/mais nova/);
  });
});
