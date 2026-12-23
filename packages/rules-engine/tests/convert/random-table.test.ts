import { describe, expect, it } from 'vitest';
import { convertRandomTable } from '../../src/convert';

const GEMS = '00000000-0000-4000-8000-000000000001';
const lookups = {
  creatures: [{ id: 'wolf', name: 'Wolf' }, { id: 'goblin_warrior', name: 'Goblin Warrior' }, { id: 'ogre', name: 'Ogre' }],
  items: [{ id: 'potion_of_healing', name: 'Potions of Healing' }, { id: 'rope', name: 'Rope' }],
  tables: [{ id: GEMS, name: 'Gemas' }],
};
const convert = (text: string) => convertRandomTable(text, lookups);
const results = (text: string) => convert(`1 ${text}\n2 nada`).table?.rows[0]?.results;

describe('convertRandomTable', () => {
  it('reads a percentile table with its title, header, wrapped lines and 00', () => {
    const { table, problems } = convert('Floresta sombria\nd100  Encontro\n01–05 2d4 Goblin Warriors\n06-95 Uma névoa fria cobre\n3 árvores caídas\n96–00 1 Ogre');
    expect(problems).toEqual([]);
    expect(table).toEqual({ name: 'Floresta sombria', dice: '1d100', rows: [
      { min: 1, max: 5, results: [{ kind: 'creature', name: 'Goblin Warrior', monsterId: 'goblin_warrior', count: '2d4' }] },
      { min: 6, max: 95, results: [{ kind: 'text', text: 'Uma névoa fria cobre 3 árvores caídas' }] },
      { min: 96, max: 100, results: [{ kind: 'creature', name: 'Ogre', monsterId: 'ogre', count: '1' }] },
    ] });
  });

  it('reads tabs and Markdown, with the name beside the dice', () => {
    expect(convert('Clima (1d4)\n1\tSol\n2–4\tChuva').table).toMatchObject({ name: 'Clima', dice: '1d4', rows: [{ min: 1, max: 1 }, { min: 2, max: 4 }] });
    expect(convert('| 2d6 | Achado |\n|---|---|\n| 2-7 | Rope |\n| 8-12 | Nada |').table).toMatchObject({ name: 'Achado', dice: '2d6', rows: [{ results: [{ kind: 'item', itemId: 'rope' }] }, {}] });
  });

  it('suggests creatures, items, coins and tables only when every part is known', () => {
    expect(results('1d6 + 2 wolves and an ogre')).toEqual([
      { kind: 'creature', name: 'Wolf', monsterId: 'wolf', count: '1d6+2' }, { kind: 'creature', name: 'Ogre', monsterId: 'ogre', count: '1' }]);
    expect(results('2d6 × 10 GP, d4 Potions of Healing')).toEqual([
      { kind: 'coins', coin: 'gp', amount: '2d6', times: 10 }, { kind: 'item', name: 'Potions of Healing', itemId: 'potion_of_healing', count: '1d4' }]);
    expect(results('a Potion of Healing')).toMatchObject([{ kind: 'item', itemId: 'potion_of_healing', count: '1' }]);
    expect(results('2 Gemas')).toEqual([{ kind: 'table', tableId: GEMS, count: '2' }]);
    expect(results('2 wolves and a grumpy hermit')).toEqual([{ kind: 'text', text: '2 wolves and a grumpy hermit' }]);
  });

  it('reads big coin piles and tells PP in Portuguese from platinum', () => {
    expect(results('5,000 gp')).toEqual([{ kind: 'coins', coin: 'gp', amount: '5', times: 1000 }]);
    expect(results('3d6 PP')).toEqual([{ kind: 'coins', coin: 'pp', amount: '3d6' }]);
    expect(results('3d6 PP e 1d6 PO')).toEqual([{ kind: 'coins', coin: 'sp', amount: '3d6' }, { kind: 'coins', coin: 'gp', amount: '1d6' }]);
  });

  it('infers missing dice and numbers a plain list, saying so', () => {
    expect(convert('1 a\n2 b\n3 c\n4 d')).toMatchObject({ table: { dice: '1d4', name: 'Tabela colada' }, problems: [expect.stringContaining('1d4')] });
    expect(convert('2-6 a\n7-12 b').table?.dice).toBe('2d6');
    expect(convert('2d4 wolves\nan Ogre\nNada').table).toMatchObject({ dice: '1d4', rows: [{ min: 1, results: [{ count: '2d4' }] }, { min: 2 }, { min: 3 }] });
  });

  it('warns about broken sequences and refuses text without a table', () => {
    expect(convert('d10\n1-3 a\n5-10 b').problems).toHaveLength(2);
    expect(convert('nada aqui').table).toBeUndefined();
    expect(convert('').table).toBeUndefined();
  });
});
