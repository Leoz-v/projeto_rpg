import { describe, expect, it } from 'vitest';
import type { Inventory } from 'rules-engine';
import type { SessionContext } from './context';
import { transferItem, transferCoins, validateTransferredInventory } from './inventory-transfer';

const stock = (): Inventory => ({ items: [], currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 } });
const ctx = { deps: { item: () => undefined, newId: () => 'new-instance' } } as unknown as Pick<SessionContext, 'deps'>;
describe('transferência compartilhada de inventário', () => {
  it('preserva a identidade ao mover a pilha inteira e cria identidade ao dividir', () => {
    const a = stock(), b = stock();
    a.items.push({ itemId: 'rope', instanceId: 'original', quantity: 3, equipped: false, attuned: false });
    transferItem(ctx, a, b, { instanceId: 'original', quantity: 1, expectedQuantity: 3 });
    expect(a.items[0]?.quantity).toBe(2);
    expect(b.items[0]?.instanceId).toBe('new-instance');
    transferItem(ctx, a, b, { instanceId: 'original', quantity: 2, expectedQuantity: 2 });
    expect(a.items).toHaveLength(0);
    expect(b.items[1]?.instanceId).toBe('original');
    expect(validateTransferredInventory(b).items).toHaveLength(2);
  });
  it('rejeita quantidade obsoleta, item ativo e transferência para a mesma origem', () => {
    const a = stock(), b = stock();
    a.items.push({ itemId: 'rope', instanceId: 'original', quantity: 3, equipped: true, attuned: false });
    expect(() => { transferItem(ctx, a, b, { instanceId: 'original', quantity: 1, expectedQuantity: 2 }); }).toThrow();
    expect(() => { transferItem(ctx, a, b, { instanceId: 'original', quantity: 1, expectedQuantity: 3 }); }).toThrow();
    expect(() => { transferItem(ctx, a, a, { instanceId: 'original', quantity: 1, expectedQuantity: 3 }); }).toThrow();
    expect(a.items[0]?.quantity).toBe(3);
    expect(b.items).toHaveLength(0);
  });
  it('conserva moedas e rejeita saldo obsoleto', () => {
    const a = stock(), b = stock();
    a.currency.gp = 10;
    transferCoins(a, b, { coin: 'gp', quantity: 3, expectedQuantity: 10 });
    expect([a.currency.gp, b.currency.gp]).toEqual([7, 3]);
    expect(() => { transferCoins(a, b, { coin: 'gp', quantity: 3, expectedQuantity: 10 }); }).toThrow();
    expect([a.currency.gp, b.currency.gp]).toEqual([7, 3]);
  });
});
