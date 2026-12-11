import { describe, expect, it } from 'vitest';
import type { Inventory } from 'rules-engine';
import { containedTransfer } from './contained-transfer';

const currency = { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };
const item = (instanceId: string, itemId: string, quantity = 1) => ({ instanceId, itemId, quantity, equipped: false, attuned: false });
const inventory: Inventory = { currency, items: [item('root', 'rope')], containers: [
  { shell: item('bag', 'backpack'), parentId: null, currency, items: [item('rope', 'rope', 4)] },
  { shell: item('pouch', 'pouch'), parentId: 'bag', currency, items: [] },
] };

describe('contained item transfer', () => {
  it('uses the exact source and expected quantity for partial and full transfers', () => {
    expect(containedTransfer(inventory, 'bag', 'rope', null, 4, '2')).toEqual({ sourceId: 'bag', destinationId: null, instanceId: 'rope', quantity: 2, expectedQuantity: 4 });
    expect(containedTransfer(inventory, 'bag', 'rope', 'pouch', 4, '4')?.quantity).toBe(4);
  });
  it('rejects stale quantities and invalid or identical destinations', () => {
    expect(containedTransfer(inventory, 'bag', 'rope', null, 3, '1')).toBeUndefined();
    expect(containedTransfer(inventory, 'bag', 'rope', 'missing', 4, '1')).toBeUndefined();
    expect(containedTransfer(inventory, 'bag', 'rope', 'bag', 4, '1')).toBeUndefined();
  });
  it('does not treat a root item or child container as an ordinary contained item', () => {
    expect(containedTransfer(inventory, 'bag', 'root', null, 1, '1')).toBeUndefined();
    expect(containedTransfer(inventory, 'bag', 'pouch', null, 1, '1')).toBeUndefined();
    expect(containedTransfer(inventory, 'pouch', 'rope', null, 4, '1')).toBeUndefined();
  });
  it('rejects invalid amounts', () => {
    for (const text of ['', '0', '-1', '1.5', '5', '1e0']) expect(containedTransfer(inventory, 'bag', 'rope', null, 4, text)).toBeUndefined();
  });
});
