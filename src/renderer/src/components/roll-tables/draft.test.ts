import { describe, expect, it } from 'vitest';
import type { Environment } from 'rules-engine/schemas';
import { checkDraft, type DraftTable, draftRow, sameDraft, tableMatches, toDraft, withCited } from './draft';

const draft = (part: Partial<DraftTable>): DraftTable => ({ name: 'x', dice: '1d6', rows: [draftRow('1', '6', [{ kind: 'text', text: 'a' }])], environments: [], minLevel: '', maxLevel: '', ...part });
const text = (value: string) => ({ kind: 'text' as const, text: value });

describe('roll table draft', () => {
  it('accepts a bare die, sorts the rows and warns about gaps without blocking', () => {
    const { table, errors, warnings } = checkDraft(draft({ name: 'Clima', dice: 'D6', rows: [draftRow('5', '9', [text('b')]), draftRow('1', '3', [text('a')]), draftRow('10', '11', [text('c')])] }));
    expect(errors.size).toBe(0);
    expect(table).toMatchObject({ dice: '1d6', rows: [{ min: 1 }, { min: 5 }, { min: 10 }] });
    expect(warnings).toEqual(['Sem resultado para: 4.', 'O dado nunca chega a: 10–11.']);
  });

  it('points each problem to its row', () => {
    const { table, errors } = checkDraft(draft({ name: ' ', rows: [draftRow('1', '1', [text('')]), draftRow('', '3', [text('x')]), draftRow('4', '4', [{ kind: 'coins', coin: 'gp', amount: 'muito' }]), draftRow('5', '6', [{ kind: 'table', tableId: '', count: '1' }])] }));
    expect(table).toBeUndefined();
    expect(Object.fromEntries(errors)).toEqual({ [-1]: 'Dê um nome à tabela.', 0: 'Preencha o resultado.', 1: 'Preencha a faixa com números.', 2: 'Quantidade inválida. Use um número ou dados, como 2d4+1.', 3: 'Escolha a tabela.' });
    expect(checkDraft(draft({ rows: [draftRow('1', '3', [text('a')]), draftRow('3', '6', [text('b')])] })).errors.get(-1)).toMatch(/sobrepõem/);
    expect(checkDraft(draft({ rows: [draftRow('3', '1', [text('a')])] })).errors.get(0)).toMatch(/começa depois/);
  });

  it('keeps environments and levels, filling a single level', () => {
    expect(checkDraft(draft({ environments: ['forest'], minLevel: '3' })).table).toMatchObject({ environments: ['forest'], levels: { min: 3, max: 3 } });
    expect(checkDraft(draft({})).table).not.toHaveProperty('levels');
    expect(checkDraft(draft({ minLevel: '5', maxLevel: '2' })).errors.get(-1)).toMatch(/Níveis/);
    expect(checkDraft(draft({ maxLevel: '21' })).errors.get(-1)).toMatch(/Níveis/);
  });

  it('filters by name, environment and level', () => {
    const table = (environments?: Environment[], levels?: { min: number; max: number }) => ({ name: 'Mata', dice: '1d4', rows: [], ...(environments ? { environments } : {}), ...(levels ? { levels } : {}) });
    expect(tableMatches(table(['forest'], { min: 1, max: 4 }), 'MAT', 'forest', 4)).toBe(true);
    expect(tableMatches(table(['forest'], { min: 1, max: 4 }), '', 'forest', 5)).toBe(false);
    expect(tableMatches(table(['forest']), '', 'desert', undefined)).toBe(false);
    expect(tableMatches(table(), '', 'forest', undefined)).toBe(false);
    expect(tableMatches(table(), '', '', 9)).toBe(true);
  });

  it('compares drafts by content', () => {
    const table = { name: 'A', dice: '1d4', rows: [{ min: 1, max: 4, results: [text('a')] }] };
    expect(sameDraft(toDraft(table), toDraft(table))).toBe(true);
    expect(sameDraft(toDraft(table), toDraft({ ...table, dice: '1d6' }))).toBe(false);
  });

  it('collects the tables a table cites, even in a loop', () => {
    const record = (id: string, ...cited: string[]) => ({ id, revision: 1, table: { name: id, dice: '1d4', rows: [{ min: 1, max: 4, results: cited.map((tableId) => ({ kind: 'table' as const, tableId, count: '1' })) }] } });
    expect(withCited('a', { a: record('a', 'b'), b: record('b', 'c', 'a'), c: record('c'), d: record('d') })).toEqual(['a', 'b', 'c']);
  });
});
