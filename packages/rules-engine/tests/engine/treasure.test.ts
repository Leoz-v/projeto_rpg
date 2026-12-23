import { describe, expect, it } from 'vitest';
import { completeItem, completeRolledItems, generateTreasure, inventoryEntryProblems, itemRefName, loadSrdCompendium, purseInCp, type RandomTable, type Rng, rolledTreasure, rollRandomTable, seededRng, TREASURE_SIZES } from '../../src';

const srd = loadSrdCompendium();
/** Como o RNG do Host: um dado sem faces é erro. */
const rng = (seed: number): Rng => { const base = seededRng(seed); return { roll: (sides) => { if (sides < 1) throw new RangeError('dado sem faces'); return base.roll(sides); } }; };
const name = (ref: Parameters<typeof itemRefName>[0]) => itemRefName(ref, (id) => srd.items.find((each) => each.id === id), (id) => srd.spells.find((each) => each.id === id)?.name);

describe('completeItem', () => {
  it('makes every storable SRD item ready for an inventory', () => {
    for (const item of srd.items) {
      const ref = completeItem({ itemId: item.id }, srd, rng(5));
      if (item.kind === 'gear' && (item.service || item.vehicle)) { expect(ref, item.id).toBeUndefined(); continue; }
      if (!ref) throw new Error(`não completou: ${item.id}`);
      expect(inventoryEntryProblems(ref, srd), item.id).toEqual([]);
    }
  });

  it('keeps the chosen variant and picks the rest', () => {
    expect(completeItem({ itemId: 'potion_of_healing', variantId: 'greater' }, srd, rng(1))).toEqual({ itemId: 'potion_of_healing', variantId: 'greater' });
    const scroll = completeItem({ itemId: 'spell_scroll', variantId: 'level_3' }, srd, rng(1));
    expect(srd.spells.find((each) => each.id === scroll?.spellId)?.level).toBe(3);
    expect(name({ itemId: 'weapon_plus', variantId: 'plus_1', baseItemId: 'longsword', spellId: undefined })).toMatch(/\+1.* · Longsword$/);
    expect(completeItem({ itemId: 'nao_existe' }, srd, rng(1))).toBeUndefined();
  });
});

describe('rolledTreasure', () => {
  it('adds up coins and items of a roll, nested tables included', () => {
    const potion = { kind: 'item' as const, name: 'Potions of Healing', itemId: 'potion_of_healing', variantId: 'healing', count: '2' };
    const sub: RandomTable = { name: 'S', dice: '1d4', rows: [{ min: 1, max: 4, results: [potion, { kind: 'coins', coin: 'gp', amount: '5' }] }] };
    const table: RandomTable = { ...sub, rows: [{ min: 1, max: 4, results: [potion, { kind: 'item', name: 'Coisa do livro', count: '1' }, { kind: 'item', name: 'Inn', itemId: 'inn_stay_poor', count: '1' }, { kind: 'coins', coin: 'gp', amount: '3', times: 10 }, { kind: 'table', tableId: '00000000-0000-4000-8000-000000000001', count: '1' }] }] };
    const rolled = completeRolledItems(rollRandomTable(table, () => sub, rng(2)), srd, rng(3));
    expect(rolledTreasure(rolled)).toEqual({ coins: { cp: 0, sp: 0, ep: 0, gp: 35, pp: 0 }, items: [{ itemId: 'potion_of_healing', variantId: 'healing', quantity: 4 }] });
  });
});

describe('generateTreasure', () => {
  const party = (level: number) => [level, level, level, level];
  const rarityOf = (ref: { itemId: string; variantId?: string | undefined }) => { const item = srd.items.find((each) => each.id === ref.itemId); return item?.kind === 'magic_item' ? item.variants.find((each) => each.id === ref.variantId)?.rarity ?? item.rarity : undefined; };

  it('is always storable, with whole coins and rarities of the level', () => {
    for (const level of [1, 4, 5, 10, 11, 16, 17, 20]) for (const size of TREASURE_SIZES) for (let seed = 1; seed <= 25; seed += 1) {
      const { coins, items } = generateTreasure(party(level), size, srd, rng(seed * 100 + level));
      expect(purseInCp(coins)).toBeGreaterThan(0);
      expect(Object.values(coins).every((each) => Number.isSafeInteger(each) && each >= 0)).toBe(true);
      expect(items.reduce((sum, each) => sum + each.quantity, 0)).toBeLessThanOrEqual(size === 'large' ? 4 : 1);
      for (const item of items) {
        expect(inventoryEntryProblems(item, srd)).toEqual([]);
        const rarity = rarityOf(item);
        expect(rarity).not.toBe('artifact');
        if (level <= 4) expect(['common', 'uncommon', 'rare']).toContain(rarity);
        if (level <= 10) expect(rarity).not.toBe('legendary');
        if (level >= 11) expect(rarity).not.toBe('common');
      }
    }
  });

  it('grows with the size and the level', () => {
    const average = (level: number, size: (typeof TREASURE_SIZES)[number]) => Array.from({ length: 200 }, (_, i) => purseInCp(generateTreasure(party(level), size, srd, rng(i + 1)).coins)).reduce((a, b) => a + b, 0) / 200;
    expect(average(3, 'pocket')).toBeLessThan(average(3, 'small'));
    expect(average(3, 'small')).toBeLessThan(average(3, 'large'));
    expect(average(3, 'large')).toBeLessThan(average(8, 'large'));
    // 80 PO por personagem, em média, num tesouro grande dos níveis 1 a 4.
    expect(average(3, 'large') / 400 / 80).toBeCloseTo(1, 0);
  });
});
