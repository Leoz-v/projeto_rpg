import { describe, expect, it } from 'vitest';
import type { InventoryLine } from 'rules-engine';
import { inventoryActivities, resolveInventoryActivity } from './tidy-item-activities';

const base: InventoryLine = { instanceId: 'one', itemId: 'wand', name: 'Wand', kind: 'magic_item', quantity: 1, equipped: true, attuned: true, requiresAttunement: true, active: true };
const withSpell: InventoryLine = { ...base, spells: [{ spellId: 'light', name: 'Light', level: 0, costs: [{ level: 0, charges: 0 }] }] };

describe('inventory activity routing', () => {
  it('rejects missing and stale activities', () => {
    expect(resolveInventoryActivity(withSpell, undefined, 'spell:light')).toEqual({ kind: 'spell', spellId: 'light' });
    expect(resolveInventoryActivity(base, undefined, 'spell:light')).toBeUndefined();
    expect(resolveInventoryActivity(base, undefined, 'attack')).toBeUndefined();
    expect(resolveInventoryActivity(base, undefined, 'use')).toBeUndefined();
  });
  it('links only consuming activities to the same live item charge pool', () => {
    const line: InventoryLine = { ...base, use: { targets: 'one', options: [], charges: 1 }, charges: {
      max: 7, available: 2, regain: '1d6+1', spells: [
        { spellId: 'fireball', name: 'Fireball', level: 3, costs: [{ level: 3, charges: 1 }] },
        { spellId: 'light', name: 'Light', level: 0, costs: [{ level: 0, charges: 0 }] },
      ],
    } };
    const rows = inventoryActivities(line, undefined);
    expect(rows.find(row => row.id === 'use')?.uses).toEqual({ available: 2, max: 7, scope: 'item', recovery: 'Amanhecer: 1d6+1' });
    expect(rows.find(row => row.id === 'spell:fireball')?.uses).toEqual(rows.find(row => row.id === 'use')?.uses);
    expect(rows.find(row => row.id === 'spell:light')?.uses).toBeUndefined();
  });
  it('keeps IDs stable across cost changes', () => {
    expect(inventoryActivities(withSpell, undefined).map(a => a.id)).toEqual(['spell:light']);
    expect(inventoryActivities({ ...withSpell, charges: { max: 3, available: 0, spells: withSpell.spells ?? [] } }, undefined).map(a => a.id)).toEqual(['spell:light']);
  });
});

describe('Native item summon activity routing', () => {
  it('exposes only an offered summon and shares live charges when present', () => {
    const line: InventoryLine = { ...base, summon: { options: [{ monsterId: 'owl', name: 'Owl', size: 'tiny', count: 1 }],
      range: 30, initiative: 'after' }, charges: { max: 3, available: 2, spells: [] } };
    expect(inventoryActivities(line, undefined)).toMatchObject([{ id: 'summon', type: 'summon', uses: { available: 2, max: 3 } }]);
    expect(resolveInventoryActivity(line, undefined, 'summon')).toEqual({ kind: 'summon' });
    expect(resolveInventoryActivity(base, undefined, 'summon')).toBeUndefined();
  });
});
