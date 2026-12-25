import { describe, expect, it } from 'vitest';
import { ItemSchema, type InventoryEntry } from '../../src/schemas';
import { planActivityCosts } from '../../src/engine/item-activity-costs';

const material = ItemSchema.parse({ id: 'cloth', name: 'Cloth', kind: 'gear' });
const entry = (id: string, quantity: number, extra: Partial<InventoryEntry> = {}): InventoryEntry => ({ instanceId: id, itemId: 'cloth', quantity, equipped: false, attuned: false, ...extra });
const inventory = { currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }, items: [
  entry('source', 20), entry('equipped', 20, { equipped: true }),
  entry('concealed', 20, { identification: { identified: false, name: 'Unknown', description: '' } }),
  entry('first', 1), entry('second', 3),
] };
const sheet = { resources: [], spellcasting: { slots: [3], pactSlots: { count: 2, level: 3 } } };
const lookup = (id: string) => id === material.id ? material : undefined;

describe('activity cost planning', () => {
  it('selects only eligible material stacks and spends pact separately from other slots', () => {
    const plan = planActivityCosts([{ kind: 'material', itemId: 'cloth', quantity: 3 }, { kind: 'pact_slot', quantity: 1 }],
      'source', inventory, sheet, { byLevel: {}, pact: 0 }, {}, lookup);
    expect(plan.problem).toBeUndefined();
    expect([...plan.materials]).toEqual([['first', 1], ['second', 2]]);
    expect(plan.statuses).toEqual([{ label: 'Cloth', amount: 3, available: 4 }, { label: 'Espaço de Pacto', amount: 1, available: 2 }]);
    expect(plan.slots).toEqual({ byLevel: {}, pact: 1 });
    expect(inventory.items[3]?.quantity).toBe(1);
  });
  it('does not substitute a regular spell slot for an exhausted pact reserve', () => {
    const plan = planActivityCosts([{ kind: 'pact_slot', quantity: 1 }], 'source', inventory, sheet, { byLevel: {}, pact: 2 }, {}, lookup);
    expect(plan.problem).toContain('Espaço de Pacto');
    expect(plan.slots).toBeUndefined();
  });
});
