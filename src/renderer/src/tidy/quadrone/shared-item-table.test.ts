import { describe, expect, it } from 'vitest';
import { matchesItem, sortItems, visibleItemColumns, type ItemColumn } from './components/TidyItemTable';
const columns: ItemColumn[] = [
  { key: 'quantity', label: 'Qtd', widthRems: 5, priority: 2 },
  { key: 'weight', label: 'Peso', widthRems: 5, priority: 1 },
];
describe('upstream column runtime and table filtering', () => {
  it('reserves the upstream 12.5rem primary width plus the row actions', () => {
    expect(visibleItemColumns(columns, 380, 16, 2).map(c => c.key)).toEqual(['quantity']);
    expect(visibleItemColumns(columns, 500, 16, 2)).toEqual(columns);
    expect(visibleItemColumns(columns, 240, 16, 2)).toEqual([]);
    expect(visibleItemColumns(columns, 0, 16, 2)).toEqual(columns);
  });
  it('uses the separate upstream 10rem primary width for activity tables', () => {
    const activityColumns: ItemColumn[] = [
      { key: 'uses', label: 'Usos', widthRems: 5, priority: 500 },
      { key: 'time', label: 'Tempo', widthRems: 5, priority: 400 },
      { key: 'formulas', label: 'Fórmula', widthRems: 5, priority: 300 },
    ];
    expect(visibleItemColumns(activityColumns, 480, 16, 4.6875, 10)).toEqual(activityColumns);
    expect(visibleItemColumns(activityColumns, 320, 16, 4.6875, 10).map(c => c.key)).toEqual(['uses']);
    expect(visibleItemColumns(activityColumns, 320, 16, 4.6875)).toEqual([]);
  });
  it('does not consume width for hidden columns', () => {
    const mixed: ItemColumn[] = [{key:'large',label:'Large',widthRems:10,priority:2},{key:'small',label:'Small',widthRems:3,priority:1}];
    expect(visibleItemColumns(mixed, 256, 16, 0).map(c => c.key)).toEqual(['small']);
  });
  it('sorts without mutating source data and searches origin and name', () => {
    const input = ['Z', 'A'];
    expect(sortItems(input, 'name', x => x)).toEqual(['A', 'Z']);
    expect(input).toEqual(['Z', 'A']);
    expect(matchesItem(' guerreiro ', 'Ataque', 'Guerreiro')).toBe(true);
    expect(matchesItem('mago', 'Ataque', 'Guerreiro')).toBe(false);
  });
});
