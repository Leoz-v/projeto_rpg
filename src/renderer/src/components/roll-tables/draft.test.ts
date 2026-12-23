import { describe, expect, it } from 'vitest';
import { checkDraft, draftRow, sameDraft, toDraft, withCited } from './draft';

const text = (value: string) => ({ kind: 'text' as const, text: value });

describe('roll table draft', () => {
  it('accepts a bare die, sorts the rows and warns about gaps without blocking', () => {
    const { table, errors, warnings } = checkDraft({ name: 'Clima', dice: 'D6', rows: [draftRow('5', '9', [text('b')]), draftRow('1', '3', [text('a')]), draftRow('10', '11', [text('c')])] });
    expect(errors.size).toBe(0);
    expect(table).toMatchObject({ dice: '1d6', rows: [{ min: 1 }, { min: 5 }, { min: 10 }] });
    expect(warnings).toEqual(['Sem resultado para: 4.', 'O dado nunca chega a: 10–11.']);
  });

  it('points each problem to its row', () => {
    const { table, errors } = checkDraft({ name: ' ', dice: '1d6', rows: [draftRow('1', '1', [text('')]), draftRow('', '3', [text('x')]), draftRow('4', '4', [{ kind: 'coins', coin: 'gp', amount: 'muito' }]), draftRow('5', '6', [{ kind: 'table', tableId: '', count: '1' }])] });
    expect(table).toBeUndefined();
    expect(Object.fromEntries(errors)).toEqual({ [-1]: 'Dê um nome à tabela.', 0: 'Preencha o resultado.', 1: 'Preencha a faixa com números.', 2: 'Quantidade inválida. Use um número ou dados, como 2d4+1.', 3: 'Escolha a tabela.' });
    expect(checkDraft({ name: 'x', dice: '1d6', rows: [draftRow('1', '3', [text('a')]), draftRow('3', '6', [text('b')])] }).errors.get(-1)).toMatch(/sobrepõem/);
    expect(checkDraft({ name: 'x', dice: '1d6', rows: [draftRow('3', '1', [text('a')])] }).errors.get(0)).toMatch(/começa depois/);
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
