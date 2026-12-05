import { describe, expect, it } from 'vitest';
import { CRAFTING, craftPlan, craftProgress, loadSrdCompendium } from '../../src';

/** Fabricação (nota 0135). */

const { items, spells } = loadSrdCompendium();
const lookup = { item: (id: string) => items.find((i) => i.id === id), spell: (id: string) => spells.find((s) => s.id === id) };

describe('crafting (note 0135)', () => {
  it('imports the tables and the tools of each item', () => {
    expect(CRAFTING.scrollCosts.map((r) => [r.level, r.days, r.costGp])).toEqual([
      [0, 1, 15],
      [1, 1, 25],
      [2, 3, 100],
      [3, 5, 150],
      [4, 10, 1000],
      [5, 25, 1500],
      [6, 40, 10000],
      [7, 50, 12500],
      [8, 60, 15000],
      [9, 120, 50000],
    ]);
    expect(CRAFTING.magicItemCosts.map((r) => [r.rarity, r.days, r.costGp])).toEqual([
      ['common', 5, 50],
      ['uncommon', 10, 200],
      ['rare', 50, 2000],
      ['very_rare', 125, 20000],
      ['legendary', 250, 100000],
    ]);
    // Cada item comum existe no equipamento.
    expect(CRAFTING.nonmagical.filter((e) => !lookup.item(e.itemId))).toEqual([]);
  });

  it('plans nonmagical items: half the price rounded down, price in GP / 10 days rounded up', () => {
    // Os exemplos do SRD: Plate Armor (1.500 PO) pede 750 PO; Heavy Crossbow (50 PO), 5 dias.
    expect(craftPlan({ kind: 'item', itemId: 'plate_armor' }, lookup)).toMatchObject({ days: 150, costCp: 75000, requirements: { tools: ['smiths_tools'] } });
    expect(craftPlan({ kind: 'item', itemId: 'heavy_crossbow' }, lookup)).toMatchObject({ days: 5, costCp: 2500, requirements: { tools: ['woodcarvers_tools'] } });
    // Flechas: 20 por 1 PO; a fração vira um dia.
    expect(craftPlan({ kind: 'item', itemId: 'arrows' }, lookup)).toMatchObject({ quantity: 20, days: 1, costCp: 50 });
    expect(craftPlan({ kind: 'item', itemId: 'shield' }, lookup)).toMatchObject({ requirements: { tools: [] } });
    expect(craftPlan({ kind: 'item', itemId: 'nope' }, lookup)).toEqual({ problem: 'Item comum não encontrado no equipamento' });
  });

  it('plans scrolls by spell level and magic items by rarity, halving consumables', () => {
    expect(craftPlan({ kind: 'scroll', spellId: 'fireball' }, lookup)).toMatchObject({ variantId: 'level_3', days: 5, costCp: 15000, requirements: { arcana: 'or_tool', tools: ['calligraphers_supplies'], spells: ['fireball'] } });
    expect(craftPlan({ kind: 'magic', itemId: 'ring_of_protection' }, lookup)).toMatchObject({ days: 50, costCp: 200000, requirements: { tools: ['jewelers_tools'], arcana: 'required' } });
    expect(craftPlan({ kind: 'magic', itemId: 'potion_of_healing', variantId: 'superior' }, lookup)).toMatchObject({ days: 25, costCp: 100000 });
    expect(craftPlan({ kind: 'magic', itemId: 'armor_plus', variantId: 'plus_1' }, lookup)).toEqual({ problem: 'Armor, +1, +2, or +3: escolha o item base' });
    expect(craftPlan({ kind: 'magic', itemId: 'armor_plus', variantId: 'plus_1', baseItemId: 'plate_armor' }, lookup)).toMatchObject({ baseCostCp: 150000, requirements: { tools: ['smiths_tools'] } });
    expect(craftPlan({ kind: 'magic', itemId: 'spell_scroll', variantId: 'level_1' }, lookup)).toEqual({ problem: 'O Spell Scroll é escrito pela magia (escolha "Pergaminho")' });
  });

  it('divides the time by the workers', () => {
    expect(craftProgress({ daysDone: 0, daysTotal: 5 }, 2, 2)).toBe(4);
    expect(craftProgress({ daysDone: 4, daysTotal: 5 }, 2, 2)).toBe(5);
  });
});
