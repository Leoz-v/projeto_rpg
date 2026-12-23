import { diceBounds, loadSrdCompendium, randomTableCoverage, RandomTableSchema } from 'rules-engine';
import { describe, expect, it } from 'vitest';
import { STARTER_TABLES } from './roll-table-starters';

const srd = loadSrdCompendium();

describe('starter tables', () => {
  it.each(STARTER_TABLES.map((table) => [table.name, table] as const))('%s covers its dice and only names what the SRD has', (_, table) => {
    expect(RandomTableSchema.parse(table)).toEqual(table);
    expect(diceBounds(table.dice).min).toBeGreaterThan(0);
    expect(randomTableCoverage(table.dice, table.rows)).toEqual({ gaps: [], unreachable: [] });
    for (const result of table.rows.flatMap((row) => row.results)) {
      if (result.kind === 'creature') expect(srd.creatures.find((each) => each.id === result.monsterId)?.name).toBe(result.name);
      if (result.kind === 'item') {
        const item = srd.items.find((each) => each.id === result.itemId);
        expect(item?.name).toBe(result.name);
        const variants = item?.kind === 'magic_item' ? item.variants : [];
        expect(variants.length > 0).toBe(result.variantId !== undefined);
        if (result.variantId) expect(variants.map((each) => each.id)).toContain(result.variantId);
      }
    }
  });
});
